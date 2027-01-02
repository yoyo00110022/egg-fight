import * as THREE from 'three';
import { Noise, clamp, mix, smooth } from './noise.js';
import { WORLD, SUN_DIR, QUALITY } from './config.js';
import { createTerrainArrays } from './textures.js';
import { buildTrails, HALF_WIDTH, SPACING } from './route.js';
import { planScatter } from './scenery.js';
import { look } from './style.js';

const LAYERS = ['powder', 'packed', 'ice', 'slate', 'dirt', 'moss'];
const LOD_STEPS = [1, 2, 4, 8];
const LOD_RANGE = [110, 230, 450];
const SKIRT = 7;

const N1 = new Noise(WORLD.seed), N2 = new Noise(WORLD.seed + 77), N3 = new Noise(WORLD.seed + 311);
const pause = () => new Promise((r) => setTimeout(r, 0));

/* ---------- shape of the land ---------- */
const CLIFFS = [[-335, 34], [-60, 44], [215, 34]];        // z of each rock band and its drop
const PEAKS = [[-345, -540, 88, 150], [0, -668, 46, 120], [352, -520, 104, 160]];

/** One long fall line from the summits to the valley, broken by cliff bands and cut by gullies. */
function landHeight(x, z) {
  const ax = Math.abs(x), wx = x + N2.fbm(x / 190, z / 190, 2) * 46, wz = z + N3.fbm(x / 190, z / 190, 2) * 46;
  const fall = clamp((z + 640) / 1230);
  let h = 24 + 285 * (1 - fall) ** 1.08;
  const ragged = z + N1.fbm(x / 170 + 3, 1.7, 3) * 105 + N3.fbm(x / 42, z / 90, 3) * 15;
  for (const [at, drop] of CLIFFS) h += drop * (1 - smooth(at - 11, at + 11, ragged));
  for (const [px, pz, top, r] of PEAKS) { const d2 = ((x - px) ** 2 + (z - pz) ** 2) / (r * r); if (d2 < 9) h += top * Math.exp(-d2); }
  const open = smooth(600, 470, z) * smooth(-655, -560, z);                                // calm ground at the start and the finish
  h += N1.fbm(wx / 240, wz / 240, 4) * 34 * mix(0.3, 1, open);
  h += (Math.pow(N2.ridged(wx / 150 + 4, wz / 420 + 2, 4), 1.7) * 30 - 9) * open;        // ribs and chutes running downhill
  h += N1.fbm(x / 30, z / 30, 3) * 1.8 * mix(0.35, 1, open);

  // high walls on both sides, peaks behind the summit, an open valley ahead
  const r = Math.hypot(x, z), sunward = Math.max(0, (x * SUN_DIR.x + z * SUN_DIR.z) / (r * Math.hypot(SUN_DIR.x, SUN_DIR.z) + 1e-6));
  const wall = Math.max(smooth(470, 1000, ax), smooth(-690, -1100, z), smooth(760, 1500, z) * 0.8) * (1 - 0.66 * sunward ** 6);
  if (wall > 0) {
    const px = x + N2.fbm(x / 330 + 3, z / 330, 3) * 170, pz = z + N3.fbm(x / 330, z / 330 + 6, 3) * 170;
    h += wall * (70 + N1.fbm(x / 900 + 4.4, z / 900 - 2.2, 2) * 70 + Math.pow(N1.ridged(px / 760 + 2.4, pz / 760 + 7.7, 7), 1.25) * 430 + N2.fbm(px / 95, pz / 95, 3) * 26);
  }
  return h;
}

/** 0 on green ground, 1 on full snow. The line wanders, and lies lower on gentle ground. */
export const snowAt = (x, z, y) => smooth(108, 150, y + N3.fbm(x / 120 + 7, z / 120, 3) * 52);
/** The glacier on the east side, scattered frozen seeps, and the valley tarn. */
function iceAt(x, z, snow) {
  const glacier = smooth(170, 250, x + N1.fbm(z / 90, 4, 2) * 50) * smooth(-330, -270, z) * smooth(40, -30, z);
  const seep = smooth(0.20, 0.36, N2.fbm(x / 52 + 13, z / 52 - 8, 3)) * snow;
  const tarn = 1 - smooth(46, 56, Math.hypot(x + 190, (z - 560) * 1.25) + N1.fbm(x / 30, z / 30, 2) * 9);
  return Math.max(seep, glacier * smooth(-0.28, 0.0, N2.fbm(x / 70, z / 70, 3)) * snow, tarn);
}

