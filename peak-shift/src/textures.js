import * as THREE from 'three';
import { Noise, clamp, mix, smooth } from './noise.js';

/* A painter receives (u, v, out) with u and v in 0..1 and fills:
   r g b   sRGB albedo 0..1        h      height 0..1 (the normal map comes from this)
   rough   roughness               metal  metalness        ao   ambient occlusion
   Every painter tiles, because its noise has a whole-number period. */

function paintMaps(size, bump, painter) {
  const n = size * size;
  const albedo = new Uint8ClampedArray(n * 4), height = new Float32Array(n);
  const rough = new Uint8ClampedArray(n), metal = new Uint8ClampedArray(n), ao = new Uint8ClampedArray(n);
  const o = { r: 0, g: 0, b: 0, h: 0, rough: 1, metal: 0, ao: 1 };
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    o.metal = 0; o.ao = 1;
    painter(x / size, y / size, o);
    albedo[i * 4] = o.r * 255; albedo[i * 4 + 1] = o.g * 255; albedo[i * 4 + 2] = o.b * 255; albedo[i * 4 + 3] = 255;
    height[i] = o.h; rough[i] = o.rough * 255; metal[i] = o.metal * 255; ao[i] = o.ao * 255;
  }
  // slope of the height field, wrapped at the edges; rows run towards +v
  const normal = new Uint8ClampedArray(n * 4);
  for (let y = 0, i = 0; y < size; y++) {
    const up = ((y + 1) % size) * size, dn = ((y + size - 1) % size) * size;
    for (let x = 0; x < size; x++, i++) {
      const dx = (height[y * size + (x + 1) % size] - height[y * size + (x + size - 1) % size]) * bump * size / 512;
      const dy = (height[up + x] - height[dn + x]) * bump * size / 512;
      const k = 127.5 / Math.hypot(dx, dy, 1);
      normal[i * 4] = 127.5 - dx * k; normal[i * 4 + 1] = 127.5 - dy * k; normal[i * 4 + 2] = 127.5 + k; normal[i * 4 + 3] = 255;
    }
  }
  return { size, albedo, normal, height, rough, metal, ao };
}

function canvasTexture(size, rgba, colorSpace, { repeat, anisotropy }) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.getContext('2d').putImageData(new ImageData(rgba, size, size), 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = colorSpace;
  t.flipY = false;                       // row 0 is v = 0, matching the normal map above
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = anisotropy;
  return t;
}

const grey = (src) => {
  const out = new Uint8ClampedArray(src.length * 4);
  for (let i = 0; i < src.length; i++) { out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = src[i]; out[i * 4 + 3] = 255; }
  return out;
};

/** Five CanvasTextures, ready to spread into a MeshStandardMaterial or MeshPhysicalMaterial. */
export function createPBRSet(name, { size = 256, repeat = 1, anisotropy = 4 } = {}) {
  const { bump, paint } = PAINTERS[name];
  const m = paintMaps(size, bump, paint);
  const opt = { repeat, anisotropy };
  return {
    map: canvasTexture(size, m.albedo, THREE.SRGBColorSpace, opt),
    normalMap: canvasTexture(size, m.normal, THREE.NoColorSpace, opt),
    roughnessMap: canvasTexture(size, grey(m.rough), THREE.NoColorSpace, opt),
    metalnessMap: canvasTexture(size, grey(m.metal), THREE.NoColorSpace, opt),
    aoMap: canvasTexture(size, grey(m.ao), THREE.NoColorSpace, opt),
  };
}

/** Packs ground layers into two texture arrays, so the terrain blends six full PBR surfaces with two samplers.
    albedo array: sRGB colour + height in alpha.  surface array: normal.xy, roughness, ao. */
