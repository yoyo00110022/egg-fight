import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { Noise, clamp, mix, smooth } from './noise.js';
import { QUALITY } from './config.js';
import { createPBRSet } from './textures.js';
import { markBloom } from './post.js';
import { look } from './style.js';
import { V, pipe } from './kit.js';
import { directionAt, FINISH_Z } from './route.js';

const PI = Math.PI;
const density = QUALITY.terrainTexture < 512 ? 0.6 : 1;

function random(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ---------- where things stand (pure data, no meshes) ---------- */
export function planScatter({ heightAt, normalAt, surfaceAt, roadDistanceAt, trails, snowAt, halfSize }) {
  const rnd = random(8123), grove = new Noise(66), n = V(0, 0, 0), at = {}, dir = V(0, 0, 0);
  const pines = [], rocks = [], crystals = [], kickers = [], flags = [], signs = [], beacons = [];
  const spread = (spacing, visit) => { for (let z = -halfSize + 30; z < halfSize - 30; z += spacing) for (let x = -halfSize + 30; x < halfSize - 30; x += spacing) visit(x + rnd() * spacing, z + rnd() * spacing); };

  /* wooden kickers: on straight stretches of trail, and big ones on the lip of each cliff band */
  const addKicker = (x, z, dx, dz, length, width, rise, mega) => {
    const h0 = heightAt(x, z) - 0.06, h1 = heightAt(x + dx * length, z + dz * length);
    if (Math.abs(h1 - h0) > length * 0.75 || kickers.some((k) => Math.hypot(k.x - x, k.z - z) < 46)) return false;
    surfaceAt(x, z, at);
    kickers.push({ x, z, dx, dz, h0, h1, length, width, rise, mega, sun: at.sun, tint: rnd(), snow: snowAt(x, z, h0) * 0.55 }); return true;
  };
  for (const t of trails) for (let i = 60; i < t.samples.length - 60; i++) {
    if ((i + t.id * 23) % 52) continue;
    let pick = -1;
    for (let k = 0; k < 20 && pick < 0; k++) if (Math.abs(t.bank[i + k]) < 0.06 && Math.abs(t.bank[i + k + 8]) < 0.1) pick = i + k;
    if (pick < 0) continue;
    const p = t.samples[pick]; directionAt(t, pick, dir); const k = Math.hypot(dir.x, dir.z), dx = dir.x / k, dz = dir.z / k, side = rnd() < 0.5 ? 1.5 : -1.5;
    addKicker(p.x + dz * side, p.z - dx * side, dx, dz, 7, 2.8, 1.5 + rnd() * 0.5, false);
  }
  for (let x = -430; x <= 430; x += 22) for (const z0 of [-335, -60, 215]) {
    let best = 0, bz = 0;
    for (let z = z0 - 110; z < z0 + 110; z += 4) {
      const y = heightAt(x, z + 11), drop = y - heightAt(x, z + 40), run = heightAt(x, z) - y;
      if (drop > 17 && run > -1.5 && run < 6 && drop > best) { best = drop; bz = z; }
    }
    if (best && roadDistanceAt(x, bz) > 9) addKicker(x, bz, 0, 1, 10, 4.2, 2.9, true);
  }

  const clear = (x, z, r) => !kickers.some((k) => { const a = (x - k.x) * k.dx + (z - k.z) * k.dz, c = Math.abs((x - k.x) * k.dz - (z - k.z) * k.dx); return a > -26 && a < (k.mega ? 62 : 34) && c < k.width * 0.5 + r + 2.4; });
  spread(6.6 / Math.sqrt(density), (x, z) => {
    const roll = rnd(), size = rnd(), turn = rnd(), y = heightAt(x, z), snow = snowAt(x, z, y);
    const wood = grove.fbm(x / 105, z / 105, 3), chance = smooth(-0.16, 0.30, wood) * mix(0.90, 0.62, snow) * (1 - 0.75 * smooth(300, 400, y));
    if (roll > chance || roadDistanceAt(x, z) < 6.4 || normalAt(x, z, n).y < 0.80) return;
    if (z > FINISH_Z - 50 && Math.abs(x) < 60) return;
    if (Math.hypot(x, z + 612) < 34 || !clear(x, z, 1)) return;
    surfaceAt(x, z, at); if (at.ice > 0.25 || at.slate > 0.35) return;
    const height = mix(6, 15, size * size * 0.6 + size * 0.4) * (1 - 0.35 * smooth(160, 340, y));
    pines.push({ x, y: y - 0.2, z, height, shade: height * 0.19, turn: turn * PI * 2, lean: (size - 0.5) * 0.07, sun: at.sun, tint: turn, snow });
  });
  spread(15 / Math.sqrt(density), (x, z) => {
    const roll = rnd(), size = rnd(), turn = rnd(), flat = rnd(), road = roadDistanceAt(x, z);
    if (road < 6.2 || !clear(x, z, 2)) return;
    surfaceAt(x, z, at); normalAt(x, z, n); const y = heightAt(x, z);
    if (n.y < 0.72 || Math.hypot(x, z + 612) < 30 || roll > 0.06 + at.slate * 0.35 + smooth(0.95, 0.8, n.y) * 0.16) return;
    const radius = mix(0.45, 2.6, size ** 2.3) * (road < 11 ? 0.55 : 1);
    rocks.push({ x, y: y + radius * 0.12, z, radius, height: radius * 1.1, shade: radius, turn: turn * PI * 2, flat: mix(0.62, 0.95, flat), sun: at.sun, tint: flat, snow: snowAt(x, z, y) });
  });
  /* frosted crystals crowd the rims of the ice fields */
  spread(7.5, (x, z) => {
    const roll = rnd(), size = rnd(), turn = rnd(); surfaceAt(x, z, at);
    if (at.ice < 0.15 || at.ice > 0.85 || roll > 0.5 || roadDistanceAt(x, z) < 6 || z > 400) return;
    crystals.push({ x, y: heightAt(x, z) - 0.1, z, size: mix(0.5, 1.9, size * size), turn: turn * PI * 2, sun: at.sun, tint: size, snow: 1 });
  });

  for (const t of trails) {
    const last = t.samples.length - 1;
    for (let i = 14; i < last - 8; i += 9) {
      const side = (i / 9) % 2 < 1 ? 1 : -1, p = t.samples[i]; directionAt(t, i, dir); const k = Math.hypot(dir.x, dir.z), x = p.x + dir.z / k * side * 4.9, z = p.z - dir.x / k * side * 4.9;
      flags.push({ x, y: heightAt(x, z), z, turn: rnd() * 0.5, color: t.color, sun: surfaceAt(x, z, at).sun });
    }
    for (let i = 20; i < last - 20; i += 4) {
      const b = t.bank[i]; if (Math.abs(b) < 0.2 || signs.some((s) => Math.hypot(s.x - t.samples[i].x, s.z - t.samples[i].z) < 15)) continue;
      const p = t.samples[i], side = b > 0 ? -1 : 1; directionAt(t, i, dir); const k = Math.hypot(dir.x, dir.z), x = p.x + dir.z / k * side * 6.0, z = p.z - dir.x / k * side * 6.0;
      signs.push({ x, y: heightAt(x, z), z, yaw: Math.atan2(-dir.x, -dir.z), left: b > 0 });
    }
    if (t.main) for (let i = 62; i < last - 30; i += 72) { const p = t.samples[i]; directionAt(t, i, dir); beacons.push({ x: p.x, y: heightAt(p.x, p.z), z: p.z, yaw: Math.atan2(dir.x, dir.z), trail: t.id }); }
  }
  return { pines, rocks, crystals, kickers, flags, signs, beacons };
}

/* ---------- shapes ---------- */
/** One tree, described once: every detail level is built from the same boughs, so their silhouettes line up. */
function pinePlan(rnd) {
  const tiers = 13;
  return Array.from({ length: tiers }, (_, t) => {
    const k = t / (tiers - 1), y = mix(0.13, 0.93, k ** 0.92), R = mix(0.205, 0.035, k ** 0.85), n = t < 9 ? 9 : 6, spin = rnd() * PI;
    return { y, R, boughs: Array.from({ length: n }, (_, b) => ({ a: spin + (b / n) * PI * 2 + (rnd() - 0.5) * 0.35, r: R * mix(0.82, 1.14, rnd()), droop: mix(0.42, 0.62, rnd()) })) };
  });
}
/** Leans normals outward and up, so a crown shades as one soft volume at every detail level. */
function softShade(P, I) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, v = V(), o = V();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(n, i); if (v.y < 0) v.negate(); o.set(p.getX(i) * 4, 0.35, p.getZ(i) * 4).normalize();
    v.multiplyScalar(0.55).add(o.multiplyScalar(0.75)).normalize(); n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}