/** Cuts every trail into the land. Where trails meet, their beds melt into each other. */
function gradeTrails(heights, trails, row, cells, cell, half, across, along) {
  const size = row * row, sum = new Float32Array(size), weight = new Float32Array(size), reach = 22;
  const near = new Float32Array(size), bed = new Float32Array(size);
  for (const t of trails) {
    near.fill(99); let lo = size, hi = 0;
    for (let s = 0; s < t.samples.length - 1; s++) {
      const a = t.samples[s], b = t.samples[s + 1], dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz, len = Math.sqrt(len2);
      const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach + half) / cell)), i1 = Math.min(cells, Math.ceil((Math.max(a.x, b.x) + reach + half) / cell));
      const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - reach + half) / cell)), j1 = Math.min(cells, Math.ceil((Math.max(a.z, b.z) + reach + half) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = -half + i * cell - a.x, pz = -half + j * cell - a.z, k = clamp((px * dx + pz * dz) / len2), d = Math.hypot(px - dx * k, pz - dz * k), v = j * row + i;
        if (d >= reach || d >= near[v]) continue;
        const side = (px * dz - pz * dx) / len >= 0 ? d : -d;                 // + is left of travel
        near[v] = d; bed[v] = mix(a.y, b.y, k) - clamp(side, -7, 7) * mix(t.bank[s], t.bank[s + 1], k);
        if (d < Math.abs(across[v])) { across[v] = side; along[v] = (s + k) * SPACING; }
        if (v < lo) lo = v; if (v > hi) hi = v;
      }
    }
    for (let v = lo; v <= hi; v++) if (near[v] < reach) { const w = 1 / ((near[v] * near[v] + 1.5) ** 2); sum[v] += w * bed[v]; weight[v] += w; }
  }
  for (let v = 0; v < size; v++) {
    const d = Math.abs(across[v]);
    if (d > reach || !weight[v]) continue;
    heights[v] = mix(sum[v] / weight[v], heights[v], smooth(HALF_WIDTH + 1, 19, d)) + 0.30 * Math.exp(-((d - HALF_WIDTH - 1.1) ** 2) / 0.9);
  }
}