export async function createTerrainArrays(names, size, anisotropy, onLayer) {
  const n = size * size * 4;
  const albedo = new Uint8Array(n * names.length), surface = new Uint8Array(n * names.length);
  for (let l = 0; l < names.length; l++) {
    const { bump, paint } = PAINTERS[names[l]];
    const m = paintMaps(size, bump, paint);
    for (let i = 0, j = n * l; i < size * size; i++, j += 4) {
      albedo[j] = m.albedo[i * 4]; albedo[j + 1] = m.albedo[i * 4 + 1]; albedo[j + 2] = m.albedo[i * 4 + 2];
      albedo[j + 3] = clamp(m.height[i]) * 255;
      surface[j] = m.normal[i * 4]; surface[j + 1] = m.normal[i * 4 + 1]; surface[j + 2] = m.rough[i]; surface[j + 3] = m.ao[i];
    }
    await onLayer(l + 1, names.length);
  }
  const make = (data, colorSpace) => {
    const t = new THREE.DataArrayTexture(data, size, size, names.length);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.colorSpace = colorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true; t.anisotropy = anisotropy; t.needsUpdate = true;
    return t;
  };
  return { albedo: make(albedo, THREE.SRGBColorSpace), surface: make(surface, THREE.NoColorSpace) };
}

const N = new Noise(91), M = new Noise(523);
const cellA = [0, 0, 0], cellB = [0, 0, 0];
const rgb = (o, r, g, b) => { o.r = r; o.g = g; o.b = b; };