/** Near: drooping, folded boughs with side sprays and rounded snow loads. aSnow is how likely each vertex is to hold snow. */
function pineGeometry(plan) {
  const P = [], I = [], snow = [];
  const put = (x, y, z, s) => { P.push(x, y, z); snow.push(s); return P.length / 3 - 1; };
  for (const { y, boughs } of plan) boughs.forEach(({ a, r, droop }, b) => {
    const c = Math.cos(a), s = Math.sin(a), at = (d, w, h, k) => put(c * d - s * w, h, s * d + c * w, k), fall = (f) => y + r * (0.22 * f - droop * f * f);
    const row = (f, width, lift) => { const d = r * f, h = fall(f) + lift, w = r * width; return [at(d, w, h - w * 0.55, 0.30), at(d, 0, h + r * 0.05, 0.98 - f * 0.25), at(d, -w, h - w * 0.55, 0.30)]; };
    const rows = [row(0.0, 0.14, r * 0.12), row(0.34, 0.42, 0), row(0.47, 0.30, 0), row(0.68, 0.35, 0), row(0.78, 0.19, 0)];
    const tip = at(r * 1.05, 0, y - r * (droop * 1.08 - 0.22), 0.55);
    for (let q = 0; q < rows.length - 1; q++) { const m = rows[q], n = rows[q + 1]; I.push(m[0], n[0], m[1], m[1], n[0], n[1], m[1], n[1], m[2], m[2], n[1], n[2]); }
    const e = rows[rows.length - 1]; I.push(e[0], tip, e[1], e[1], tip, e[2]);
    /* side sprays: small pointed twigs that break up the outline */
    for (const k of [1, -1]) for (const [f, out] of [[0.30, 0.50], [0.56, 0.44], [0.74, 0.28]]) {
      const h = fall(f), i0 = at(r * f, 0, h + r * 0.03, 0.72), i1 = at(r * (f + 0.10), k * r * out * 0.55, h - r * out * 0.16, 0.50), i2 = at(r * (f + 0.20), k * r * out, h - r * out * 0.52, 0.34), i3 = at(r * (f + 0.15), k * r * 0.05, fall(f + 0.15) + r * 0.02, 0.66);
      if (k > 0) I.push(i0, i1, i3, i1, i2, i3); else I.push(i0, i3, i1, i1, i3, i2);
    }
    if (b % 3 === 2) return;
    /* the snow load: a rounded pad sitting proud of the needles */
    const pad = (f, width, lift) => { const d = r * f, h = fall(f) + lift, w = r * width; return [at(d, w, h - w * 0.42, 0.95), at(d, 0, h + r * 0.085, 1.5), at(d, -w, h - w * 0.42, 0.95)]; };
    const p = [pad(0.20, 0.10, r * 0.05), pad(0.40, 0.25, r * 0.045), pad(0.64, 0.22, r * 0.05), pad(0.86, 0.07, r * 0.03)];
    for (let q = 0; q < 3; q++) { const m = p[q], n = p[q + 1]; I.push(m[0], n[0], m[1], m[1], n[0], n[1], m[1], n[1], m[2], m[2], n[1], n[2]); }
  });
  const cap = new THREE.ConeGeometry(0.012, 0.11, 5).translate(0, 0.955, 0), trunk = new THREE.CylinderGeometry(0.007, 0.021, 0.9, 8).translate(0, 0.42, 0);
  return joinSnow([[softShade(P, I), snow], [cap, 0.9], [trunk, -1]]);
}
/** Middle: every bough is still there, folded from six triangles. */
function midPineGeometry(plan) {
  const P = [], I = [], snow = [], put = (x, y, z, s) => { P.push(x, y, z); snow.push(s); return P.length / 3 - 1; };
  for (const { y, boughs } of plan) boughs.forEach(({ a, r, droop }, b) => {
    const c = Math.cos(a), s = Math.sin(a), load = b % 3 === 2 ? 0.80 : 1.18, row = (f, w, lift) => { const d = r * f, h = y + r * (0.22 * f - droop * f * f) + lift; w *= r; return [put(c * d - s * w, h - w * 0.55, s * d + c * w, 0.32), put(c * d, h + r * 0.09, s * d, load), put(c * d + s * w, h - w * 0.55, s * d - c * w, 0.32)]; };
    const m = row(0, 0.14, r * 0.12), n = row(0.52, 0.40, 0), tip = put(c * r * 1.05, y - r * (droop * 1.08 - 0.22), s * r * 1.05, 0.62);
    I.push(m[0], n[0], m[1], m[1], n[0], n[1], m[1], n[1], m[2], m[2], n[1], n[2], n[0], tip, n[1], n[1], tip, n[2]);
  });
  return joinSnow([[softShade(P, I), snow], [new THREE.ConeGeometry(0.012, 0.11, 4).translate(0, 0.955, 0), 0.9], [new THREE.CylinderGeometry(0.007, 0.021, 0.9, 5).translate(0, 0.42, 0), -1]]);
}
/** Far: each tier is a pointed star cut from the same bough tips. step keeps every nth tier, spokes caps the points. */
function starPineGeometry(plan, step, spokes) {
  const P = [], I = [], snow = [], put = (x, y, z, s) => { P.push(x, y, z); snow.push(s); return P.length / 3 - 1; };
  for (let t = 0; t < plan.length; t += step) {
    const { y, R, boughs } = plan[t], n = Math.min(spokes, boughs.length), swell = 1 + (step - 1) * 0.035, top = put(0, Math.min(0.99, y + R * 0.30 + 0.034 * step), 0, 0.98), ring = [];
    for (let i = 0; i < n; i++) {
      const b = boughs[Math.floor(i * boughs.length / n)], next = boughs[Math.floor((i + 1) * boughs.length / n) % boughs.length], gap = Math.atan2(Math.sin(next.a - b.a), Math.cos(next.a - b.a)), r = b.r * 1.03 * swell, v = R * 0.60 * swell, e = b.a + gap / 2;
      ring.push(put(Math.cos(b.a) * r, y - b.r * (b.droop * 1.08 - 0.22), Math.sin(b.a) * r, 0.62), put(Math.cos(e) * v, y - R * 0.10, Math.sin(e) * v, 0.44));
    }
    for (let i = 0; i < ring.length; i++) I.push(top, ring[(i + 1) % ring.length], ring[i]);
  }
  return joinSnow([[softShade(P, I), snow], [new THREE.CylinderGeometry(0.010, 0.020, 0.22, 4, 1, true).translate(0, 0.08, 0), -1]]);
}
function joinSnow(list) {
  return mergeGeometries(list.map(([g, s]) => {
    g.deleteAttribute('uv');
    g.setAttribute('aSnow', new THREE.Float32BufferAttribute(Array.isArray(s) ? s : new Array(g.attributes.position.count).fill(s), 1));
    return g;
  }));
}