/* ---------- the material ---------- */
function createTerrainMaterial(arrays) {
  const material = look(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 }), 0.34, 0);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tAlbedo = { value: arrays.albedo };
    shader.uniforms.tSurface = { value: arrays.surface };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aGround;   // trail, ice, baked sun visibility, baked sky occlusion
        attribute vec3 aTrail;    // metres across and along the trail, snow cover
        varying vec4 vGround; varying vec3 vTrail; varying vec3 vWorld; varying vec3 vUpNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGround = aGround; vTrail = aTrail; vWorld = position; vUpNormal = normal;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        uniform sampler2DArray tAlbedo;
        uniform sampler2DArray tSurface;
        varying vec4 vGround; varying vec3 vTrail; varying vec3 vWorld; varying vec3 vUpNormal;

        float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
        }
        struct Ground { vec3 color; float height; vec3 normal; float rough; float ao; };

        void tap(float layer, vec2 uv, vec2 gx, vec2 gy, out vec4 a, out vec4 s) {
          a = textureGrad(tAlbedo, vec3(uv, layer), gx, gy);
          s = textureGrad(tSurface, vec3(uv, layer), gx, gy);
          s.xy = s.xy * 2.0 - 1.0;
        }
        // flat layers, projected from above; a second, larger copy breaks up visible tiling
        Ground flatLayer(float layer, float scale, vec2 p, vec2 gx, vec2 gy, vec3 n, float far, float bump) {
          vec4 a, s, a2, s2;
          tap(layer, p * scale, gx * scale, gy * scale, a, s);
          const mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
          float wide = scale * 0.173;
          tap(layer, turn * p * wide, turn * gx * wide, turn * gy * wide, a2, s2);
          s2.xy = s2.xy * turn;
          float k = 0.35 + 0.45 * far;
          Ground g;
          g.color = mix(a.rgb, a2.rgb, k);
          g.height = mix(a.a, a2.a, 0.35);
          vec2 t = (s.xy * (1.0 - 0.6 * far) + s2.xy * 0.8) * bump;
          g.normal = vec3(t.x, 0.0, t.y);
          g.rough = mix(s.z, s2.z, k); g.ao = s.w;
          return g;
        }
        // cliffs, projected from the sides so the strata stay level
        Ground cliffLayer(float layer, float scale, vec3 p, vec3 gx, vec3 gy, vec3 n) {
          vec2 w = pow(abs(n.xz) + 1e-3, vec2(5.0)); w /= w.x + w.y;
          vec4 ax, sx, az, sz;
          tap(layer, p.zy * scale, gx.zy * scale, gy.zy * scale, ax, sx);
          tap(layer, p.xy * scale + 0.37, gx.xy * scale, gy.xy * scale, az, sz);
          Ground g;
          vec4 a = ax * w.x + az * w.y;
          g.color = a.rgb; g.height = a.a;
          g.normal = vec3(0.0, sx.y, sx.x) * w.x + vec3(sz.x, sz.y, 0.0) * w.y;
          g.rough = sx.z * w.x + sz.z * w.y; g.ao = sx.w * w.x + sz.w * w.y;
          return g;
        }
        Ground gnd; vec4 gW; vec2 gX; vec3 gN; float gGlow = 0.0;`)

      .replace('#include <map_fragment>', /* glsl */`
        {
          vec3 p = vWorld, gx = dFdx(vWorld), gy = dFdy(vWorld);
          vec3 n = normalize(vUpNormal);
          float dist = length(vWorld - cameraPosition), far = smoothstep(18.0, 130.0, dist);
          float broad = vn(p.xz * 0.045), mid = vn(p.xz * 0.31) * 0.6 + vn(p.xz * 1.1) * 0.4;

          // on far peaks snow streaks the gullies and sits on tilted ledges
          float streak = vn(vec2(p.x + p.z, p.y * 2.6 - p.x * 0.5) * 0.055) * 0.55 + vn(vec2(p.x - p.z, p.y * 3.4) * 0.14) * 0.45;
          float high = smoothstep(560.0, 800.0, max(abs(p.x), abs(p.z)));
          float rock = smoothstep(0.79, 0.66, n.y + (broad - 0.5) * 0.10 + (mid - 0.5) * 0.17 * (1.0 - 0.6 * far)
            + high * (0.06 + (streak - 0.5) * 0.52));
          float snow = smoothstep(0.30, 0.70, vTrail.z + (mid - 0.5) * 0.55 + (broad - 0.5) * 0.25);
          float trail = smoothstep(0.25, 0.75, vGround.x + (mid - 0.5) * 0.35) * (1.0 - rock);
          float ice = smoothstep(0.30, 0.70, vGround.y + (mid - 0.5) * 0.45) * (1.0 - rock);
          float open = (1.0 - trail) * (1.0 - ice) * (1.0 - rock), worn = smoothstep(0.62, 0.80, broad * 0.6 + mid * 0.4);
          gW = vec4(open * snow, trail * snow * (1.0 - ice * 0.7), ice * (1.0 - trail * 0.3), rock);
          gX = vec2(trail * (1.0 - snow) + open * (1.0 - snow) * worn, open * (1.0 - snow) * (1.0 - worn) + rock * (1.0 - snow) * 0.55 * smoothstep(0.52, 0.74, mid));

          Ground L[6];
          for (int i = 0; i < 6; i++) { L[i].color = vec3(0.0); L[i].height = 0.0; L[i].normal = vec3(0.0); L[i].rough = 1.0; L[i].ao = 1.0; }
          if (gW.x > 0.004) L[0] = flatLayer(0.0, 0.16, p.xz, gx.xz, gy.xz, n, far, 1.0);
          if (gW.y > 0.004) L[1] = flatLayer(1.0, 0.27, p.xz, gx.xz, gy.xz, n, far, 1.0);
          if (gW.z > 0.004) L[2] = flatLayer(2.0, 0.13, p.xz, gx.xz, gy.xz, n, far, 1.0);
          if (gW.w > 0.004) {
            L[3] = cliffLayer(3.0, 0.19, p, gx, gy, n);
            Ground wide = cliffLayer(3.0, 0.031, p, gx, gy, n);
            L[3].color = mix(L[3].color, wide.color, 0.40 + 0.35 * far);
            L[3].color *= 0.62 + 0.76 * mix(broad, streak, 0.6);
            L[3].normal = L[3].normal * (1.0 - 0.7 * far) + wide.normal * 0.9;
            L[3].rough = mix(L[3].rough, 0.78, 0.75 * far);
          }
          if (gX.x > 0.004) L[4] = flatLayer(4.0, 0.25, p.xz, gx.xz, gy.xz, n, far, 1.0);
          if (gX.y > 0.004) L[5] = flatLayer(5.0, 0.21, p.xz, gx.xz, gy.xz, n, far, 1.0);

          // blend by surface height, so snow settles in rock cracks and dirt shows between tufts
          vec4 e = gW + vec4(L[0].height, L[1].height, L[2].height, L[3].height) * 0.55 * step(0.004, gW);
          vec2 f = gX + vec2(L[4].height, L[5].height) * 0.55 * step(0.004, gX);
          float top = max(max(max(e.x, e.y), max(e.z, e.w)), max(f.x, f.y)) - 0.22;
          e = max(e - top, 0.0) * step(0.004, gW); f = max(f - top, 0.0) * step(0.004, gX);
          float all = max(dot(e, vec4(1.0)) + f.x + f.y, 1e-4); gW = e / all; gX = f / all;

          gnd.color = L[0].color * gW.x + L[1].color * gW.y + L[2].color * gW.z + L[3].color * gW.w + L[4].color * gX.x + L[5].color * gX.y;
          gnd.normal = L[0].normal * gW.x + L[1].normal * gW.y + L[2].normal * gW.z + L[3].normal * gW.w + L[4].normal * gX.x + L[5].normal * gX.y;
          gnd.rough = dot(gW, vec4(L[0].rough, L[1].rough, L[2].rough, L[3].rough)) + dot(gX, vec2(L[4].rough, L[5].rough));
          gnd.ao = dot(gW, vec4(L[0].ao, L[1].ao, L[2].ao, L[3].ao)) + dot(gX, vec2(L[4].ao, L[5].ao));

          // the worn racing line: a pair of narrow grooves with a pressed tread pattern
          vec2 dLat = vec2(dFdx(vTrail.x), dFdy(vTrail.x));
          float det = gx.x * gy.z - gx.z * gy.x;
          vec2 side = vec2(dLat.x * gy.z - dLat.y * gx.z, dLat.y * gx.x - dLat.x * gy.x) / (abs(det) < 1e-9 ? 1e-9 : det);
          side = length(side) > 1e-3 ? normalize(side) : vec2(0.0);
          float wander = (vn(vec2(vTrail.y * 0.06, 3.0)) - 0.5) * 2.2;
          float lane = abs(vTrail.x + wander) - 0.46;
          float rut = exp(-lane * lane * 38.0) * trail * smoothstep(0.2, 0.7, vn(vec2(vTrail.y * 0.11, 9.0)) + 0.35);
          float slope = -lane * 7.0 * rut * sign(vTrail.x + wander);
          float bars = vTrail.y * 9.0 + abs(lane) * 11.0;
          float fade = clamp(1.0 - fwidth(bars) * 0.9, 0.0, 1.0);
          float bar = smoothstep(0.15, 0.55, abs(fract(bars) - 0.5) * 2.0);
          gnd.normal.xz += side * slope * 0.55;
          gnd.color *= mix(vec3(1.0), mix(vec3(0.72, 0.70, 0.68), vec3(0.80, 0.85, 0.91), snow) * (1.0 - 0.14 * (1.0 - bar) * fade), rut * (1.0 - gW.z));
          gnd.rough = mix(gnd.rough, 0.48, rut * 0.45);
          gnd.ao *= 1.0 - 0.22 * rut * (1.0 - bar * 0.5 * fade);

          // slow drift in tone across the whole valley
          gnd.color *= mix(vec3(0.93, 0.965, 1.0), vec3(1.0), broad);
          gN = normalize(n + gnd.normal);
          diffuseColor.rgb = gnd.color;
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gnd.rough, 0.05, 1.0);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
        /getDirectionalLightInfo\( directionalLight, directLight \);/,
        '$&\n directLight.color *= vGround.z;'))
      .replace('#include <aomap_fragment>', /* glsl */`
        float occlusion = vGround.w * gnd.ao;
        gGlow += smoothstep(0.9, 3.0, reflectedLight.directSpecular.g) * (0.25 + 0.55 * gW.z);      // sun flashing off ice and wet rock
        reflectedLight.indirectDiffuse *= occlusion;
        reflectedLight.indirectSpecular *= mix(occlusion, 1.0, 0.25);
        {
          // ice crystals that catch the sun as the camera moves
          float d = length(vWorld - cameraPosition);
          float near = 1.0 - smoothstep(6.0, 26.0, d);
          float snow = gW.x + gW.y * 0.4;
          if (near * snow * vGround.z > 0.01) {
            uvec2 q = uvec2(ivec2(floor(vWorld.xz * 90.0)) + 1000000);
            uint k = q.x * 1597334677u ^ q.y * 3812015801u;
            k = (k ^ (k >> 15u)) * 2246822519u; k ^= k >> 13u;
            vec3 r = vec3(k & 1023u, (k >> 10u) & 1023u, (k >> 20u) & 1023u) / 1023.0;
            vec3 halfway = normalize(normalize(cameraPosition - vWorld) + SUN_WORLD);
            float glint = pow(max(dot(normalize(r * 2.0 - 1.0 + gN * 0.8), halfway), 0.0), 220.0);
            float spark = glint * near * snow * min(reflectedLight.directDiffuse.g, 1.0);
            reflectedLight.directSpecular += vec3(1.0, 0.97, 0.92) * spark * 4.5; gGlow += spark * 1.6;
          }
        }`)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a = 1.0 - clamp(gGlow, 0.0, 0.9);')
      .replace('void main() {', `const vec3 SUN_WORLD = vec3(${SUN_DIR.toArray().map((v) => v.toFixed(6)).join(',')});\nvoid main() {`);
  };
  material.customProgramCacheKey = () => 'peakshift-terrain';
  return material;
}

