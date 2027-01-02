import * as THREE from 'three';
import { createPBRSet } from './textures.js';
import { clamp, mix, smooth } from './noise.js';
import { QUALITY } from './config.js';
import { SPECS } from './specs.js';
import { look } from './style.js';

const lite = QUALITY.terrainTexture < 512;

/* ---------- tracks pressed into the ground ---------- */
/** One ring buffer of ground-hugging quads. Tyres print tread, boards leave a smooth trough that widens as they slide. */
function createTracks(scene, terrain) {
  const SEG = 130, PARTS = lite ? 11 : 20, CAP = SEG * PARTS, GAP = 0.34;
  /* the ring is cut into short stretches with their own bounds, so track behind the camera is never drawn */
  const index = new Uint16Array(SEG * 6); for (let i = 0; i < SEG; i++) index.set([0, 1, 2, 1, 3, 2].map((k) => k + i * 4), i * 6);
  const strips = Array.from({ length: PARTS }, () => {
    const g = new THREE.BufferGeometry(), a = {}; for (const [k, n] of [['position', 3], ['normal', 3], ['uv', 2], ['aRut', 4]]) { a[k] = new THREE.BufferAttribute(new Float32Array(SEG * 4 * n), n).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a[k]); }
    g.setIndex(new THREE.BufferAttribute(index, 1)); g.setDrawRange(0, 0); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0); return { g, a, box: new THREE.Box3() };
  });
  const head = { value: 0 }, set = createPBRSet('rut', { size: 256, anisotropy: QUALITY.anisotropy });
  const material = new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(2.2, 2.2),
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6,
  });
  for (const t of [set.metalnessMap, set.aoMap]) t.dispose();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHead = head;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n attribute vec4 aRut; varying vec4 vRut; varying vec2 vRutUv;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vRut = aRut; vRutUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n varying vec4 vRut; varying vec2 vRutUv; uniform float uHead;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float across = abs(fract(vRutUv.x * 2.0) - 0.5) * 2.0;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.34, 0.25, 0.18), vRut.w);
        diffuseColor.a = vRut.x * (1.0 - smoothstep(0.74, 1.0, across)) * (1.0 - smoothstep(${(CAP * 0.75).toFixed(1)}, ${(CAP * 0.97).toFixed(1)}, uHead - vRut.z))
          * (1.0 - smoothstep(60.0, 95.0, length(vViewPosition)));`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(/getDirectionalLightInfo\( directionalLight, directLight \);/, '$&\n directLight.color *= vRut.y;'));
  };
  material.customProgramCacheKey = () => 'peakshift-rut';
  look(material, 0.34, 0); for (const { g } of strips) { const mesh = new THREE.Mesh(g, material); mesh.receiveShadow = true; mesh.renderOrder = 1; mesh.name = 'tracks'; scene.add(mesh); }
  const pen = { on: false, l: new THREE.Vector3(), r: new THREE.Vector3(), nl: new THREE.Vector3(), nr: new THREE.Vector3(), at: new THREE.Vector3(), v: 0, depth: 0, kind: '' };
  const l = new THREE.Vector3(), r = new THREE.Vector3(), nl = new THREE.Vector3(), nr = new THREE.Vector3(), side = new THREE.Vector3(), go = new THREE.Vector3();
  let count = 0;
  return {
    clear() { pen.on = false; count = 0; head.value = 0; for (const { g, box } of strips) { g.setDrawRange(0, 0); box.makeEmpty(); } },
    update(state) {
      const spec = SPECS[state.id], s = state.surface;
      const depth = state.mode === 'ground' && spec.tracks ? clamp(s.powder + s.packed * 0.62 + s.ice * 0.20 + s.dirt * 0.55 + s.moss * 0.28) : 0;
      if (depth < 0.08) { pen.on = false; return; }
      const gap = pen.on ? pen.at.distanceTo(state.ground) : Infinity; if (gap < GAP) return;
      go.subVectors(state.ground, pen.at); const joined = pen.on && gap < 3 && pen.kind === spec.tracks; if (!joined) go.copy(state.heading);
      side.crossVectors(state.normal, go).normalize();
      const edge = spec.tracks === 'edge', width = (spec.width + 0.05) * (1 + s.powder * 0.35) * (1 + Math.min(edge ? 2.4 : 2.0, Math.abs(state.heading.dot(side)) * (edge ? 3.2 : 4)));
      for (const [p, n, k] of [[l, nl, 1], [r, nr, -1]]) { p.copy(state.ground).addScaledVector(side, width * k); p.y = terrain.heightAt(p.x, p.z) + 0.014; terrain.normalAt(p.x, p.z, n); }
      if (joined) {
        const n0 = count % CAP, q = n0 % SEG, { g, a: A, box } = strips[Math.floor(n0 / SEG)], v1 = pen.v + gap / 0.5, u0 = edge ? 0.504 : 0.004, u1 = edge ? 0.996 : 0.496, earth = clamp(s.dirt + s.moss);
        [[pen.l, pen.nl, u0, pen.v, pen.depth], [pen.r, pen.nr, u1, pen.v, pen.depth], [l, nl, u0, v1, depth], [r, nr, u1, v1, depth]].forEach(([p, n, u, v, d], c) => {
          const i = q * 4 + c; A.position.setXYZ(i, p.x, p.y, p.z); A.normal.setXYZ(i, n.x, n.y, n.z); A.uv.setXY(i, u, v); A.aRut.setXYZW(i, d, s.sun, count, earth);
        });
        for (const k in A) { const t = A[k], per = t.itemSize * 4; t.addUpdateRange(q * per, per); t.needsUpdate = true; }   // three.js clears the ranges once they are uploaded
        if (!q) box.makeEmpty(); for (const p of [pen.l, pen.r, l, r]) box.expandByPoint(p); box.getBoundingSphere(g.boundingSphere); g.setDrawRange(0, (q + 1) * 6);
        count++; pen.v = v1 > 200 ? v1 % 1 : v1; head.value = count;
      } else pen.depth = 0;
      pen.l.copy(l); pen.r.copy(r); pen.nl.copy(nl); pen.nr.copy(nr); pen.at.copy(state.ground); pen.depth = depth; pen.on = true; pen.kind = spec.tracks;
    },
  };
}

/** Normal blending for colour, while the alpha channel is cleared towards the bloom mask: bright specks glow, dull ones cannot. */
const GLOW = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };

/* ---------- spray: powder, snow clods, ice shards, dust and earth ---------- */
const PUFF = 0, CLOD = 1, SHARD = 2, DUST = 3, EARTH = 4, FLAME = 5, SPARK = 6;
function createSpray(scene, sun) {
  const CAP = lite ? 700 : 1500, P = new Float32Array(CAP * 3), S = new Float32Array(CAP * 3), D = new Float32Array(CAP * 4), life = new Float32Array(CAP), span = new Float32Array(CAP).fill(1), kind = new Uint8Array(CAP), size = new Float32Array(CAP);
  const g = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array(CAP * 3), 3).setUsage(THREE.DynamicDrawUsage), data = new THREE.BufferAttribute(new Float32Array(CAP * 4), 4).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', pos); g.setAttribute('aData', data);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, uniforms: { uSun: sun, uScale: { value: 800 } }, ...GLOW,
    vertexShader: /* glsl */`
      attribute vec4 aData; varying vec3 vPuff; uniform float uScale;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = aData.y > 0.0 ? clamp(aData.x * uScale / max(0.3, -mv.z), 1.5, 280.0) : 0.0; vPuff = aData.yzw;
        vPuff.x *= smoothstep(0.35, 1.7, -mv.z);   // never a white wall in the camera
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vPuff; uniform float uSun;
      float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 q = gl_PointCoord - 0.5; float d = length(q) * 2.0, k = vPuff.y, shape; vec3 c; float lit = 0.35 + 0.65 * uSun;
        if (k > 4.5) { shape = 1.0 - smoothstep(0.0, 1.0, d); gl_FragColor = vec4(mix(vec3(3.0, 0.55, 0.08), vec3(5.0, 3.2, 1.4), shape), shape * vPuff.x); if (gl_FragColor.a < 0.01) discard; return; }
        if (k > 1.5 && k < 2.5) {                       // a splinter of ice, spinning and flashing
          float a = vPuff.z * 40.0 + vPuff.x * 9.0; vec2 r = mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
          shape = 1.0 - smoothstep(0.75, 1.0, abs(r.x) * 7.0 + abs(r.y) * 2.1);
          float flash = pow(abs(sin(a * 2.3)), 12.0); c = mix(vec3(0.42, 0.74, 0.95), vec3(0.92, 0.98, 1.0), 0.35 + r.y) * (0.5 + 0.6 * lit) + flash * vec3(2.6, 3.2, 3.6) * (0.3 + 0.7 * uSun);
        } else if (k > 0.5 && k < 1.5) { shape = 1.0 - smoothstep(0.55, 1.0, d); c = mix(vec3(0.40, 0.52, 0.74), vec3(1.02, 0.98, 0.95), lit * (0.62 - q.y * 0.7)); }
        else if (k > 3.5) { shape = 1.0 - smoothstep(0.6, 1.0, d + n(q * 9.0 + vPuff.z * 30.0) * 0.35); c = mix(vec3(0.10, 0.065, 0.04), vec3(0.34, 0.22, 0.13), lit * (0.6 - q.y)); }
        else {
          shape = (1.0 - smoothstep(0.1, 1.0, d)) * (0.45 + 0.85 * n(q * 7.0 + vPuff.z * 40.0));
          c = k > 2.5 ? mix(vec3(0.20, 0.17, 0.15), vec3(0.62, 0.48, 0.34), lit * (0.62 - q.y * 0.6)) : mix(vec3(0.40, 0.52, 0.74), vec3(1.02, 0.98, 0.95), lit * (0.62 - q.y * 0.7));
        }
        float a = shape * min(vPuff.x, 1.0); if (a < 0.004) discard;
        gl_FragColor = vec4(c, a);
      }`,
  });
  const points = new THREE.Points(g, material); points.frustumCulled = false; points.renderOrder = 5; points.name = 'spray'; scene.add(points);
  let next = 0, amount = 1, due = 0; const R = Math.random, v = new THREE.Vector3(), ahead = new THREE.Vector3();
  /** Drops one particle at p with velocity v. */
  function put(type, p, scatter, scale = 1) {
    const i = next; next = (next + 1) % CAP; const heavy = type === CLOD || type === EARTH || type === SHARD || type === SPARK;
    P[i * 3] = p.x + (R() - 0.5) * 0.25; P[i * 3 + 1] = p.y + 0.05; P[i * 3 + 2] = p.z + (R() - 0.5) * 0.25;
    for (let c = 0; c < 3; c++) S[i * 3 + c] = v.getComponent(c) * (0.55 + R() * 0.75) + (R() - 0.5) * scatter;
    kind[i] = type; life[i] = span[i] = type === FLAME ? 0.16 + R() * 0.16 : heavy ? 0.6 + R() * 0.7 : 0.7 + R() * 1.0;
    size[i] = scale * (type === SPARK ? 0.05 + R() * 0.06 : type === SHARD ? 0.05 + R() * 0.11 : heavy ? 0.022 + R() * 0.05 : type === FLAME ? 0.16 + R() * 0.1 : 0.24 + R() * 0.34); D[i * 4 + 3] = R();
  }
  const pick = (s) => { let r = R() * (s.powder + s.packed + s.ice + s.dirt + s.moss + s.slate * 0.5 + 1e-4); for (const k of ['powder', 'packed', 'ice', 'dirt', 'moss']) { if ((r -= s[k]) < 0) return k; } return 'slate'; };
  const types = { powder: [PUFF, PUFF, CLOD], packed: [PUFF, CLOD, CLOD], ice: [SHARD, SHARD, SHARD, PUFF], dirt: [DUST, EARTH, EARTH], moss: [EARTH, DUST], slate: [DUST] };
  const kindAt = (s) => { const t = types[pick(s)]; return t[Math.floor(R() * t.length)]; };
  return {
    setAmount(k) { amount = k; }, clear() { life.fill(0); due = 0; },
    /** A ring thrown out by a landing or a fall. */
    burst(p, s, force, drift) {
      const n = Math.round(clamp(force / 9, 0.1, 1.5) * 95 * amount * (lite ? 0.6 : 1));
      for (let i = 0; i < n; i++) { const a = R() * 6.283, out = 1.2 + R() * force * 0.55; v.set(Math.cos(a) * out + drift.x * 0.35, 0.8 + R() * force * 0.34, Math.sin(a) * out + drift.z * 0.35); put(kindAt(s), p, 0.8, 1 + clamp(force / 14) * 0.8); }
    },
    /** A fall: everything loose is ripped up and thrown along the line of travel, with sparks where metal meets rock. */
    wreck(p, s, into, hard, metal) {
      const scale = amount * (lite ? 0.6 : 1), n = Math.round((110 + 150 * hard) * scale), speed = Math.hypot(into.x, into.z);
      for (let i = 0; i < n; i++) { const a = (R() - 0.5) * 1.5, c = Math.cos(a), q = Math.sin(a), k = 0.25 + R() * 0.75; v.set((into.x * c - into.z * q) * k * 0.85, 1 + R() * (2.5 + speed * 0.30), (into.z * c + into.x * q) * k * 0.85); put(kindAt(s), p, 2.2, 1.1 + hard * 0.9); }
      for (let i = 0; i < (metal ? 46 : 10) * scale; i++) { v.set(into.x * (0.2 + R() * 0.7), 1 + R() * 6, into.z * (0.2 + R() * 0.7)); put(SPARK, p, 5); }
    },
    twigs(p) { for (let i = 0; i < 26 * amount; i++) { v.set((R() - 0.5) * 3, 1 + R(), (R() - 0.5) * 3); put(R() < 0.6 ? PUFF : CLOD, p, 2); } },
    kick({ state, pos: p }) { v.copy(state.heading).multiplyScalar(state.speed * 0.5).addScaledVector(state.normal, R() * 2); put(FLAME, p.clone().addScaledVector(state.heading, -0.7).addScaledVector(state.normal, 0.3), 3.2, 1.5); },
    update(dt, ride, viewHeight, fov, eye) {
      material.uniforms.uScale.value = viewHeight / (2 * Math.tan(fov * Math.PI / 360));
      const { state } = ride, s = state.surface, riding = state.mode === 'ground' && !s.wood;
      if (riding && state.speed > 2) {
        /* thrown outward from the loaded edge, harder with speed, angle and sliding */
        const turn = Math.abs(state.lean), moto = SPECS[state.id].engine ? 1 : 0, roost = moto * state.drive, board = SPECS[state.id].spray, loose = s.powder * 1.5 + s.packed * 0.9 + s.ice * 1.1 + s.dirt * 0.9 + s.moss * 0.5;
        const power = clamp(turn * 0.9 + state.slip * 0.16 + (state.braking ? 0.55 : 0) + roost * 0.7 + (state.boosting ? 0.25 : 0), 0, 1.6);
        due = Math.min(due + dt * amount * (lite ? 0.6 : 1) * loose * board * (power * (40 + state.speed * 9) + s.powder * state.speed * 2.2 + s.dirt * state.speed * 0.5), 60);
        const out = Math.sign(state.lean || 1) * -1;
        while (due >= 1) {
          due--; const fan = (0.4 + R()) * (1 + state.speed * 0.17) * (0.35 + power), back = state.speed * (0.10 + roost * 0.25);
          v.copy(state.side).multiplyScalar(-out * fan * (turn > 0.12 || state.slip > 1 ? 1 : R() - 0.5)).addScaledVector(state.heading, state.speed * 0.45 - back * (roost ? 2.6 : 1)).addScaledVector(state.normal, 0.6 + R() * (1 + power * 2.8 + roost * 2.2));
          put(kindAt(s), state.ground, 0.7, 0.75 + power * 0.55);
        }
      } else due = 0;
      if (state.boosting) { const n = R() < dt * 90 * amount ? 2 : 1; for (let i = 0; i < n; i++) { v.copy(state.heading).multiplyScalar(state.speed * 0.72); const p = ride.renderPos.clone().addScaledVector(state.heading, -0.75).addScaledVector(state.normal, 0.34); put(FLAME, p, 0.9); } }
      for (let i = 0; i < CAP; i++) {
        if (life[i] <= 0) { D[i * 4 + 1] = 0; continue; }
        life[i] -= dt; const t = clamp(life[i] / span[i]), k = kind[i], heavy = k === CLOD || k === SHARD || k === EARTH || k === SPARK, drag = Math.exp(-dt * (heavy ? 0.5 : k === FLAME ? 4 : 2.5));
        S[i * 3] = S[i * 3] * drag + (heavy ? 0 : 0.5 * dt); S[i * 3 + 1] = S[i * 3 + 1] * drag - (heavy ? 9.8 : k === FLAME ? -1 : 1.4) * dt; S[i * 3 + 2] *= drag;
        for (let c = 0; c < 3; c++) P[i * 3 + c] += S[i * 3 + c] * dt;
        D[i * 4] = heavy ? size[i] : k === FLAME ? size[i] * (0.4 + t) : size[i] * (1 + (1 - t) * 2.8); D[i * 4 + 1] = heavy ? Math.min(1, t * 3) * 0.96 : k === FLAME ? t * 0.55 : t * t * (k === DUST ? 0.34 : 0.48); D[i * 4 + 2] = k;
      }
      /* pack what the camera can see to the front of the buffers and draw only that */
      let n = 0; const e = eye.position; eye.getWorldDirection(ahead);
      for (let i = 0; i < CAP; i++) {
        if (life[i] <= 0 || (P[i * 3] - e.x) * ahead.x + (P[i * 3 + 1] - e.y) * ahead.y + (P[i * 3 + 2] - e.z) * ahead.z < 0.25) continue;
        for (let c = 0; c < 3; c++) pos.array[n * 3 + c] = P[i * 3 + c]; for (let c = 0; c < 4; c++) data.array[n * 4 + c] = D[i * 4 + c]; n++;
      }
      g.setDrawRange(0, n); points.visible = n > 0; if (!n) return;
      pos.addUpdateRange(0, n * 3); data.addUpdateRange(0, n * 4); pos.needsUpdate = data.needsUpdate = true;
    },
  };
}

/* ---------- falling snow ---------- */
/** A box of flakes wrapped around the camera in the vertex shader, so it costs no CPU time. */
function createSnowfall(scene) {
  const COUNT = lite ? 1100 : 2400, seed = new Float32Array(COUNT * 4).map(() => Math.random());
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const u = { uTime: { value: 0 }, uScale: { value: 800 }, uVel: { value: new THREE.Vector3() } };
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, uniforms: u,
    vertexShader: /* glsl */`
      attribute vec4 aSeed; uniform float uTime, uScale; uniform vec3 uVel;   // uVel.x: how hard it is snowing
      varying float vA;
      const vec3 BOX = vec3(34.0, 20.0, 34.0);
      void main() {
        float fall = 0.9 + aSeed.w * 1.1;
        vec3 p = aSeed.xyz * BOX + vec3(uTime * 0.9 + sin(uTime * 0.8 + aSeed.w * 40.0) * 0.5, -uTime * fall, uTime * 0.35 + cos(uTime * 0.6 + aSeed.x * 40.0) * 0.5);
        vec3 middle = cameraPosition - vec3(viewMatrix[0][2], viewMatrix[1][2] * 0.6, viewMatrix[2][2]) * 14.0;      // the box hangs ahead of the lens, so no flake falls unseen behind it
        p = mod(p - middle + BOX * 0.5, BOX) - BOX * 0.5 + middle - cameraPosition;
        vec4 mv = viewMatrix * vec4(p + cameraPosition, 1.0); gl_Position = projectionMatrix * mv;
        float d = -mv.z, s = (0.016 + aSeed.y * 0.022) * uScale / max(d, 0.4);
        gl_PointSize = clamp(s, 1.4, 22.0);
        vA = min(1.0, s / 1.4) * smoothstep(0.5, 1.8, d) * (1.0 - smoothstep(19.0, 29.0, length(p))) * 0.85 * uVel.x;
      }`,
    fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = (1.0 - smoothstep(0.35, 1.0, d)) * vA; if (a < 0.01) discard; gl_FragColor = vec4(0.98, 1.0, 1.04, a); }',
  });
  const points = new THREE.Points(g, material); points.frustumCulled = false; points.renderOrder = 6; points.name = 'snowfall'; scene.add(points);
  return { setAmount(k) { g.setDrawRange(0, Math.round(COUNT * k)); }, update(dt, viewHeight, fov, cover) { u.uVel.value.x = cover; u.uTime.value += dt; u.uScale.value = viewHeight / (2 * Math.tan(fov * Math.PI / 360)); } };
}

/* ---------- wind streaks ---------- */
/** Short lines blown past the camera along the line of travel. They fade in with speed. */
function createStreaks(scene) {
  const COUNT = lite ? 90 : 170, seed = new Float32Array(COUNT * 8), end = new Float32Array(COUNT * 2);
  for (let i = 0; i < COUNT; i++) { const s = [Math.random(), Math.random(), Math.random(), Math.random()]; seed.set(s, i * 8); seed.set(s, i * 8 + 4); end[i * 2 + 1] = 1; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 6), 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4)); g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const u = { uWind: { value: new THREE.Vector3() }, uShift: { value: new THREE.Vector3() }, uPower: { value: 0 } };
  const mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, uniforms: u,
    vertexShader: /* glsl */`
      attribute vec4 aSeed; attribute float aEnd; uniform vec3 uWind, uShift; uniform float uPower; varying float vA;
      const vec3 BOX = vec3(22.0, 14.0, 22.0);
      void main() {
        vec3 middle = cameraPosition - vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) * 9.0;
        vec3 p = mod(aSeed.xyz * BOX - middle - uShift * (0.5 + aSeed.w * 0.6) + BOX * 0.5, BOX) - BOX * 0.5 + middle - cameraPosition;
        float d = length(p); vA = uPower * (1.0 - aEnd) * smoothstep(1.6, 4.0, d) * (1.0 - smoothstep(14.0, 19.0, d)) * (0.3 + 0.7 * aSeed.w);
        gl_Position = projectionMatrix * viewMatrix * vec4(p + cameraPosition - uWind * aEnd * (0.030 + 0.045 * aSeed.w), 1.0);
      }`,
    fragmentShader: 'varying float vA; void main() { if (vA < 0.004) discard; gl_FragColor = vec4(0.95, 0.98, 1.05, vA); }',
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.name = 'streaks'; scene.add(mesh);
  return { update(dt, vel, power) { u.uWind.value.copy(vel); u.uShift.value.addScaledVector(vel, dt); for (const c of ['x', 'y', 'z']) u.uShift.value[c] %= 15400; u.uPower.value += (power - u.uPower.value) * (1 - Math.exp(-dt * 5)); mesh.visible = u.uPower.value > 0.01; } };
}

/* ---------- contact shadow ---------- */
/** A soft dark pool under the ride. It shrinks and fades with height, which also shows where a jump will come down. */
function createContactShadow(scene, ride) {
  const N = 8, g = new THREE.PlaneGeometry(1, 1, N, N).rotateX(-Math.PI / 2), base = g.attributes.position.array.slice(), p = g.attributes.position; p.setUsage(THREE.DynamicDrawUsage);
  const u = { uK: { value: 0 } };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, uniforms: u, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv - 0.5; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 vUv; uniform float uK; void main() { float d = length(vUv) * 2.0; gl_FragColor = vec4(0.015, 0.035, 0.085, uK * pow(max(0.0, 1.0 - d), 1.6)); }',
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.name = 'contact-shadow'; scene.add(mesh);
  const out = { y: 0, n: new THREE.Vector3(), wood: false };
  return { update(who = ride) {
    const { state, renderPos: o } = who, high = Math.max(0, state.height), long = mix(SPECS[state.id].wheelbase * 1.5 + 0.35, 1.5, smooth(0, 3, high)) * (1 + high * 0.035), wide = mix(0.75, 1.5, smooth(0, 3, high)) * (1 + high * 0.035);
    u.uK.value = state.mode === 'crash' ? 0.35 : mix(0.62, 0.34, smooth(0, 4, high)) * (1 - smooth(30, 90, high) * 0.6);
    const f = Math.hypot(state.heading.x, state.heading.z) || 1, fx = state.heading.x / f, fz = state.heading.z / f;
    for (let i = 0; i < p.count; i++) { const a = base[i * 3] * wide, b = base[i * 3 + 2] * long, x = o.x + fz * a + fx * b, z = o.z - fx * a + fz * b; p.setXYZ(i, x, ride.ground(x, z, o.y + 0.5, out).y + 0.02, z); }
    p.needsUpdate = true;
  } };
}

export function createEffects({ scene, terrain, camera, renderer, ride, sun }) {
  const tracks = createTracks(scene, terrain), spray = createSpray(scene, sun), snow = createSnowfall(scene), streaks = createStreaks(scene), shadow = createContactShadow(scene, ride);
  const size = new THREE.Vector2(), at = new THREE.Vector3();
  ride.on((type, d) => {
    const s = ride.state;
    if (type === 'land') { if (d.impact > 1.6 && !d.wing || d.impact > 3) spray.burst(ride.pos, s.surface, d.impact, ride.vel); }
    else if (type === 'crash') spray.wreck(ride.pos, s.surface, d.into, d.hard, d.struck === 'rock' || s.surface.slate + (s.surface.wood || 0) > 0.35);
    else if (type === 'tumble') spray.burst(ride.pos, s.surface, d.force * 1.1, ride.vel);
    else if (type === 'boost') for (let i = 0; i < 16; i++) spray.kick(ride);
    else if (type === 'brush') spray.twigs(at.copy(ride.pos).addScaledVector(s.side, 0.5).setY(ride.pos.y + 1.5));
  });
  return {
    setDetail({ particles }) { spray.setAmount(particles); snow.setAmount(particles); },
    reset() { tracks.clear(); spray.clear(); },
    clearAir() { spray.clear(); },
    /** Replays what was kicked up at a recorded moment. */
    again(e) { if (e.type === 'crash') spray.wreck(e.pos, e.surface, e.into, e.hard, e.metal); else spray.burst(e.pos, e.surface, e.force, e.vel); },
    /** The air and shadow for a recorded scene: nothing new is pressed into the snow. */
    updateReplay(dt, ghost) {
      renderer.getDrawingBufferSize(size); spray.update(dt, ghost, size.y, camera.fov, camera); snow.update(dt, size.y, camera.fov, mix(0.12, 1, smooth(90, 170, camera.position.y))); streaks.update(dt, ghost.vel, 0); shadow.update(ghost);
    },
    update(dt) {
      renderer.getDrawingBufferSize(size); const s = ride.state;
      tracks.update(s); spray.update(dt, ride, size.y, camera.fov, camera);
      snow.update(dt, size.y, camera.fov, mix(0.12, 1, smooth(90, 170, camera.position.y)));     // it stops snowing below the snow line
      streaks.update(dt, ride.vel, clamp(smooth(15, 32, s.speed) * 0.5 + (s.boosting ? 0.65 : 0) + s.saving * 0.35 + (s.mode === 'glide' ? smooth(9, 22, s.speed) * 0.3 : 0)));
      shadow.update();
    },
  };
}