function rockGeometry(seed, detail) {
  let g = new THREE.IcosahedronGeometry(1, detail); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g, 1e-4);
  const noise = new Noise(seed), p = g.attributes.position, v = V(), planes = [], rnd = random(seed);
  for (let i = 0; i < 15; i++) planes.push([V(rnd() * 2 - 1, rnd() * 1.7 - 0.6, rnd() * 2 - 1).normalize(), mix(0.58, 0.86, rnd())]);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const [n, d] of planes) { const over = v.dot(n) - d; if (over > 0) v.addScaledVector(n, -over * 0.97); }   // split faces
    v.multiplyScalar(1 + noise.fbm(v.x * 2.1 + v.y + 5, v.z * 2.1 - v.y + 5, 3) * 0.045);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return toCreasedNormals(g, 0.42);
}

/* ---------- shared instanced shading ---------- */
/** Detail levels melt into each other: in the band where two overlap, each pixel belongs to exactly one of them.
    aFade holds the distances where this level appears (x to y) and where it leaves (z to w). */
const FADE_VERTEX = 'attribute vec4 aFade; varying vec2 vFade;', FADE_AT = 'float away = distance(cameraPosition, instanceMatrix[3].xyz); vFade = vec2(aFade.y > 0.0 ? smoothstep(aFade.x, aFade.y, away) : 1.0, 1.0 - smoothstep(aFade.z, aFade.w, away));';
const FADE_PIXEL = 'float grainy = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))); if (grainy >= vFade.y || grainy < 1.0 - vFade.x) discard;';
function fading(material, key) {
  const before = material.onBeforeCompile, old = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n ${FADE_VERTEX}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n ${FADE_AT}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n varying vec2 vFade;').replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n ${FADE_PIXEL}`);
  };
  material.customProgramCacheKey = () => `${key || old}|fade`; return material;
}