/* ---------- meshes ---------- */
/** Index list for one chunk at a given step. Skirts hang from the rim and hide gaps between detail levels. */
function chunkIndex(cells, step) {
  const row = cells + 1, out = [];
  for (let j = 0; j < cells; j += step) for (let i = 0; i < cells; i += step) {
    const a = j * row + i, b = a + step, c = a + step * row, d = c + step;
    out.push(a, c, b, b, c, d);
  }
  const base = row * row;
  const rims = [(k) => k, (k) => cells * row + k, (k) => k * row, (k) => k * row + cells];
  rims.forEach((top, s) => {
    for (let k = 0; k < cells; k += step) {
      const a = top(k), b = top(k + step), c = base + s * row + k, d = c + step;
      if (s === 0 || s === 3) out.push(a, b, c, b, d, c); else out.push(a, c, b, b, c, d);
    }
  });
  return new THREE.BufferAttribute(new Uint16Array(out), 1);
}

function outerTiles(material) {
  const half = WORLD.outerSize / 2, cell = WORLD.outerCell, n = WORLD.outerSize / cell, row = n + 1;
  const inner = WORLD.size / 2;
  const position = new Float32Array(row * row * 3), normal = new Float32Array(row * row * 3);
  const ground = new Uint8Array(row * row * 4), trail = new Float32Array(row * row * 3).fill(99);
  const heights = new Float32Array(row * row);
  for (let j = 0, v = 0; j < row; j++) for (let i = 0; i < row; i++, v++) {
    const x = -half + i * cell, z = -half + j * cell;
    const inside = Math.max(Math.abs(x), Math.abs(z)) < inner;
    heights[v] = landHeight(x, z);
    position.set([x, inside ? heights[v] - 30 : heights[v], z], v * 3);
    ground.set([0, 0, 255, 255], v * 4); trail[v * 3 + 2] = snowAt(x, z, heights[v]);
  }
  const at = (i, j) => heights[clamp(j, 0, n) * row + clamp(i, 0, n)];
  for (let j = 0, v = 0; j < row; j++) for (let i = 0; i < row; i++, v++) {
    const dx = at(i - 1, j) - at(i + 1, j), dz = at(i, j - 1) - at(i, j + 1), k = 1 / Math.hypot(dx, 2 * cell, dz);
    normal.set([dx * k, 2 * cell * k, dz * k], v * 3);
  }
  const clear = inner - cell * 1.5;   // one sunken ring tucks under the playable edge
  /* split into square tiles, so only the ridges in view are drawn */
  const TILE = 24, tiles = [], attributes = { position: [position, 3, false], normal: [normal, 3, false], aGround: [ground, 4, true], aTrail: [trail, 3, false] };
  for (let tj = 0; tj < n; tj += TILE) for (let ti = 0; ti < n; ti += TILE) {
    const index = [], map = new Map(), pick = (v) => { let k = map.get(v); if (k === undefined) { k = map.size; map.set(v, k); } return k; };
    for (let j = tj; j < Math.min(n, tj + TILE); j++) for (let i = ti; i < Math.min(n, ti + TILE); i++) {
      const cx = Math.abs(-half + (i + 0.5) * cell), cz = Math.abs(-half + (j + 0.5) * cell); if (Math.max(cx, cz) < clear) continue;
      const a = j * row + i; index.push(...[a, a + row, a + 1, a + 1, a + row, a + row + 1].map(pick));
    }
    if (!index.length) continue;
    const g = new THREE.BufferGeometry(), order = [...map.keys()];
    for (const [name, [source, size, unit]] of Object.entries(attributes)) { const out = new source.constructor(order.length * size); order.forEach((v, k) => { for (let c = 0; c < size; c++) out[k * size + c] = source[v * size + c]; }); g.setAttribute(name, new THREE.BufferAttribute(out, size, unit)); }
    g.setIndex(index); g.computeBoundingSphere(); const mesh = new THREE.Mesh(g, material); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; tiles.push(mesh);
  }
  return tiles;
}