const PAINTERS = {
  /* ---------- ground ---------- */
  powder: { bump: 9, paint(u, v, o) {
    const drift = N.fbm(u * 3, v * 3, 4, 3) * 0.5 + 0.5;
    const warp = M.fbm(u * 4, v * 4, 3, 4);
    // wind-carved ripples: short across the wind, long along it
    const ripple = 0.5 + 0.5 * Math.sin((v * 11 + warp * 1.15 + N.get(u * 2, v * 2, 2) * 0.5) * Math.PI * 2);
    const grain = N.fbm(u * 64, v * 64, 2, 64) * 0.5 + 0.5;
    const h = drift * 0.50 + Math.pow(ripple, 1.6) * 0.17 * smooth(0.3, 0.7, drift) + grain * 0.085;
    const s = 0.935 + (drift - 0.5) * 0.05 + (grain - 0.5) * 0.03;
    rgb(o, s * 0.972, s * 0.988, s * 1.01);
    o.h = h; o.rough = 0.80 + grain * 0.15; o.ao = clamp(0.80 + h * 0.34);
  } },
  packed: { bump: 9, paint(u, v, o) {
    const lump = N.fbm(u * 5, v * 5, 5, 5) * 0.5 + 0.5;
    const scrape = M.fbm(u * 3, v * 27, 3, 3) * 0.5 + 0.5;          // plough and sled marks
    const crumb = smooth(0.56, 0.74, M.fbm(u * 26, v * 26, 3, 26) * 0.5 + 0.5);
    const grit = smooth(0.64, 0.82, N.fbm(u * 40, v * 40, 2, 40) * 0.5 + 0.5);
    const h = lump * 0.55 + scrape * 0.10 + crumb * 0.10;
    const s = mix(0.68, 0.87, clamp(h * 1.4)) + crumb * 0.03;
    rgb(o, s * 0.955 - grit * 0.06, s * 0.98 - grit * 0.055, s * 1.015 - grit * 0.04);
    o.h = h; o.rough = clamp(0.44 + crumb * 0.22 + lump * 0.24 - scrape * 0.1); o.ao = clamp(0.72 + lump * 0.3);
  } },
  ice: { bump: 5, paint(u, v, o) {
    const wx = N.fbm(u * 5, v * 5, 3, 5) * 0.09, wy = M.fbm(u * 5, v * 5, 3, 5) * 0.09;
    N.cell((u + wx) * 4, (v + wy) * 4, 4, cellA);
    M.cell((u + wy) * 11, (v + wx) * 11, 11, cellB);
    const crack = Math.max(1 - smooth(0.0, 0.035, cellA[1]), (1 - smooth(0.0, 0.03, cellB[1])) * 0.45);
    const depth = N.fbm(u * 4, v * 4, 4, 4) * 0.5 + 0.5;
    const frost = smooth(0.54, 0.78, M.fbm(u * 7, v * 7, 5, 7) * 0.5 + 0.5);
    const bubble = smooth(0.72, 0.85, N.fbm(u * 50, v * 50, 2, 50) * 0.5 + 0.5) * 0.3;
    const w = clamp(crack * 0.75 + frost * 0.60 + bubble);
    rgb(o, mix(mix(0.16, 0.40, depth), 0.88, w), mix(mix(0.44, 0.66, depth), 0.94, w), mix(mix(0.60, 0.78, depth), 0.98, w));
    o.h = 0.35 + depth * 0.18 + frost * 0.16 - crack * 0.14;
    o.rough = clamp(0.07 + depth * 0.05 + frost * 0.42 + crack * 0.25); o.ao = 1 - crack * 0.25;
  } },
  slate: { bump: 17, paint(u, v, o) {
    // bedding planes bent by slow folding; each bed is snapped into slabs at its own spacing
    const fold = N.fbm(u * 2, v * 2, 4, 2) * 0.13 + M.fbm(u * 12, v * 12, 3, 12) * 0.012;
    const bed = (v + fold) * 18, layer = Math.floor(bed), f = bed - layer, id = ((layer % 18) + 18) % 18;
    const tone = M.hash(id, 3) / 255, cuts = 2 + (M.hash(id, 9) % 4);
    const along = (u + M.fbm(u * 9, v * 9, 2, 9) * 0.02) * cuts + N.hash(id, 5) / 255;
    const slabId = Math.floor(along), g = along - slabId;
    const jut = N.hash(((slabId % cuts) + cuts) % cuts, id + 40) / 255;
    const joint = smooth(0, 0.035, Math.min(g, 1 - g) / cuts * 3);
    const edge = smooth(0, 0.14, f) * (1 - smooth(0.72, 1, f) * 0.55);
    const leaf = M.get(u * 4, (v + fold) * 88, 4) * 0.5 + 0.5;      // thin cleavage leaves
    const grain = N.fbm(u * 24, v * 48, 3, 24) * 0.5 + 0.5;
    const h = (tone * 0.5 + jut * 0.5) * 0.44 + edge * 0.22 + joint * 0.10 + leaf * 0.10 + grain * 0.14;
    const wet = smooth(0.42, 0.68, M.fbm(u * 5, v * 5, 4, 5) * 0.5 + 0.5);
    const s = mix(0.16, 0.36, h * 0.65 + jut * 0.2 + grain * 0.15) * mix(1, 0.70, wet);
    rgb(o, s * 0.95, s * 1.0, s * 1.09);
    o.h = h; o.rough = clamp(mix(0.70, 0.27, wet) + (grain - 0.5) * 0.16); o.ao = clamp(0.44 + edge * 0.34 + joint * 0.26);
  } },

  /* ---------- metal, paint, rubber ---------- */
  paint: { bump: 0.55, paint(u, v, o) {
    const flake = N.hash(Math.floor(u * 256), Math.floor(v * 256)) / 255;
    const peel = M.fbm(u * 20, v * 20, 2, 20) * 0.5 + 0.5;
    const s = 0.93 + flake * 0.07;
    rgb(o, s, s, s);
    o.h = flake * 0.35 + peel * 0.5; o.rough = 0.30 + flake * 0.12; o.metal = 0.42 + flake * 0.30; o.ao = 1;
  } },
  plastic: { bump: 5, paint(u, v, o) {
    M.cell(u * 48, v * 48, 48, cellA);
    const g = smooth(0, 0.4, cellA[1]), s = N.fbm(u * 6, v * 6, 3, 6) * 0.5 + 0.5;
    const c = 0.155 + s * 0.035 + g * 0.015;
    rgb(o, c, c * 1.01, c * 1.04);
    o.h = g * 0.4; o.rough = 0.66 + s * 0.16; o.metal = 0; o.ao = 0.84 + g * 0.16;
  } },
  steel: { bump: 2.2, paint(u, v, o) {
    const coat = N.fbm(u * 32, v * 32, 3, 32) * 0.5 + 0.5;
    const chip = smooth(0.70, 0.75, M.fbm(u * 9, v * 9, 5, 9) * 0.5 + 0.5);
    const scratch = smooth(0.74, 0.86, N.fbm(u * 3, v * 90, 2, 3) * 0.5 + 0.5) * 0.45;
    const w = clamp(chip + scratch), c = mix(0.17 + coat * 0.03, 0.62, w);
    rgb(o, c, c * 1.01, c * 1.03);
    o.h = coat * 0.5 - chip * 0.35; o.rough = mix(0.40 + coat * 0.14, 0.30, w); o.metal = mix(0.72, 1, w); o.ao = 1 - chip * 0.12;
  } },
  alloy: { bump: 1.1, paint(u, v, o) {
    const brush = N.fbm(u * 4, v * 128, 2, 4) * 0.5 + 0.5, smudge = M.fbm(u * 5, v * 5, 4, 5) * 0.5 + 0.5;
    const c = 0.70 + brush * 0.09 - smudge * 0.06;
    rgb(o, c, c * 1.005, c * 1.015);
    o.h = brush * 0.4; o.rough = 0.17 + brush * 0.11 + smudge * 0.10; o.metal = 1; o.ao = 1;
  } },
  rubber: { bump: 4, paint(u, v, o) {
    const g = N.fbm(u * 40, v * 40, 3, 40) * 0.5 + 0.5, dust = smooth(0.48, 0.78, M.fbm(u * 5, v * 5, 4, 5) * 0.5 + 0.5);
    const c = 0.125 + g * 0.03 + dust * 0.10;
    rgb(o, c, c * 1.01, c * 1.03);
    o.h = g * 0.5; o.rough = 0.78 + g * 0.16; o.metal = 0; o.ao = 0.82 + g * 0.18;
  } },
  cable: { bump: 11, paint(u, v, o) {
    const turn = v * 18, f = turn - Math.floor(turn), round = Math.sin(f * Math.PI);
    const lay = 0.5 + 0.5 * Math.sin((u * 60 + f * 2) * Math.PI * 2);
    const c = 0.34 + round * 0.24 + lay * 0.10;
    rgb(o, c, c, c * 1.03);
    o.h = round * 0.7 + lay * 0.12; o.rough = 0.40 + (1 - round) * 0.3; o.metal = 0.95; o.ao = 0.35 + round * 0.65;
  } },

  /* ---------- pass furniture and tracks ---------- */
  wood: { bump: 6, paint(u, v, o) {
    const ring = N.fbm(u * 3, v * 42, 4, 3) * 0.5 + 0.5, streak = M.fbm(u * 2, v * 96, 2, 2) * 0.5 + 0.5;
    const split = smooth(0.70, 0.80, N.fbm(u * 2, v * 30, 2, 2) * 0.5 + 0.5);
    const frost = smooth(0.58, 0.80, M.fbm(u * 8, v * 8, 4, 8) * 0.5 + 0.5) * 0.5;
    const s = 0.20 + ring * 0.20 + streak * 0.08 - split * 0.12;
    rgb(o, mix(s * 1.18, 0.84, frost), mix(s * 0.92, 0.89, frost), mix(s * 0.70, 0.95, frost));
    o.h = ring * 0.4 + streak * 0.2 - split * 0.35; o.rough = 0.72 + ring * 0.2; o.ao = 1 - split * 0.45;
  } },
  /* an atlas: the left half of u is a tyre print, the right half the smooth trough of a carving edge */
  rut: { bump: 15, paint(u, v, o) {
    const edge = u >= 0.5, x = Math.abs((u * 2) % 1 - 0.5) * 2, lip = Math.exp(-(((x - 0.80) / (edge ? 0.15 : 0.11)) ** 2)), bed = 1 - smooth(edge ? 0.35 : 0.56, 0.74, x);
    const bar = (v * 4 + ((u * 2) % 1 < 0.5 ? 0.5 : 0) + x * 0.55) % 1;
    const block = edge ? 0 : smooth(0.10, 0.22, bar) * (1 - smooth(0.58, 0.72, bar)) * (1 - smooth(0.46, 0.60, x)) * smooth(0.03, 0.09, x);
    const crumb = N.fbm(u * 32, v * 16, 3, 16) * 0.5 + 0.5, comb = edge ? M.get(u * 64, v * 2, 2) * 0.08 : 0;
    const s = mix(0.83, 0.58, bed) - block * 0.10 + crumb * 0.05;
    rgb(o, s * 0.91, s * 0.97, s * 1.06);
    o.h = 0.45 + lip * 0.36 - bed * 0.25 - block * 0.16 + crumb * 0.07 + comb; o.rough = mix(0.80, 0.50, bed); o.ao = 1 - bed * 0.25 - block * 0.2;
  } },
  dirt: { bump: 10, paint(u, v, o) {
    const lump = N.fbm(u * 5, v * 5, 5, 5) * 0.5 + 0.5, fine = M.fbm(u * 30, v * 30, 3, 30) * 0.5 + 0.5;
    M.cell(u * 14, v * 14, 14, cellA); const stone = smooth(0.34, 0.22, cellA[0]) * (cellA[2] > 0.80 ? 1 : 0);
    const wet = smooth(0.50, 0.72, N.fbm(u * 3, v * 3, 4, 3) * 0.5 + 0.5);
    const s = mix(0.24, 0.42, lump * 0.6 + fine * 0.4) * mix(1, 0.66, wet);
    rgb(o, mix(s * 1.16, 0.36, stone), mix(s * 0.88, 0.36, stone), mix(s * 0.64, 0.37, stone));
    o.h = lump * 0.45 + fine * 0.14 + stone * 0.3; o.rough = mix(0.92, 0.42, wet); o.ao = clamp(0.62 + lump * 0.45);
  } },
  moss: { bump: 15, paint(u, v, o) {
    const tuft = N.fbm(u * 9, v * 9, 4, 9) * 0.5 + 0.5, blade = M.fbm(u * 48, v * 48, 2, 48) * 0.5 + 0.5, dry = smooth(0.5, 0.75, M.fbm(u * 4, v * 4, 4, 4) * 0.5 + 0.5);
    const s = 0.55 + tuft * 0.45 + (blade - 0.5) * 0.5;
    rgb(o, mix(0.17, 0.40, dry) * s, mix(0.29, 0.37, dry) * s, mix(0.10, 0.17, dry) * s);
    o.h = tuft * 0.55 + blade * 0.28; o.rough = clamp(0.62 + blade * 0.3 - tuft * 0.15); o.ao = clamp(0.45 + tuft * 0.6);
  } },
  rust: { bump: 4, paint(u, v, o) {
    const k = smooth(0.50, 0.66, N.fbm(u * 6, v * 6, 5, 6) * 0.5 + 0.5), g = M.fbm(u * 32, v * 32, 3, 32) * 0.5 + 0.5, run = M.fbm(u * 24, v * 2, 3, 2) * 0.5 + 0.5;
    const c = 0.44 + g * 0.08 - run * 0.1;
    rgb(o, mix(c, 0.40 + g * 0.1, k), mix(c * 1.03, 0.20 + g * 0.05, k), mix(c * 1.07, 0.10, k));
    o.h = g * 0.3 + k * 0.3; o.rough = mix(0.42, 0.90, k) + run * 0.06; o.metal = mix(0.92, 0.12, k); o.ao = 1 - k * 0.15;
  } },

  /* ---------- riders and vehicles ---------- */
  grip: { bump: 7, paint(u, v, o) {
    const g = N.hash(Math.floor(u * 128), Math.floor(v * 128)) / 255, c = 0.085 + g * 0.06;
    rgb(o, c, c, c * 1.05); o.h = g * 0.6; o.rough = 0.95 - (g > 0.96 ? 0.6 : 0); o.metal = 0; o.ao = 0.7 + g * 0.3;
  } },
  cloth: { bump: 4, paint(u, v, o) {
    const weave = Math.sin(u * 64 * Math.PI * 2) * Math.sin(v * 64 * Math.PI * 2) * 0.5 + 0.5, fold = N.fbm(u * 4, v * 4, 3, 4) * 0.5 + 0.5, s = 0.84 + weave * 0.08 + fold * 0.08;
    rgb(o, s, s, s); o.h = weave * 0.12 + fold * 0.8; o.rough = 0.72 + weave * 0.15; o.ao = 0.8 + fold * 0.2;
  } },
  ripstop: { bump: 3, paint(u, v, o) {
    const line = (t) => 1 - smooth(0.0, 0.10, Math.abs(((t * 16) % 1) - 0.5)), grid = Math.max(line(u), line(v)), puff = N.fbm(u * 3, v * 3, 3, 3) * 0.5 + 0.5, s = 0.90 + grid * 0.10;
    rgb(o, s, s, s); o.h = grid * 0.25 + puff * 0.4; o.rough = 0.40 + puff * 0.12 - grid * 0.08; o.ao = 1;
  } },
};