/** aInst carries baked sun (x), a per-object tint (y) and how snowy its spot is (z). */
function instancedMaterial(material, kind) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = instancedMaterial.time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aInst; varying vec3 vInst; varying vec3 vSpot; varying vec3 vUp; uniform float uTime;
        ${kind === 'pine' ? 'attribute float aSnow; varying float vSnow;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vInst = aInst; vUp = normalize(mat3(instanceMatrix) * normal);
        ${kind === 'pine' ? `vSnow = aSnow;
          float sway = sin(uTime * 1.3 + instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17) * 0.012 * position.y * position.y;
          transformed.xz += vec2(sway, sway * 0.6);` : ''}
        vSpot = ${kind === 'pine' ? 'position * 9.0 + instanceMatrix[3].xyz' : '(instanceMatrix * vec4(position, 1.0)).xyz'};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec3 vInst; varying vec3 vSpot; varying vec3 vUp;
        ${kind === 'pine' ? 'varying float vSnow;' : ''}
        float ih(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float inoise(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(ih(i), ih(i + vec3(1,0,0)), f.x), mix(ih(i + vec3(0,1,0)), ih(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(ih(i + vec3(0,0,1)), ih(i + vec3(1,0,1)), f.x), mix(ih(i + vec3(0,1,1)), ih(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        float gSnow = 0.0, gMoss = 0.0;`)
      .replace('#include <map_fragment>', kind === 'pine' ? /* glsl */`
        {
          // detail finer than a pixel is averaged away, so distant trees stay smooth instead of sparkling
          float wide = length(fwidth(vSpot)), soft = smoothstep(0.25, 1.2, wide);
          float grain = mix(inoise(vSpot * 1.3), 0.5, smoothstep(0.30, 1.0, wide * 1.3)) * 0.6 + mix(inoise(vSpot * 4.1), 0.5, smoothstep(0.30, 1.0, wide * 4.1)) * 0.4;
          gSnow = smoothstep(0.50 - 0.12 * soft, 0.64 + 0.12 * soft, vSnow + (grain - 0.5) * 0.75) * step(0.0, vSnow) * smoothstep(0.12, 0.62, vInst.z + (grain - 0.5) * 0.3);
          if (!gl_FrontFacing) gSnow *= 0.12;
          vec3 cold = mix(vec3(0.018, 0.050, 0.036), vec3(0.050, 0.088, 0.045), vInst.y * 0.7 + grain * 0.3), lush = mix(vec3(0.030, 0.085, 0.022), vec3(0.105, 0.170, 0.035), vInst.y * 0.6 + grain * 0.4);
          vec3 needle = mix(lush * (0.75 + 0.5 * max(vSnow, 0.0)), cold, smoothstep(0.1, 0.7, vInst.z)) * (gl_FrontFacing ? 1.0 : 0.5);
          if (vSnow < 0.0) needle = vec3(0.060, 0.042, 0.032);
          diffuseColor.rgb = mix(needle * (0.7 + grain * 0.6), vec3(0.83, 0.88, 0.94), gSnow);
        }` : /* glsl */`#include <map_fragment>
        {
          float wide = length(fwidth(vSpot)), grain = mix(inoise(vSpot * 2.3), 0.5, smoothstep(0.3, 1.0, wide * 2.3)) * 0.6 + mix(inoise(vSpot * 9.0), 0.5, smoothstep(0.3, 1.0, wide * 9.0)) * 0.4;
          float cover = smoothstep(0.58, 0.74, normalize(vUp).y + (grain - 0.5) * ${kind === 'rock' ? '0.55' : '0.30'});
          gSnow = ${kind === 'paint' ? '0.0' : 'cover'} * smoothstep(0.25, 0.7, vInst.z + (grain - 0.5) * 0.3);
          diffuseColor.rgb = mix(diffuseColor.rgb * (0.75 + abs(vInst.y) * 0.5), vec3(0.84, 0.885, 0.945), gSnow);
          ${kind === 'rock' ? `float moss = smoothstep(0.30, 0.62, normalize(vUp).y + (grain - 0.5) * 1.3) * (1.0 - smoothstep(0.1, 0.5, vInst.z)) * 0.85;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.105, 0.022) * (0.6 + grain), moss); gMoss = moss;` : ''}
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(mix(roughnessFactor, 0.52, gMoss), 0.88, gSnow);')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
        /getDirectionalLightInfo\( directionalLight, directLight \);/, '$&\n directLight.color *= vInst.x;'));
  };
  return fading(material, `peakshift-instanced-${kind}`);
}
instancedMaterial.time = { value: 0 };

/** Things of one kind, sorted into 60 m sectors. Each refresh first drops whole sectors outside the view, then single
    items, and packs only what is left into the GPU buffers, one InstancedMesh per detail level. */
class InstanceField {
  constructor(items, compose, levels, parent, radius = (o) => o.height || 3) {
    const m = new THREE.Matrix4(), sectors = new Map(), SIZE = 60, total = Math.max(1, items.length);
    this.matrices = new Float32Array(items.length * 16); this.extra = new Float32Array(items.length * 3); this.spheres = [];
    items.forEach((o, i) => {
      compose(o, m); m.toArray(this.matrices, i * 16); this.extra.set([o.sun, o.tint, o.snow ?? 1], i * 3);
      const R = radius(o), centre = V(m.elements[12], m.elements[13] + R * 0.5, m.elements[14]); this.spheres.push(new THREE.Sphere(centre, R * 0.75));
      const k = `${Math.floor(centre.x / SIZE)},${Math.floor(centre.z / SIZE)}`; if (!sectors.has(k)) sectors.set(k, []); sectors.get(k).push(i);
    });
    this.sectors = [...sectors.values()].map((list) => { const box = new THREE.Box3(); list.forEach((i) => { const { center: c, radius: R } = this.spheres[i]; box.expandByPoint(V(c.x - R, c.y - R, c.z - R)).expandByPoint(V(c.x + R, c.y + R, c.z + R)); }); return { list, sphere: box.getBoundingSphere(new THREE.Sphere()) }; });
    this.count = items.length; this.shown = 0;
    this.levels = levels.map(({ geometry, material, range, cast }, l) => {
      const mesh = new THREE.InstancedMesh(geometry, material, total), aux = new THREE.InstancedBufferAttribute(new Float32Array(total * 3), 3).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('aInst', aux);
      const fade = new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 1e6, 1e6]), 4, false, 1e7); geometry.setAttribute('aFade', fade);      // one value for the whole level mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false; mesh.castShadow = !!cast; mesh.receiveShadow = true; mesh.count = 0; mesh.visible = false;      // culled here, item by item
      parent.add(mesh); return { mesh, aux, fade, range, l };
    });
    this.setRanges(levels.map((q) => q.range));
  }
  /** Each level leaves over the last fifth of its range, exactly where the next one arrives. */
  setRanges(ranges) {
    this.levels.forEach((q, l) => { q.range = ranges[l]; q.from = l ? ranges[l - 1] * 0.8 : 0; const last = l === ranges.length - 1; q.fade.array.set([q.from, l ? ranges[l - 1] : 0, q.range * (last ? 0.9 : 0.8), q.range]); q.fade.needsUpdate = true; });
  }
  refresh(eye, view) {
    const n = this.levels.map(() => 0), far = this.levels[this.levels.length - 1].range;
    for (const { list, sphere } of this.sectors) {
      if (sphere.center.distanceTo(eye) - sphere.radius > far || !view.sees(sphere)) continue;
      for (const i of list) {
        const ball = this.spheres[i]; if (!view.sees(ball)) continue;
        const d = ball.center.distanceTo(eye), slack = ball.radius + 6;                   // the eye keeps moving between refreshes
        for (const { mesh, aux, range, from, l } of this.levels) {
          if (d > range + slack || d < from - slack) continue; const k = n[l]++;
          for (let c = 0; c < 16; c++) mesh.instanceMatrix.array[k * 16 + c] = this.matrices[i * 16 + c];
          for (let c = 0; c < 3; c++) aux.array[k * 3 + c] = this.extra[i * 3 + c];
        }
      }
    }
    this.shown = n.reduce((p, c) => p + c, 0);
    this.levels.forEach(({ mesh, aux }, l) => {
      mesh.count = n[l]; mesh.visible = n[l] > 0; if (!n[l]) return;
      for (const t of [mesh.instanceMatrix, aux]) { t.clearUpdateRanges(); t.addUpdateRange(0, n[l] * t.itemSize); t.needsUpdate = true; }
    });
  }
}

/* ---------- kickers ---------- */
/** Unit ramp: z 0..1 along the run-up, x -0.5..0.5 across, y 0..1 up the curve. Stretched by each instance. */
export const RAMP_CURVE = 1.75;
function kickerGeometry() {
  const parts = [], steps = 22, onCurve = (g, top = 0) => { const p = g.attributes.position; for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) + clamp(p.getZ(k)) ** RAMP_CURVE + top); g.computeVertexNormals(); return g; };
  for (let i = 0; i < steps; i++) {                                                  // planks with worn edges, each a hair different in width
    const a = i / steps, L = 0.90 / steps, t = 0.032, w = 1 + ((i * 7) % 5 - 2) * 0.006, c = 0.10 * L, o = new THREE.Shape(); o.moveTo(a, -t); o.lineTo(a + L, -t); o.lineTo(a + L, -0.008); o.lineTo(a + L - c, 0); o.lineTo(a + c, 0); o.lineTo(a, -0.008); o.closePath();
    parts.push(onCurve(new THREE.ExtrudeGeometry(o, { depth: w, bevelEnabled: false }).rotateY(-PI / 2).translate(w / 2, 0, 0)));
  }
  const rail = (x, y, wide, tall) => { const g = new THREE.BoxGeometry(wide, tall, 1, 1, 1, 20).translate(x, y, 0.5); return onCurve(g); };
  for (const s of [1, -1]) {
    parts.push(rail(s * 0.470, -0.075, 0.034, 0.085), rail(s * 0.505, 0.012, 0.022, 0.050));       // stringers and kerbs
    for (let i = 1; i < 7; i++) { const z = i / 6.15, y = z ** RAMP_CURVE; parts.push(new THREE.BoxGeometry(0.040, y + 0.86, 0.018).translate(s * 0.452, (y - 0.94) / 2, z)); }
    for (let i = 2; i < 6; i++) { const z0 = i / 6.15, z1 = (i + 1) / 6.15, y0 = i % 2 ? -0.25 : z0 ** RAMP_CURVE - 0.10, y1 = i % 2 ? z1 ** RAMP_CURVE - 0.10 : -0.25, g = new THREE.BoxGeometry(0.020, 0.055, z1 - z0), p = g.attributes.position; for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) + (p.getZ(k) > 0 ? y1 : y0)); g.computeVertexNormals(); parts.push(g.translate(s * 0.478, 0, (z0 + z1) / 2)); }
  }
  parts.push(rail(0, -0.070, 0.050, 0.070)); for (let i = 2; i < 7; i++) { const z = i / 6.15; parts.push(new THREE.BoxGeometry(0.90, 0.055, 0.016).translate(0, z ** RAMP_CURVE - 0.13, z)); }
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
}
/** The metal parts of a ramp: entry plate, coping on the lip, corner brackets. */
function kickerTrim() {
  const at = (z) => z ** RAMP_CURVE, parts = [new THREE.CylinderGeometry(0.016, 0.016, 1.02, 10).rotateZ(PI / 2).translate(0, 1.004, 0.998)];
  const plate = new THREE.BoxGeometry(0.98, 0.012, 0.085), p = plate.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + at(Math.max(0, p.getZ(i) + 0.04)) + 0.006); plate.translate(0, 0, 0.04); parts.push(plate);
  for (const s of [1, -1]) for (const z of [0.25, 0.5, 0.75, 0.96]) parts.push(new THREE.BoxGeometry(0.014, 0.10, 0.030).translate(s * 0.492, at(z) - 0.05, z), new THREE.CylinderGeometry(0.008, 0.008, 0.010, 8).rotateZ(PI / 2).translate(s * 0.502, at(z) - 0.03, z));
  return mergeGeometries(parts);
}
/** Painted arrows that follow the curve of the deck. */
function kickerPaint() {
  const P = [], I = [];
  for (const z0 of [0.30, 0.52, 0.74]) for (const s of [1, -1]) for (let i = 0; i < 6; i++) {
    const k = P.length / 3; for (const [u, d] of [[i / 6, 0], [(i + 1) / 6, 0], [i / 6, 0.055], [(i + 1) / 6, 0.055]]) { const z = z0 + (1 - u) * 0.10 + d; P.push(s * u * 0.34, z ** RAMP_CURVE + 0.006, z); }
    I.push(...(s > 0 ? [k, k + 2, k + 1, k + 1, k + 2, k + 3] : [k, k + 1, k + 2, k + 1, k + 3, k + 2]));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}

function crystalGeometry(seed) {
  const rnd = random(seed), parts = [];
  for (let i = 0; i < 7; i++) {
    const h = i ? 0.35 + rnd() * 0.6 : 1.25, r = 0.07 + h * 0.08, a = rnd() * PI * 2, out = i ? 0.16 + rnd() * 0.2 : 0;
    const body = new THREE.CylinderGeometry(r * 0.86, r, h, 6, 1).translate(0, h / 2, 0), tip = new THREE.ConeGeometry(r * 0.86, r * 2.1, 6).translate(0, h + r * 1.05, 0);
    for (const g of [body, tip]) { const f = g.toNonIndexed(); f.rotateY(rnd()); f.rotateZ(-out * 1.9).rotateY(-a).translate(Math.cos(a) * out, 0, Math.sin(a) * out); f.computeVertexNormals(); parts.push(f); }
  }
  return mergeGeometries(parts);
}

function canvasPanel(width, height, draw) {
  const c = document.createElement('canvas'); c.width = width; c.height = height; draw(c.getContext('2d'), width, height);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/** Builds every mesh that stands on the mountain. */
export function createScenery({ scene, terrain }) {
  const { pines, rocks, crystals, kickers, flags, signs, beacons } = terrain.scatter, group = new THREE.Group(); group.name = 'scenery'; scene.add(group);
  const rnd = random(51), q = new THREE.Quaternion(), e = new THREE.Euler(), s = V(0, 0, 0), p = V(0, 0, 0), m4 = new THREE.Matrix4();
  const time = instancedMaterial.time;

  /* forest */
  const needle = instancedMaterial(new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.8 }), 'pine');
  const pineAt = (o, m) => m.compose(p.set(o.x, o.y, o.z), q.setFromEuler(e.set(o.lean, o.turn, o.lean)), s.set(o.height, o.height, o.height));
  const shapes = [0, 1, 2].map((k) => { const plan = pinePlan(rnd); return new InstanceField(pines.filter((_, i) => i % 3 === k), pineAt, [
    { geometry: pineGeometry(plan), material: needle, range: 70, cast: true },
    { geometry: midPineGeometry(plan), material: needle, range: 220 },
    { geometry: starPineGeometry(plan, 1, 9), material: needle, range: 500 },
    { geometry: starPineGeometry(plan, 2, 6), material: needle, range: 1400 },
  ], group); });

  /* boulders */
  const stone = instancedMaterial(new THREE.MeshStandardMaterial({ ...createPBRSet('slate', { size: 256, anisotropy: 4 }), roughness: 1, metalness: 0 }), 'rock');
  const rockAt = (o, m) => m.compose(p.set(o.x, o.y, o.z), q.setFromEuler(e.set(0, o.turn, 0)), s.set(o.radius, o.radius * o.flat, o.radius));
  const withUV = (g) => {
    const a = g.attributes.position, uv = new Float32Array(a.count * 2);
    for (let i = 0; i < a.count; i++) { uv[i * 2] = (a.getX(i) + a.getZ(i) * 0.7) * 0.42; uv[i * 2 + 1] = (a.getY(i) + a.getZ(i) * 0.25) * 0.42; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
  };
  const stones = [0, 1, 2].map((k) => new InstanceField(rocks.filter((_, i) => i % 3 === k), rockAt, [
    { geometry: withUV(rockGeometry(20 + k, 4)), material: stone, range: 60, cast: true },
    { geometry: withUV(rockGeometry(20 + k, 3)), material: stone, range: 200 },
    { geometry: withUV(rockGeometry(20 + k, 1)), material: stone, range: 660 },
  ], group));

  /* ice crystals: frosted skin, clear coat, a cold glow from inside */
  const frost = instancedMaterial(new THREE.MeshPhysicalMaterial({ color: 0xa9dcf5, roughness: 0.34, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0x1c6f9c, emissiveIntensity: 0.32, transparent: true, opacity: 0.86, envMapIntensity: 1.4, map: createPBRSet('ice', { size: 128 }).map }), 'rock');
  const ices = new InstanceField(crystals, (o, m) => m.compose(p.set(o.x, o.y, o.z), q.setFromEuler(e.set(0, o.turn, 0)), s.set(o.size, o.size, o.size)), [{ geometry: crystalGeometry(4), material: frost, range: 320, cast: true }], group);

  /* ramps */
  const timber = instancedMaterial(new THREE.MeshStandardMaterial({ ...createPBRSet('wood', { size: 256 }), roughness: 1, metalness: 0 }), 'wood');
  const rust = createPBRSet('rust', { size: 256, repeat: 1 }), iron = instancedMaterial(new THREE.MeshStandardMaterial({ ...rust, roughness: 1, metalness: 1 }), 'metal');
  const rampAt = (o, m) => {
    // sheared so the base follows the slope while the posts stay upright
    m.set(o.dz * o.width, 0, o.dx * o.length, o.x, 0, o.rise, o.h1 - o.h0, o.h0, -o.dx * o.width, 0, o.dz * o.length, o.z, 0, 0, 0, 1);
  };
  const ramps = new InstanceField(kickers, rampAt, [{ geometry: kickerGeometry(), material: timber, range: 700, cast: true }], group, (o) => o.length * 1.2);
  const rampIron = new InstanceField(kickers, rampAt, [{ geometry: kickerTrim(), material: iron, range: 160, cast: true }], group, (o) => o.length * 1.2);
  const arrows = markBloom(instancedMaterial(new THREE.MeshStandardMaterial({ color: 0xff5a14, emissive: 0xff5a14, emissiveIntensity: 1.25, roughness: 0.5 }), 'paint'), 0.45);
  const rampPaint = new InstanceField(kickers, rampAt, [{ geometry: kickerPaint(), material: arrows, range: 420 }], group, (o) => o.length * 1.2);

  /* trail flags: ripstop cloth that snaps in the wind */
  const cloth = new THREE.PlaneGeometry(0.62, 0.42, 8, 2).translate(0.33, 1.72, 0), pole = new THREE.CylinderGeometry(0.018, 0.024, 2.2, 6).translate(0, 0.85, 0);
  const flagCloth = new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide });
  flagCloth.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n uniform float uTime;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n float w = position.x * 1.6; transformed.z += sin(uTime * 9.0 - position.x * 9.0 + instanceMatrix[3].x) * 0.085 * w; transformed.y -= w * 0.03;');
  };
  const waving = flagCloth.onBeforeCompile;
  flagCloth.onBeforeCompile = (shader) => { waving(shader); shader.vertexShader = shader.vertexShader.replace('uniform float uTime;', 'uniform float uTime; attribute vec3 aInst; varying vec3 vInk;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vInk = aInst;'); shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n varying vec3 vInk;').replace('#include <map_fragment>', 'diffuseColor.rgb = vInk;'); };
  flagCloth.customProgramCacheKey = () => 'peakshift-flag'; fading(flagCloth); look(flagCloth, 0.6, 0.5);
  const waved = flags.map((f) => ({ ...f, sun: f.color[0], tint: f.color[1], snow: f.color[2] })), flagAt = (f, m) => m.compose(p.set(f.x, f.y, f.z), q.setFromEuler(e.set(0, f.turn, 0)), s.set(1, 1, 1));
  const flagFields = [[cloth, flagCloth, 300], [pole, look(fading(new THREE.MeshStandardMaterial({ color: 0xe8ecef, roughness: 0.35, metalness: 0.2 }), 'pole'), 0.5, 0.4), 300]].map(([geometry, material, range]) => new InstanceField(waved, flagAt, [{ geometry, material, range, cast: true }], group, () => 2.6));

  /* bend markers: weathered frames with glowing chevrons */
  const chevron = (left) => canvasPanel(256, 128, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; for (let i = 0; i < 3; i++) { const x = 20 + i * 78, d = left ? 1 : -1, a = left ? x : x + 56; g.beginPath(); g.moveTo(a, h / 2); g.lineTo(a + 34 * d, 14); g.lineTo(a + 60 * d, 14); g.lineTo(a + 26 * d, h / 2); g.lineTo(a + 60 * d, h - 14); g.lineTo(a + 34 * d, h - 14); g.fill(); } });
  const signFields = [], props = [];
  /** Single objects that are skipped as a whole when they are out of view or too far to matter. */
  const prop = (object, x, y, z, radius, range = 2200) => { props.push({ object, sphere: new THREE.Sphere(V(x, y, z), radius), range }); return object; };
  for (const left of [true, false]) {
    const list = signs.filter((o) => o.left === left); if (!list.length) continue;
    const tex = chevron(left), face = markBloom(fading(new THREE.MeshStandardMaterial({ color: 0x101418, emissive: 0xff7a1a, emissiveMap: tex, emissiveIntensity: 1.7, roughness: 0.3 }), 'sign'), 0.5);
    const frameGeo = mergeGeometries([new THREE.BoxGeometry(1.5, 0.78, 0.05).translate(0, 1.15, -0.035), new THREE.BoxGeometry(0.07, 1.8, 0.07).translate(0.6, 0.3, -0.05), new THREE.BoxGeometry(0.07, 1.8, 0.07).translate(-0.6, 0.3, -0.05)]);
    const signAt = (o, m) => m.compose(p.set(o.x, o.y, o.z), q.setFromEuler(e.set(0, o.yaw, 0)), s.set(1, 1, 1)), lit = list.map((o) => ({ ...o, sun: 1, tint: 0.5, snow: 0.3 }));
    signFields.push(new InstanceField(lit, signAt, [{ geometry: new THREE.PlaneGeometry(1.4, 0.68).translate(0, 1.15, 0), material: face, range: 420 }], group, () => 2), new InstanceField(lit, signAt, [{ geometry: frameGeo, material: iron, range: 420, cast: true }], group, () => 2));
  }

  /* beacons: pass one to bank a little boost */
  const post = mergeGeometries([new THREE.CylinderGeometry(0.06, 0.09, 3.0, 10).translate(4.6, 1.2, 0), new THREE.CylinderGeometry(0.06, 0.09, 3.0, 10).translate(-4.6, 1.2, 0), new THREE.CylinderGeometry(0.16, 0.12, 0.16, 12).translate(4.6, 2.72, 0), new THREE.CylinderGeometry(0.16, 0.12, 0.16, 12).translate(-4.6, 2.72, 0)]);
  const lampGeo = mergeGeometries([4.6, -4.6].map((x) => new THREE.SphereGeometry(0.15, 14, 10).scale(1, 1.25, 1).translate(x, 2.95, 0)));
  const plainRust = new THREE.MeshStandardMaterial({ ...rust, roughness: 1, metalness: 1 });
  const lampOn = markBloom(new THREE.MeshStandardMaterial({ color: 0x331204, emissive: 0xff6a14, emissiveIntensity: 9 })), lampOff = markBloom(new THREE.MeshStandardMaterial({ color: 0x0a2a1c, emissive: 0x30ffa0, emissiveIntensity: 1.1 }), 0.6);
  const gates = beacons.map((b) => {
    const g = new THREE.Group(); g.position.set(b.x, b.y, b.z); g.rotation.y = b.yaw;
    const a = new THREE.Mesh(post, plainRust), l = new THREE.Mesh(lampGeo, lampOn); a.castShadow = true; g.add(a, l); group.add(prop(g, b.x, b.y + 2, b.z, 6, 620));
    return { ...b, lamp: l, taken: false };
  });

  /* summit hut, valley lodge, mast, finish arch */
  const plainWood = new THREE.MeshStandardMaterial({ ...createPBRSet('wood', { size: 256 }), roughness: 1, metalness: 0 });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xe9f1f8, roughness: 0.9 }), glowPane = markBloom(new THREE.MeshStandardMaterial({ color: 0x2a1a0a, emissive: 0xffa64a, emissiveIntensity: 2.0 }), 0.35), slateMat = new THREE.MeshStandardMaterial({ ...createPBRSet('slate', { size: 256 }), roughness: 1 });
  const add = (geometry, material, parent) => { const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh; };
  const boxes = (list) => mergeGeometries(list.map(([w, h, d, x, y, z, r = 0]) => new THREE.BoxGeometry(w, h, d).rotateZ(r).translate(x, y, z)));
  function cabin(x, z, yaw, k, snowy) {
    const g = new THREE.Group(), w = 9 * k, d = 7 * k, h = 3.2 * k, rise = 2.9 * k, len = Math.hypot(w / 2 + 1, rise), tilt = Math.atan2(rise, w / 2 + 1);
    g.position.set(x, terrain.heightAt(x, z), z); g.rotation.y = yaw;
    const logs = []; for (let i = 0; i < 9; i++) { const y = (i + 0.5) * h / 9; logs.push([w, h / 9.6, 0.3, 0, y, d / 2], [w, h / 9.6, 0.3, 0, y, -d / 2], [0.3, h / 9.6, d, w / 2, y, 0], [0.3, h / 9.6, d, -w / 2, y, 0]); }
    for (let i = 0; i < 7; i++) { const t = (i + 0.5) / 7, ww = w * (1 - t); for (const s1 of [1, -1]) logs.push([ww, rise / 7.4 * 0.86, 0.26, 0, h + t * rise * 0.86, s1 * d / 2]); }
    add(boxes([...logs, [w + 3, 0.2, d + 5, 0, 0.1, 1]]), plainWood, g);
    add(boxes([[w + 2, 3, d + 3, 0, -1.5, 0], [1.1 * k, 3.4 * k, 1.1 * k, w * 0.28, h + rise * 0.7, -d * 0.2]]), slateMat, g);
    add(boxes([1, -1].map((s1) => [len + 0.5, 0.22, d + 1.8, s1 * (w / 4 + 0.5) * 0.98, h + rise / 2 * 0.95, 0, -s1 * tilt])), plainWood, g);
    if (snowy) add(boxes([1, -1].map((s1) => [len + 0.3, 0.34, d + 1.7, s1 * (w / 4 + 0.5), h + rise / 2 + 0.22, 0, -s1 * tilt])), snowMat, g);
    add(boxes([[1.5 * k, 1.2 * k, 0.34, -w * 0.28, h * 0.58, d / 2], [1.5 * k, 1.2 * k, 0.34, w * 0.28, h * 0.58, d / 2], [0.34, 1.2 * k, 1.8 * k, w / 2, h * 0.58, 0], [0.34, 1.2 * k, 1.8 * k, -w / 2, h * 0.58, 0]]), glowPane, g);
    group.add(prop(g, x, g.position.y + 2, z, 14)); return g;
  }
  cabin(24, -634, -0.35, 0.8, true); cabin(-38, 628, 2.75, 1.25, false);
  const mast = new THREE.Group(), my = terrain.heightAt(-22, -640); mast.position.set(-22, my, -640);
  add(mergeGeometries([...[0, 1, 2].map((i) => { const a = i * PI * 2 / 3; return pipe([[Math.cos(a) * 1.5, -1, Math.sin(a) * 1.5], [Math.cos(a) * 0.25, 26, Math.sin(a) * 0.25]], 0.09, { seg: 6 }); }), ...Array.from({ length: 12 }, (_, i) => new THREE.TorusGeometry(mix(1.45, 0.3, i / 12), 0.045, 5, 3).rotateX(PI / 2).translate(0, i * 2.1 + 0.6, 0))]), plainRust, mast);
  const blink = markBloom(new THREE.MeshStandardMaterial({ color: 0x300404, emissive: 0xff2010, emissiveIntensity: 8 })); add(new THREE.SphereGeometry(0.3, 12, 8).translate(0, 26.3, 0), blink, mast); group.add(prop(mast, -22, my + 13, -640, 16));

  const arch = new THREE.Group(); arch.position.set(0, terrain.heightAt(0, FINISH_Z), FINISH_Z); arch.rotation.y = PI;
  add(mergeGeometries([...[1, -1].map((k) => new THREE.CylinderGeometry(0.22, 0.28, 8, 14).translate(k * 8.5, 3, 0)), ...[5.2, 6.8].map((y) => new THREE.CylinderGeometry(0.1, 0.1, 17, 8).rotateZ(PI / 2).translate(0, y, 0)), ...Array.from({ length: 16 }, (_, i) => new THREE.CylinderGeometry(0.05, 0.05, 1.95, 6).rotateZ(i % 2 ? 0.6 : -0.6).translate((i - 7.5) * 1.08, 6, 0))]), plainRust, arch);
  const banner = canvasPanel(1024, 128, (g, w, h) => { g.fillStyle = '#05070a'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = 'italic 900 104px "Arial Narrow", "Roboto Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('PEAK SHIFT   FINISH', w / 2, h / 2 + 6, w - 60); });
  add(new THREE.PlaneGeometry(12.5, 1.5).translate(0, 6, 0.25), markBloom(new THREE.MeshStandardMaterial({ color: 0x0a0c10, emissive: 0xffb070, emissiveMap: banner, emissiveIntensity: 2.4, roughness: 0.4 }), 0.55), arch); group.add(prop(arch, 0, arch.position.y + 4, FINISH_Z, 12));

  /* gondola line from the lodge to the summit */
  const from = V(62, 0, 590), to = V(52, 0, -628), towers = 15, tops = [];
  for (let i = 0; i < towers; i++) { const t = i / (towers - 1), x = mix(from.x, to.x, t), z = mix(from.z, to.z, t); tops.push(V(x, Math.max(terrain.heightAt(x, z), terrain.heightAt(x, z + 12), terrain.heightAt(x, z - 12)) + 13, z)); }
  for (let pass = 0; pass < 3; pass++) for (let i = 1; i < towers - 1; i++) tops[i].y = Math.max(tops[i].y, (tops[i - 1].y + tops[i + 1].y) / 2 - 7);
  for (const t of tops) {
    const g = terrain.heightAt(t.x, t.z), h = t.y - g + 2, wheels = [1, -1].flatMap((k) => [-0.9, -0.3, 0.3, 0.9].map((z) => new THREE.CylinderGeometry(0.17, 0.17, 0.10, 14).rotateZ(PI / 2).translate(t.x + k * 2.5, t.y + 0.22, t.z + z)));
    const arm = new THREE.BoxGeometry(5.6, 0.30, 0.42).toNonIndexed(), parts = [new THREE.CylinderGeometry(0.24, 0.46, h, 16).translate(t.x, g + h / 2 - 2, t.z), arm.translate(t.x, t.y, t.z), ...[1, -1].map((k) => new THREE.BoxGeometry(0.14, 0.34, 2.4).translate(t.x + k * 2.5, t.y + 0.12, t.z)), ...[1, -1].map((k) => new THREE.BoxGeometry(2.5, 0.16, 0.16).rotateZ(k * 0.5).translate(t.x + k * 1.15, t.y - 0.62, t.z)), ...Array.from({ length: Math.floor(h / 0.6) }, (_, i) => new THREE.BoxGeometry(0.42, 0.04, 0.06).translate(t.x, g + i * 0.6, t.z + 0.50)), ...wheels];
    prop(add(mergeGeometries(parts.map((q) => (q.index ? q.toNonIndexed() : q))), plainRust, group), t.x, g + h / 2, t.z, h / 2 + 4, 1500);
  }
  const line = (side, t, out) => { const f = clamp(t, 0, 0.99999) * (towers - 1), i = Math.floor(f), k = f - i, a = tops[i], b = tops[i + 1]; return out.set(mix(a.x, b.x, k) + side * 2.5, mix(a.y, b.y, k) + 0.4 - Math.sin(k * PI) * 2.4, mix(a.z, b.z, k)); };
  const steelRope = new THREE.MeshStandardMaterial({ color: 0x2b3036, roughness: 0.5, metalness: 0.8 });
  for (const side of [1, -1]) for (let i = 0; i < towers - 1; i++) {
    const pts = Array.from({ length: 11 }, (_, k) => line(side, (i + k / 10) / (towers - 1), V(0, 0, 0))), mid = pts[5];
    prop(add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.045, 5), steelRope, group), mid.x, mid.y, mid.z, pts[0].distanceTo(pts[10]) / 2 + 2, 900);
  }
  const CARS = 18, carBody = new THREE.InstancedMesh(mergeGeometries([new THREE.SphereGeometry(1, 18, 12).scale(0.95, 0.95, 1.15).translate(0, -3.1, 0), new THREE.BoxGeometry(0.08, 2.3, 0.1).translate(0, -1.15, 0), new THREE.BoxGeometry(0.22, 0.24, 0.8)]), new THREE.MeshPhysicalMaterial({ color: 0xd63a12, roughness: 0.3, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 }), CARS);
  const carGlass = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 18, 8, 0, PI * 2, PI * 0.30, PI * 0.26).scale(0.975, 0.975, 1.175).translate(0, -3.1, 0), new THREE.MeshPhysicalMaterial({ color: 0x0c1822, roughness: 0.04, clearcoat: 1 }), CARS);
  for (const c of [carBody, carGlass]) { c.castShadow = true; c.frustumCulled = false; group.add(c); }
  const car = new THREE.Sphere(V(0, 0, 0), 4);

  for (const m of [needle]) look(m, 0.75, 0.30); for (const m of [stone, timber, iron, plainRust, plainWood, slateMat]) look(m, 0.55, 0.32); look(frost, 0.5, 0.7); look(snowMat, 0.5, 0.2);
  markBloom(frost, 0.30);
  const fields = [...shapes, ...stones, ices, ramps, rampIron, rampPaint, ...flagFields, ...signFields];
  let wait = 0;
  return {
    group, beacons: gates, kickers, stats: { shown: 0, total: fields.reduce((n, f) => n + f.count, 0) + props.length },
    setDetail({ treeRange, midRange, farRange, endRange, rockRange }) { shapes.forEach((f) => f.setRanges([treeRange, midRange, farRange, endRange])); stones.forEach((f) => f.setRanges([rockRange, rockRange * 3.2, 660])); wait = 0; },
    take(gate) { gate.taken = true; gate.lamp.material = lampOff; },
    reset() { for (const g of gates) { g.taken = false; g.lamp.material = lampOn; } },
    update(dt, camera, view) {
      time.value += dt; wait -= dt; const t = time.value; let cars = 0;
      lampOn.emissiveIntensity = 8 + Math.sin(t * 5) * 2.5; blink.emissiveIntensity = Math.sin(t * 2.6) > 0.3 ? 9 : 0.4;
      for (let i = 0; i < CARS; i++) {
        const k = (i / CARS + t * 0.0035) % 1, up = k < 0.5; line(up ? 1 : -1, up ? k * 2 : 2 - k * 2, p); car.center.set(p.x, p.y - 2, p.z); if (!view.sees(car)) continue;
        m4.makeRotationZ(Math.sin(t * 0.9 + i) * 0.04).setPosition(p); carBody.setMatrixAt(cars, m4); carGlass.setMatrixAt(cars++, m4);
      }
      for (const c of [carBody, carGlass]) { c.count = cars; c.visible = cars > 0; c.instanceMatrix.needsUpdate = true; }
      if (wait > 0 && view.turned < 0.045) return;                // sooner when the camera swings
      wait = 0.12; view.turned = 0; let shown = 0;
      for (const o of props) { const d = o.sphere.center.distanceTo(camera.position); o.object.visible = d < o.range && view.sees(o.sphere); if (o.object.visible) shown++; }
      for (const f of fields) { f.refresh(camera.position, view); shown += f.shown; }
      this.stats.shown = shown;
    },
  };
}