/** Generates the world. report(0..1, text) drives the loading bar. */
export async function createTerrain(report) {
  const { size, cells, chunkCells } = WORLD;
  const row = cells + 1, cell = size / cells, half = size / 2;
  const heights = new Float32Array(row * row);

  for (let j = 0; j < row; j++) {
    for (let i = 0; i < row; i++) heights[j * row + i] = landHeight(-half + i * cell, -half + j * cell);
    if (j % 40 === 0) { report(0.35 * j / row, 'Raising the mountains', 'terrain'); await pause(); }
  }

  /* one binomial pass takes the saw-teeth off crests narrower than a grid cell */
  for (const step of [1, row]) {
    const src = heights.slice();
    for (let j = 1; j < cells; j++) for (let i = 0; i < row; i++) {
      const v = step === 1 ? i * row + j : j * row + i;
      heights[v] = (src[v - step] + 2 * src[v] + src[v + step]) / 4;
    }
  }

  /* signed distance across and distance along the nearest trail, then the beds */
  const trails = buildTrails(landHeight);
  const across = new Float32Array(row * row).fill(99), along = new Float32Array(row * row), snow = new Float32Array(row * row);
  gradeTrails(heights, trails, row, cells, cell, half, across, along);
  report(0.40, 'Cutting the trails', 'terrain'); await pause();

  /* normals, surface mix, sun shadow cast by the mountains, and sky occlusion */
  const normals = new Float32Array(row * row * 3), ground = new Uint8Array(row * row * 4);
  const H = (i, j) => heights[clamp(j, 0, cells) * row + clamp(i, 0, cells)];
  const flat = Math.hypot(SUN_DIR.x, SUN_DIR.z), sx = SUN_DIR.x / flat / cell, sz = SUN_DIR.z / flat / cell, rise = SUN_DIR.y / flat;
  for (let j = 0, v = 0; j < row; j++) {
    for (let i = 0; i < row; i++, v++) {
      const h = heights[v];
      const dx = H(i - 1, j) - H(i + 1, j), dz = H(i, j - 1) - H(i, j + 1), k = 1 / Math.hypot(dx, 2 * cell, dz);
      normals[v * 3] = dx * k; normals[v * 3 + 1] = 2 * cell * k; normals[v * 3 + 2] = dz * k;

      let sun = 1;
      for (let t = 3; t < 520 && sun > 0; t *= 1.17) {
        const ii = Math.round(i + sx * t), jj = Math.round(j + sz * t);
        if (ii < 0 || jj < 0 || ii > cells || jj > cells) break;
        sun = Math.min(sun, clamp((h + 0.25 + rise * t - heights[jj * row + ii]) / (t * 0.035) + 0.5));
      }
      let sky = 0;
      for (const r of [3, 9]) {
        const mean = (H(i - r, j) + H(i + r, j) + H(i, j - r) + H(i, j + r)) / 4;
        sky += clamp((mean - h) / (r * cell) * 1.5);
      }
      const x = -half + i * cell, z = -half + j * cell;
      const onTrail = 1 - smooth(HALF_WIDTH - 0.9, HALF_WIDTH + 0.9, Math.abs(across[v]));
      snow[v] = snowAt(x, z, h);
      ground[v * 4] = onTrail * 255;
      ground[v * 4 + 1] = iceAt(x, z, snow[v]) * smooth(0.80, 0.90, normals[v * 3 + 1]) * (1 - onTrail * 0.35) * 255;
      ground[v * 4 + 2] = sun * 255;
      ground[v * 4 + 3] = (1 - clamp(sky * 0.5, 0, 0.55)) * 255;
    }
    if (j % 40 === 0) { report(0.40 + 0.22 * j / row, 'Casting the light', 'terrain'); await pause(); }
  }

  /* queries, exact to the drawn triangles at full detail */
  const locate = (x, z) => {
    const gx = clamp((x + half) / cell, 0, cells - 1e-4), gz = clamp((z + half) / cell, 0, cells - 1e-4);
    const i = Math.floor(gx), j = Math.floor(gz);
    return [j * row + i, gx - i, gz - j];
  };
  const heightAt = (x, z) => {
    const [v, u, w] = locate(x, z);
    const a = heights[v], b = heights[v + 1], c = heights[v + row], d = heights[v + row + 1];
    return u + w < 1 ? a + (b - a) * u + (c - a) * w : d + (c - d) * (1 - u) + (b - d) * (1 - w);
  };
  const normalAt = (x, z, out = new THREE.Vector3()) => {
    const [v, u, w] = locate(x, z);
    const q = (k) => mix(mix(normals[v * 3 + k], normals[(v + 1) * 3 + k], u), mix(normals[(v + row) * 3 + k], normals[(v + row + 1) * 3 + k], u), w);
    return out.set(q(0), q(1), q(2)).normalize();
  };
  /** Surface mix at a point, 0..1 each, matching what the shader shows. */
  const surfaceAt = (x, z, out = {}) => {
    const [v, u, w] = locate(x, z);
    const q = (k) => mix(mix(ground[v * 4 + k], ground[(v + 1) * 4 + k], u), mix(ground[(v + row) * 4 + k], ground[(v + row + 1) * 4 + k], u), w) / 255;
    const ny = mix(mix(normals[v * 3 + 1], normals[v * 3 + 4], u), mix(normals[(v + row) * 3 + 1], normals[(v + row) * 3 + 4], u), w);
    const s0 = mix(mix(snow[v], snow[v + 1], u), mix(snow[v + row], snow[v + row + 1], u), w), cover = smooth(0.3, 0.7, s0), left = 1 - (1 - smooth(0.66, 0.79, ny));
    out.slate = 1 - left;
    out.ice = smooth(0.3, 0.7, q(1)) * left;
    const trail = smooth(0.25, 0.75, q(0)) * left * (1 - out.ice * 0.7), open = Math.max(0, left - out.ice - trail);
    out.packed = trail * cover; out.dirt = trail * (1 - cover); out.powder = open * cover; out.moss = open * (1 - cover);
    out.sun = q(2);
    return out;
  };

  const roadDistanceAt = (x, z) => Math.abs(across[Math.round(clamp((z + half) / cell, 0, cells)) * row + Math.round(clamp((x + half) / cell, 0, cells))]);

  /* trees and boulders are planned here so their shade is baked into the ground with the mountains' */
  const scatter = planScatter({ heightAt, normalAt, surfaceAt, roadDistanceAt, trails, snowAt, halfSize: half });
  for (const o of [...scatter.pines, ...scatter.rocks]) {
    const length = o.height / rise, r0 = o.shade;
    for (let t = 0; t < length; t += cell * 0.9) {
      const k = t / length, rad = Math.max(1.0, r0 * (1 - k * 0.75)), cx = (o.x - SUN_DIR.x / flat * t + half) / cell, cz = (o.z - SUN_DIR.z / flat * t + half) / cell, w = rad / cell;
      for (let j = Math.ceil(cz - w); j <= cz + w; j++) for (let i = Math.ceil(cx - w); i <= cx + w; i++) {
        if (i < 0 || j < 0 || i > cells || j > cells) continue;
        const e = 1 - smooth(0.35, 1, Math.hypot(i - cx, j - cz) / w), v = (j * row + i) * 4 + 2;
        ground[v] = Math.min(ground[v], 255 * (1 - 0.72 * e * (1 - k * 0.5)));
      }
    }
  }

  const arrays = await createTerrainArrays(LAYERS, QUALITY.terrainTexture, QUALITY.anisotropy, async (done, total) => {
    report(0.62 + 0.26 * done / total, 'Mixing snow, ice, rock and earth', 'textures'); await pause();
  });
  const material = createTerrainMaterial(arrays);

  /* chunks share four index buffers, so changing detail costs nothing */
  const group = new THREE.Group(); group.name = 'terrain';
  const indices = LOD_STEPS.map((s) => chunkIndex(chunkCells, s));
  const cr = chunkCells + 1, main = cr * cr, total = main + cr * 4, per = cells / chunkCells;
  const chunks = [];
  for (let cj = 0; cj < per; cj++) for (let ci = 0; ci < per; ci++) {
    const P = new Float32Array(total * 3), Nn = new Float32Array(total * 3), G = new Uint8Array(total * 4), T = new Float32Array(total * 3);
    const put = (w, i, j, drop) => {
      const v = (cj * chunkCells + j) * row + ci * chunkCells + i;
      P[w * 3] = -half + (ci * chunkCells + i) * cell; P[w * 3 + 1] = heights[v] - drop; P[w * 3 + 2] = -half + (cj * chunkCells + j) * cell;
      for (let k = 0; k < 3; k++) Nn[w * 3 + k] = normals[v * 3 + k];
      for (let k = 0; k < 4; k++) G[w * 4 + k] = ground[v * 4 + k];
      T[w * 3] = across[v]; T[w * 3 + 1] = along[v]; T[w * 3 + 2] = snow[v];
    };
    for (let j = 0, w = 0; j < cr; j++) for (let i = 0; i < cr; i++, w++) put(w, i, j, 0);
    for (let k = 0; k < cr; k++) {
      put(main + k, k, 0, SKIRT); put(main + cr + k, k, chunkCells, SKIRT);
      put(main + cr * 2 + k, 0, k, SKIRT); put(main + cr * 3 + k, chunkCells, k, SKIRT);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
    g.setAttribute('aGround', new THREE.BufferAttribute(G, 4, true));
    g.setAttribute('aTrail', new THREE.BufferAttribute(T, 3));
    g.setIndex(indices[3]);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    chunks.push({ mesh, x: -half + (ci + 0.5) * chunkCells * cell, z: -half + (cj + 0.5) * chunkCells * cell, lod: 3, loaded: false, seen: 0 });
    group.add(mesh);
  }
  report(0.90, 'Setting the horizon', 'terrain'); await pause();
  const ridges = outerTiles(material); group.add(...ridges);

  return {
    dispose() { arrays.albedo.dispose(); arrays.surface.dispose(); },
    group, material, trails, scatter, heights, row, cell, heightAt, normalAt, surfaceAt, roadDistanceAt, halfSize: half,
    /** Draws only the sectors inside the view. A chunk left behind for a while also hands its GPU buffers back;
        they are uploaded again from memory if it ever returns to view. */
    update(camera, view) {
      const now = performance.now(); let shown = 0, released = 0;
      for (const c of chunks) {
        const g = c.mesh.geometry, d = Math.max(0, Math.hypot(c.x - camera.position.x, c.z - camera.position.z) - 40), seen = view.sees(g.boundingSphere);
        c.mesh.visible = seen;
        if (!seen) {
          if (c.loaded && d > 260 && now - c.seen > 6000) { g.index = null; g.dispose(); g.index = indices[c.lod]; c.loaded = false; }      // the index is shared, so it stays
          if (!c.loaded) released++; continue;
        }
        shown++; c.seen = now; c.loaded = true;
        const lod = d < LOD_RANGE[0] ? 0 : d < LOD_RANGE[1] ? 1 : d < LOD_RANGE[2] ? 2 : 3;
        if (lod !== c.lod) { c.lod = lod; g.setIndex(indices[lod]); }
      }
      for (const m of ridges) { m.visible = view.sees(m.geometry.boundingSphere); if (m.visible) shown++; }
      this.stats = { shown, total: chunks.length + ridges.length, released };
    },
    stats: null,
  };
}
