import * as THREE from 'three';
import { Kit, V, box, cyl, slab, pipe, beam, surface, sunlit } from './kit.js';
import { createPBRSet } from './textures.js';
import { createRider } from './rider.js';
import { createRagdoll } from './ragdoll.js';
import { look, zoned } from './style.js';
import { clamp, mix, smooth } from './noise.js';
import { ORDER, SPECS, isWing } from './specs.js';

const PI = Math.PI;

function createMaterials(sun) {
  const paint = createPBRSet('paint', { repeat: 4 }), alloy = createPBRSet('alloy', { repeat: 5 }), steel = createPBRSet('steel', { repeat: 4 });
  const rubber = createPBRSet('rubber', { repeat: 6 }), plastic = createPBRSet('plastic', { repeat: 5 }), grip = createPBRSet('grip', { repeat: 2.5 });
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1, ...o });
  const gloss = (color, extra = {}) => new THREE.MeshPhysicalMaterial({ ...paint, color, roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.035, specularIntensity: 0.4, ...extra });
  const m = {
    blue: gloss(0x0a5cff), red: gloss(0xd8200a), violet: gloss(0x7a1fe0), lime: gloss(0x58b80c), white: gloss(0xe9edf0),
    gold: std({ ...alloy, color: 0xffb02e }), black: std({ ...alloy, color: 0x23262b }), alloy: std({ ...alloy }), chrome: std({ color: 0xdfe4ea, roughness: 0.08 }), teal: std({ ...alloy, color: 0x18d0c0 }),
    steel: std({ ...steel }), rubber: std({ ...rubber }), plastic: std({ ...plastic }), grip: std({ ...grip }), trim: std({ color: 0x17191d, roughness: 0.75, metalness: 0 }), seat: std({ color: 0x15171a, roughness: 0.6, metalness: 0 }),
    suit: zoned(std({ metalness: 0 }), 'suit', `
      // jacket above the hips, trousers below; arms hang clear of both
      float coat = side(q.y - 0.012 + 0.010 * cos(atan(p.x, p.z) * 2.0)), sleeve = smoothstep(0.02, 0.05, q.x + q.y - 0.545) * step(0.17, q.x), along = clamp((q.x - 0.19) / 0.396, 0.0, 1.0);
      vec3 sun = vec3(1.0, 0.50, 0.012), ember = vec3(0.92, 0.085, 0.012), coal = vec3(0.022, 0.028, 0.040), snow = vec3(0.86, 0.90, 0.95), navy = vec3(0.020, 0.052, 0.135);
      float yoke = side(q.y - 0.335 - q.x * 0.34), flank = side(q.x - 0.118 - 0.10 * (q.y - 0.05)) * (1.0 - side(q.x + q.y - 0.52)) * step(q.x, 0.24);
      vec3 jacket = mix(sun, ember, yoke * (1.0 - step(0.52, along)));
      jacket = mix(jacket, coal, flank); jacket = mix(jacket, snow, band(q.y - 0.335 - q.x * 0.34, 0.0065) * (1.0 - step(0.3, along)));
      float cuff = side(along - 0.90), stripe = band(along - 0.44, 0.030) * sleeve;
      jacket = mix(jacket, coal, max(cuff, stripe)); jacket = mix(jacket, snow, band(along - 0.44, 0.010) * sleeve);
      jacket = mix(jacket, coal, band(p.x, 0.0035) * step(0.0, p.z) * step(q.y, 0.50)); jacket = mix(jacket, coal, side(q.y - 0.492) * step(q.x, 0.12)); jacket = mix(jacket, coal, 1.0 - side(q.y - 0.036 + 0.010 * cos(atan(p.x, p.z) * 2.0)) * 1.0 * step(q.x, 0.30) - step(0.30, q.x));
      float front = smoothstep(-0.01, 0.02, p.z), knee = side(0.082 - length(vec2((q.x - 0.129) * 1.25, (q.y + 0.462) * 0.62))) * front, rib = smoothstep(0.35, 0.65, abs(fract(q.y * 42.0) - 0.5) * 2.0);
      vec3 trouser = mix(navy, ember, band(p.z - 0.004, 0.013) * side(q.x - 0.145 + (q.y + 0.1) * 0.06) * step(q.y, -0.07)); trouser = mix(trouser, coal * (0.6 + rib * 1.3), knee); trouser = mix(trouser, ember, band(length(vec2((q.x - 0.129) * 1.25, (q.y + 0.462) * 0.62)) - 0.082, 0.004) * front);
      // the boot shaft is part of the leg, so it bends with the ankle
      float shaft = 1.0 - side(q.y + 0.625), strap = max(band(q.y + 0.695, 0.012), band(q.y + 0.775, 0.012)); vec3 boot = mix(mix(coal * 1.3, snow, side(p.z - 0.022)), ember, strap); boot = mix(boot, snow, strap * band(q.x - 0.165, 0.010)); boot = mix(boot, ember, band(q.y + 0.632, 0.006));
      trouser = mix(trouser, boot, shaft);
      c = mix(trouser, jacket, coat); rough = mix(0.78, 0.62, coat) + (zn(p * 90.0) - 0.5) * 0.14; c *= 0.90 + 0.20 * zn(p * 26.0);
      glow = snow * 0.22 * band(along - 0.44, 0.010) * sleeve * coat;`),
    helmet: zoned(new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.03 }), 'helmet', `
      vec3 snow = vec3(0.90, 0.93, 0.96), ember = vec3(0.95, 0.10, 0.012), coal = vec3(0.018, 0.022, 0.032), sky = vec3(0.01, 0.20, 0.72);
      float sweep = q.y - 0.118 + p.z * 0.42 - 0.030 * sin(p.z * 16.0);
      c = mix(snow, ember, side(sweep - 0.040)); c = mix(c, coal, band(sweep - 0.040, 0.0050)); c = mix(c, coal, band(sweep - 0.082, 0.012)); c = mix(c, sky, 1.0 - side(sweep + 0.088)); c = mix(c, coal, band(sweep + 0.088, 0.0045));
      c = mix(c, snow, band(p.x, 0.016) * side(q.y - 0.20)); c = mix(c, coal, 1.0 - side(q.y + 0.018)); c = mix(c, coal, 1.0 - side(length(vec3(p.x, p.y - 0.100, p.z + 0.006) / vec3(0.110, 0.122, 0.132)) - 1.0)); rough = 0.34;`),
    ice: gloss(0x00b4d8), pole: gloss(0x12161c, { clearcoatRoughness: 0.12 }), skin: std({ color: 0xc08a68, roughness: 0.52, metalness: 0 }), knit: std({ color: 0x1b2740, roughness: 0.92, metalness: 0 }), base: std({ color: 0x0c0f14, roughness: 0.18, metalness: 0 }),
    ski: zoned(new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.04 }), 'ski', `vec3 ember = vec3(0.95, 0.10, 0.012), snow = vec3(0.90, 0.93, 0.97), navy = vec3(0.008, 0.045, 0.19), sun = vec3(1.0, 0.52, 0.02);
      float z = p.z, v = z + abs(p.x) * 2.6; c = mix(navy, snow, side(v - 0.16)); c = mix(c, ember, side(v - 0.30)); c = mix(c, snow, band(v - 0.30, 0.008)); c = mix(c, sun, side(v - 0.74)); c = mix(c, navy, band(v - 0.74, 0.012));
      c = mix(c, ember, side(-0.34 - v)); c = mix(c, snow, band(v + 0.34, 0.010)); c = mix(c, snow, band(p.x, 0.0035) * step(0.34, z) * step(z, 0.70)); c *= 0.92 + 0.12 * zn(p * 40.0); rough = 0.26;`),
    deck: zoned(new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.05 }), 'deck', `vec3 violet = vec3(0.16, 0.020, 0.52), cyan = vec3(0.0, 0.50, 0.72), snow = vec3(0.90, 0.93, 0.97), ember = vec3(1.0, 0.16, 0.02), coal = vec3(0.012, 0.016, 0.030);
      float peak = abs(p.x) * 1.9, v = p.z - peak; c = mix(violet, cyan, smoothstep(-0.7, 0.7, p.z)); c = mix(c, coal, side(v + 0.05) * (1.0 - side(v - 0.11))); c = mix(c, ember, band(v - 0.11, 0.012)); c = mix(c, snow, band(v + 0.05, 0.007));
      float cap = p.z - 0.44 + abs(p.x - 0.02) * 2.2; c = mix(c, snow, side(0.0 - cap) * side(p.z - 0.30 - 0.035 * abs(fract(p.x * 18.0) - 0.5))); c = mix(c, snow, side(-0.56 - v)); c *= 0.92 + 0.12 * zn(p * 36.0); rough = 0.30;`),
    tube: zoned(new THREE.MeshPhysicalMaterial({ clearcoat: 0.7, clearcoatRoughness: 0.22 }), 'tube', `vec3 ember = vec3(1.0, 0.13, 0.015), snow = vec3(0.92, 0.94, 0.97), navy = vec3(0.010, 0.060, 0.26);
      float a = atan(p.x, p.z) / 6.28318 * 8.0, f = abs(fract(a) - 0.5); c = mix(ember, snow, side(f - 0.25)); float r = length(p.xz); c = mix(c, navy, band(r - 0.43, 0.030)); c = mix(c, snow, band(r - 0.43, 0.036) - band(r - 0.43, 0.030)); c = mix(c, navy, 1.0 - side(p.y + 0.085)); c *= 0.93 + 0.14 * zn(p * 30.0); rough = 0.42;`),
    helmetTrim: gloss(0xf2500c), strap: std({ color: 0xff8a10, roughness: 0.6, metalness: 0 }),
    glove: zoned(std({ metalness: 0 }), 'glove', `vec3 coal = vec3(0.020, 0.024, 0.032), ember = vec3(0.92, 0.10, 0.012); float pad = side(0.011 - abs(fract((p.x + 0.041) / 0.0205) - 0.5) * 0.0205) * side(p.y - 0.022) * side(p.z + 0.012);
      c = mix(coal, ember, pad * step(abs(p.x), 0.042)); c = mix(c, vec3(0.8, 0.84, 0.9), band(p.z + 0.062, 0.006)); rough = mix(0.82, 0.45, pad);`),
    pack: zoned(std({ metalness: 0 }), 'pack', `vec3 teal = vec3(0.004, 0.24, 0.30), coal = vec3(0.020, 0.026, 0.036), sun = vec3(1.0, 0.50, 0.012);
      c = mix(teal, coal, 1.0 - side(q.y + 0.155)); c = mix(c, coal, side(q.x - 0.118)); c = mix(c, sun, band(q.x - 0.098 + q.y * 0.10, 0.0040) * step(p.z, 0.02)); c = mix(c, coal, band(q.y - 0.040, 0.0028) * step(p.z, -0.02)); c = mix(c, sun, band(q.y - 0.040, 0.0028) * step(0.083, q.x) * step(p.z, -0.02)); rough = 0.66 + 0.12 * zn(p * 70.0); c *= 0.86 + 0.28 * zn(p * 24.0);`),
    boot: zoned(std({ metalness: 0 }), 'boot', `vec3 snow = vec3(0.80, 0.84, 0.90), coal = vec3(0.020, 0.024, 0.032), ember = vec3(0.92, 0.10, 0.012);
      c = mix(snow, coal, side(q.y - 0.060 - p.z * 0.25) * side(0.085 - p.z)); c = mix(c, ember, band(q.y - 0.060 - p.z * 0.25, 0.006) * step(p.z, 0.10)); c = mix(c, coal, 1.0 - side(q.y - 0.027));  c = mix(c, snow, side(0.030 - length(vec2(p.y - 0.105, p.z + 0.020))) * side(q.x - 0.030)); rough = mix(0.5, 0.9, 1.0 - side(q.y - 0.027));`),
    reflect: std({ color: 0xf4f7fa, roughness: 0.2, metalness: 0.1, emissive: 0x8fa0b0, emissiveIntensity: 0.25 }),
    goggle: new THREE.MeshPhysicalMaterial({ color: 0xff7a1c, roughness: 0.06, metalness: 0.95, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 1, iridescenceIOR: 1.8, envMapIntensity: 1.5 }),
  };
  for (const [name, x] of Object.entries(m)) { look(x, name === 'suit' || name === 'pack' ? 0.80 : 0.62, name === 'rubber' || name === 'trim' ? 0.55 : name === 'goggle' || name === 'chrome' ? 0.35 : 0.85); sunlit(x, sun); }
  return m;
}

/** A glossy plate with a race number, drawn once. */
function numberPlate(m, width, height, number, ground, sun) {
  const c = document.createElement('canvas'), S = 256; c.width = S; c.height = Math.round(S * height / width); const g = c.getContext('2d');
  g.fillStyle = ground; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#0b1420'; g.beginPath(); g.moveTo(0, c.height); g.lineTo(0, c.height * 0.78); g.lineTo(S, c.height * 0.60); g.lineTo(S, c.height); g.fill();
  g.fillStyle = '#ff5a1f'; g.fillRect(0, 0, S, c.height * 0.09); g.fillStyle = '#0b1420'; g.font = `italic 900 ${Math.round(c.height * 0.72)}px "Arial Narrow", "Roboto Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 9; g.strokeStyle = '#fff'; g.strokeText(number, S / 2, c.height * 0.52); g.fillText(number, S / 2, c.height * 0.52);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const mat = sunlit(look(new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 }), 0.6, 0.5), sun); return (w = width, h = height) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
}
const fix = (mesh, parent, p, r) => { mesh.position.set(...p); mesh.rotation.set(...r); mesh.receiveShadow = true; parent.add(mesh); };

/** A wheel whose axle is X. */
function buildWheel(m, { r, tyre, hub, knobs = 0, knob = 0.01, spokes = 24, rimColor = 'black', disc = 0, sprocket = 0, solid = false }) {
  const k = new Kit(), R = r - tyre / 2 - knob, rim = r - tyre - knob + 0.004;
  k.add('rubber', new THREE.TorusGeometry(R, tyre / 2, 14, 56), { r: [0, PI / 2, 0] });
  const block = knobs && slab(tyre * 0.30, knob * 2.4, (2 * PI * r / knobs) * 0.52, knob * 0.35);
  for (let i = 0; i < knobs; i++) for (const [x, off, drop] of [[0, 0, 0], [tyre * 0.33, 0.5, 0.17], [-tyre * 0.33, 0.5, 0.17]]) {
    const a = ((i + off) / knobs) * PI * 2, g = block.clone().rotateZ(-Math.sign(x) * 0.55).translate(x, r - knob * 1.1 - tyre * drop, 0).rotateX(a); k.add('rubber', g);
  }
  k.add(rimColor, new THREE.TorusGeometry(rim, 0.013 + r * 0.008, 8, 56), { r: [0, PI / 2, 0], s: [1, 1, 1] });
  k.add('alloy', cyl(hub, hub * 3.6, 18), { r: [0, 0, PI / 2] }).add(rimColor, cyl(hub * 1.5, hub * 0.7, 18), { p: [hub * 1.4, 0, 0], r: [0, 0, PI / 2] }).add(rimColor, cyl(hub * 1.5, hub * 0.7, 18), { p: [-hub * 1.4, 0, 0], r: [0, 0, PI / 2] });
  if (solid) for (let i = 0; i < 6; i++) { const a = i * PI / 3; k.add(rimColor, beam([0, Math.cos(a) * hub, Math.sin(a) * hub], [0, Math.cos(a) * rim, Math.sin(a) * rim], tyre * 0.55, r * 0.17, 0.004)); }
  else for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * PI * 2, b = a + (i % 2 ? 0.28 : -0.28), s = i % 4 < 2 ? 1 : -1;
    k.add('steel', pipe([[s * hub * 1.5, Math.cos(b) * hub * 1.3, Math.sin(b) * hub * 1.3], [0, Math.cos(a) * rim, Math.sin(a) * rim]], 0.0019, { seg: 4 }));
  }
  if (disc) { k.add('chrome', new THREE.RingGeometry(disc * 0.72, disc, 36).rotateY(PI / 2), { p: [hub * 2.3, 0, 0] }).add('chrome', new THREE.RingGeometry(disc * 0.72, disc, 36).rotateY(-PI / 2), { p: [hub * 2.3 - 0.002, 0, 0] }); for (let i = 0; i < 6; i++) { const a = i * PI / 3; k.add('black', beam([hub * 2.3, Math.cos(a) * hub, Math.sin(a) * hub], [hub * 2.3, Math.cos(a + 0.3) * disc * 0.78, Math.sin(a + 0.3) * disc * 0.78], 0.004, 0.014, 0.001)); } }
  if (sprocket) { k.add('steel', cyl(sprocket, 0.006, 32), { p: [-hub * 2.3, 0, 0], r: [0, 0, PI / 2] }); for (let i = 0; i < 24; i++) { const a = i / 24 * PI * 2; k.add('steel', box(0.005, 0.014, 0.008), { p: [-hub * 2.3, Math.cos(a) * sprocket, Math.sin(a) * sprocket], r: [a, 0, 0] }); } }
  const g = new THREE.Group(); k.build(m, g, { ink: ['rubber'] }); return g;
}

/** Shared skeleton of the three two-wheelers: a sprung frame, a steering head with sliding fork legs, a swinging rear end. */
function twoWheeler(m, { head, axis, pivot, front, rear, wheelF, wheelR, frame, bars, lowers, swing, steerMax }) {
  const root = new THREE.Group(), tip = new THREE.Group(), sprung = new THREE.Group(), steer = new THREE.Group(), slide = new THREE.Group(), arm = new THREE.Group();
  const A = V(...axis).normalize(), F = V(...front).sub(V(...head)), Rr = V(...rear).sub(V(...pivot)), reach = Rr.length(), rest = Math.atan2(Rr.y, -Rr.z);
  const fill = (fn, to) => { const k = new Kit(); fn(k); k.build(m, to); };
  tip.position.set(0, 0.55, 0); sprung.position.set(0, -0.55, 0); steer.position.set(...head); arm.position.set(...pivot);
  fill(frame, sprung); fill(bars, steer); fill(lowers, slide); fill(swing, arm);
  wheelF.position.copy(F); slide.add(wheelF); steer.add(slide); wheelR.position.copy(Rr); arm.add(wheelR);
  sprung.add(steer, arm); tip.add(sprung); root.add(tip);
  return {
    root, tip, sprung, steer, arm,
    suspend(c, turn, angle) {
      sprung.position.y = -0.55 - c; slide.position.copy(A).multiplyScalar(c / A.y);
      arm.rotation.x = Math.asin(clamp(Math.sin(rest) + c / reach, -0.95, 0.95)) - rest;
      steer.quaternion.setFromAxisAngle(A, turn * steerMax); if (wheelF.userData.turn) { wheelF.userData.turn(angle); wheelR.userData.turn(angle); } else { wheelF.rotation.x = angle; wheelR.rotation.x = angle; }
    },
  };
}
const anchor = (parent, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o; };

/* ---------- mountain bike ---------- */
function buildBike(m, sun) {
  const head = [0, 0.80, 0.405], axis = [0, 0.90, -0.43], pivot = [0, 0.40, -0.06], front = [0, 0.37, 0.665], rear = [0, 0.37, -0.535];
  const wheel = (disc) => buildWheel(m, { r: 0.37, tyre: 0.058, hub: 0.022, knobs: 52, knob: 0.007, spokes: 28, disc });
  const b = twoWheeler(m, {
    head, axis, pivot, front, rear, steerMax: 0.5, wheelF: wheel(0.095), wheelR: wheel(0.085),
    frame(k) {
      const t = (a, c, r, mat = 'blue') => k.add(mat, pipe([a, c], r, { seg: 14 }));
      t([0, 0.80, 0.405], [0, 0.905, 0.355], 0.029); t([0, 0.79, 0.395], [0, 0.345, -0.045], 0.033); t([0, 0.885, 0.345], [0, 0.72, -0.21], 0.024); t([0, 0.345, -0.05], [0, 0.765, -0.225], 0.021);
      k.add('blue', slab(0.035, 0.10, 0.12, 0.012), { p: [0, 0.755, 0.33], r: [0.65, 0, 0] }).add('blue', slab(0.075, 0.085, 0.085, 0.02), { p: [0, 0.345, -0.05] });
      t([0, 0.76, -0.222], [0, 0.945, -0.295], 0.0155, 'black');
      k.add('seat', slab(0.135, 0.042, 0.15, 0.018), { p: [0, 0.965, -0.36] }).add('seat', slab(0.05, 0.036, 0.20, 0.015), { p: [0, 0.968, -0.22] });
      k.add('gold', cyl(0.020, 0.15, 16), { p: [0, 0.60, -0.055], r: [0.95, 0, 0] }).add('red', new THREE.TorusGeometry(0.027, 0.0045, 6, 90).scale(1, 1, 1), { p: [0, 0.60, -0.055], r: [0.95 - PI / 2, 0, 0] });
      for (let i = -3; i <= 3; i++) k.add('red', new THREE.TorusGeometry(0.028, 0.0045, 6, 22), { p: [0, 0.60 + Math.cos(0.95) * i * 0.019, -0.055 + Math.sin(0.95) * i * 0.019], r: [0.95 - PI / 2, 0, 0] });
      k.add('chrome', cyl(0.0095, 0.13, 10), { p: [0, 0.535, -0.147], r: [0.95, 0, 0] }).add('white', slab(0.068, 0.02, 0.19, 0.006), { p: [0, 0.60, 0.185], r: [-0.79, 0, 0] });
    },
    bars(k) {
      const up = (d) => [0, axis[1] * d, axis[2] * d];
      for (const x of [0.066, -0.066]) k.add('gold', pipe([[x, -0.30 * 0.9, 0.30 * 0.43 + 0.028], [x, 0.015, 0.028]], 0.0165, { seg: 12 }));
      k.add('black', slab(0.17, 0.034, 0.055, 0.012), { p: [0, 0.008, 0.022], r: [-0.43, 0, 0] }).add('black', cyl(0.026, 0.05, 16), { p: [0, up(0.14)[1], up(0.14)[2]], r: [-0.44, 0, 0] }).add('black', slab(0.05, 0.036, 0.075, 0.01), { p: [0, 0.150, -0.030], r: [-0.2, 0, 0] });
      k.add('black', pipe([[0.395, 0.190, -0.075], [0.17, 0.178, -0.035], [0.07, 0.152, -0.006], [-0.07, 0.152, -0.006], [-0.17, 0.178, -0.035], [-0.395, 0.190, -0.075]], 0.0135, { bend: 0.06 }));
      for (const s of [1, -1]) k.add('grip', cyl(0.0185, 0.13, 14), { p: [s * 0.330, 0.187, -0.063], r: [0, s * 0.17, PI / 2 + s * 0.05] }).add('steel', pipe([[s * 0.235, 0.172, -0.028], [s * 0.255, 0.162, 0.010], [s * 0.345, 0.168, 0.0]], 0.0055, { bend: 0.02, seg: 6 }));
      k.add('trim', pipe([[0.20, 0.17, -0.02], [0.10, 0.12, 0.10], [0.02, 0.0, 0.09]], 0.004, { bend: 0.08, seg: 5 }));
    },
    lowers(k) {
      const f = V(...front).sub(V(...head));
      for (const x of [0.066, -0.066]) k.add('black', pipe([[x, -0.155, 0.103], [x, f.y, f.z - 0.005]], 0.0215, { seg: 14 })).add('black', slab(0.03, 0.05, 0.05, 0.01), { p: [x, f.y, f.z] });
      k.add('black', pipe([[0.066, -0.17, 0.125], [0.03, -0.135, 0.152], [-0.03, -0.135, 0.152], [-0.066, -0.17, 0.125]], 0.012, { bend: 0.03 }));
      k.add('chrome', cyl(0.009, 0.15, 8), { p: [0, f.y, f.z], r: [0, 0, PI / 2] }).add('black', slab(0.022, 0.06, 0.04, 0.006), { p: [0.052, f.y + 0.075, f.z - 0.055] });
      k.add('trim', surface((s, t) => { const a = mix(0.95, 2.25, s), r = 0.392; return [(t - 0.5) * 0.075, f.y + Math.sin(a) * r - Math.abs(t - 0.5) * 0.02, f.z + Math.cos(a) * r]; }, 14, 4, true));
    },
    swing(k) {
      const r = V(...rear).sub(V(...pivot));
      for (const x of [0.062, -0.062]) {
        k.add('blue', pipe([[x * 0.6, -0.02, 0], [x, r.y + 0.004, r.z]], 0.0125)).add('blue', pipe([[x, r.y + 0.01, r.z], [x * 0.55, 0.235, -0.13]], 0.0100)).add('black', slab(0.016, 0.045, 0.05, 0.005), { p: [x, r.y, r.z] });
      }
      k.add('chrome', cyl(0.008, 0.15, 8), { p: [0, r.y, r.z], r: [0, 0, PI / 2] });
      for (let i = 0; i < 7; i++) k.add('steel', cyl(0.052 - i * 0.0052, 0.0022, 28), { p: [-0.030 - i * 0.0036, r.y, r.z], r: [0, 0, PI / 2] });
      k.add('black', slab(0.02, 0.10, 0.022, 0.006), { p: [-0.068, r.y - 0.06, r.z + 0.012] });
    },
  });
  const plate = numberPlate(m, 0.17, 0.135, '7', '#f4f7fa', sun); fix(plate(), b.steer, [0, 0.085, 0.082], [-0.42, 0, 0]);
  /* bottle, chain guide, brake hoses, rocker link, calipers */
  const extra = new Kit(); extra.add('teal', cyl(0.034, 0.15, 20), { p: [0, 0.535, 0.215], r: [0.80, 0, 0] }).add('trim', cyl(0.022, 0.030, 16), { p: [0, 0.598, 0.278], r: [0.80, 0, 0] }).add('black', cyl(0.037, 0.022, 20), { p: [0, 0.515, 0.196], r: [0.80, 0, 0] });
  for (const s of [1, -1]) extra.add('gold', beam([s * 0.032, 0.600, -0.150], [s * 0.032, 0.655, -0.060], 0.010, 0.038, 0.004)).add('chrome', cyl(0.009, 0.010, 10), { p: [s * 0.039, 0.600, -0.150], r: [0, 0, PI / 2] }).add('chrome', cyl(0.009, 0.010, 10), { p: [s * 0.039, 0.655, -0.060], r: [0, 0, PI / 2] });
  extra.add('black', slab(0.014, 0.055, 0.075, 0.006), { p: [-0.056, 0.405, -0.045] }).add('trim', pipe([[0.028, 0.80, 0.36], [0.036, 0.62, 0.20], [0.040, 0.43, 0.02], [0.046, 0.44, -0.10]], 0.0035, { bend: 0.06, seg: 5 })).add('black', slab(0.052, 0.030, 0.13, 0.008), { p: [0, 0.292, -0.045] }); extra.build(m, b.sprung);
  /* cranks live on the sprung frame */
  const crank = new THREE.Group(); crank.position.set(0, 0.345, -0.05); b.sprung.add(crank);
  const k = new Kit(), L = 0.17;
  k.add('black', slab(0.018, L + 0.03, 0.028, 0.007), { p: [0.072, -L / 2, 0] }).add('black', slab(0.018, L + 0.03, 0.028, 0.007), { p: [-0.072, L / 2, 0] }).add('steel', cyl(0.066, 0.004, 32), { p: [-0.053, 0, 0], r: [0, 0, PI / 2] }).add('black', cyl(0.014, 0.15, 12), { r: [0, 0, PI / 2] });
  for (let i = 0; i < 32; i++) { const a = i / 32 * PI * 2; k.add('steel', box(0.004, 0.010, 0.006), { p: [-0.053, Math.cos(a) * 0.066, Math.sin(a) * 0.066], r: [a, 0, 0] }); }
  k.build(m, crank);
  const pedals = [1, -1].map((s) => { const g = new THREE.Group(), q = new Kit(); q.add('black', slab(0.10, 0.016, 0.10, 0.005)); for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) q.add('chrome', cyl(0.003, 0.012, 5), { p: [x * 0.04, 0.012, z * 0.04] }); q.build(m, g); g.position.set(s * 0.135, -s * L, 0); crank.add(g); return g; });
  const chain = new Kit(); chain.add('steel', pipe([[-0.053, 0.411, -0.05], [-0.045, 0.422, -0.53]], 0.0038, { seg: 5 })).add('steel', pipe([[-0.053, 0.279, -0.05], [-0.06, 0.262, -0.47], [-0.045, 0.32, -0.535]], 0.0038, { bend: 0.03, seg: 5 })); chain.build(m, b.sprung, { cast: false, ink: false });
  const hands = [1, -1].map((s) => anchor(b.steer, s * 0.330, 0.187, -0.063)), feet = pedals.map((g) => anchor(g, 0, 0.014, -0.015));
  return { ...b, hands, feet, update(s) {
    b.suspend(s.squash, s.steer, s.roll); crank.rotation.x = s.crank; pedals.forEach((p) => { p.rotation.x = -s.crank; });
    b.tip.rotation.set(-s.style * 0.12, s.style * 0.34, s.style * 0.88); b.tip.position.x = -s.style * 0.10;
  }, pose(s) {
    const c = s.crouch; return { hip: V(-s.steer * 0.05, 1.02 - c * 0.20 - s.squash * 0.5, -0.30 - c * 0.13), chest: V(s.steer * 0.05, 1.385 - c * 0.26 - s.squash * 0.35, 0.075 - c * 0.03), look: V(s.steer * 0.45, -0.10, 1), knee: 0.42, elbow: 1.15 };
  } };
}

/* ---------- snow gear: one sheet profile shared by skis, boards and the snowbike's front ski ---------- */
/** A pressed sheet with sidecut and turned-up ends. wide: half width at the waist and at the tips. rise: tip and tail height. */
function buildSheet(k, { half, waist, tip, nose, tail, thick, top, edge = 'steel', base = 'base', from = 0.80 }) {
  const width = (u) => { const t = Math.abs(u); return mix(waist, tip, Math.min(1, t / from) ** 2) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - from) / (1 - from)) ** 2.3)); };
  const height = (u) => { const t = Math.max(0, (Math.abs(u) - from + 0.07) / (1.07 - from)); return (u > 0 ? nose : tail) * t * t + 0.006 * (1 - (u / 0.8) ** 2) * (Math.abs(u) < 0.8 ? 1 : 0); };
  const face = (off, inset, flip) => surface((a, t) => { const u = mix(-0.999, 0.999, a), w = width(u) * inset; return [(t - 0.5) * 2 * w, height(u) + off - (off > 0.004 ? 0.0025 * ((t - 0.5) * 2) ** 6 : 0), u * half]; }, 64, 8, flip);
  k.add(top, face(thick, 0.97, false), { keepUV: true }).add(base, face(0, 1, true));
  for (const s of [1, -1]) k.add(edge, surface((a, t) => { const u = mix(-0.999, 0.999, a), w = width(u); return [s * mix(w, w * 0.97, t), height(u) + mix(0, thick, t), u * half]; }, 64, 1, s > 0));
  return { width, height };
}
/** Toe and heel pieces. Origin on the ski's top. */
function skiBinding(k) {
  k.add('black', slab(0.070, 0.022, 0.13, 0.006), { p: [0, 0.011, 0.155] }).add('red', slab(0.058, 0.040, 0.060, 0.012), { p: [0, 0.040, 0.190] }).add('chrome', cyl(0.007, 0.066, 10), { p: [0, 0.052, 0.168], r: [0, 0, PI / 2] });
  k.add('black', slab(0.066, 0.024, 0.15, 0.006), { p: [0, 0.012, -0.150] }).add('red', slab(0.056, 0.070, 0.050, 0.014), { p: [0, 0.052, -0.160], r: [0.22, 0, 0] }).add('black', slab(0.034, 0.016, 0.085, 0.006), { p: [0, 0.088, -0.205], r: [0.32, 0, 0] });
  for (const s of [1, -1]) k.add('steel', slab(0.006, 0.050, 0.060, 0.002), { p: [s * 0.050, 0.014, -0.07], r: [0.6, 0, 0] });
}
/** A hard ski boot: shell, cuff, liner rim, four buckles. It encloses the rider's own boot. */
function skiBoot(k) {
  const shell = (s, t) => { const a = s * PI * 2, y = mix(0.022, 0.150, t), long = mix(0.155, 0.088, smooth(0.2, 1, t)), w = mix(0.058, 0.064, t); return [Math.sin(a) * w, y, 0.020 * (1 - t) - 0.012 + Math.cos(a) * long * (Math.cos(a) > 0 ? 1 : 0.72)]; };
  const cuff = (s, t) => { const a = s * PI * 2, y = mix(0.125, 0.325, t); return [Math.sin(a) * mix(0.066, 0.078, t), y + 0.022 * t * Math.cos(a), -0.014 + (y - 0.12) * 0.26 + Math.cos(a) * mix(0.078, 0.086, t)]; };
  k.add('white', surface(shell, 30, 12)).add('red', surface(cuff, 30, 8)).add('trim', surface((s, t) => { const p = cuff(s, 1); return [p[0] * mix(1, 0.84, t), p[1] + 0.006 * Math.sin(t * PI), -0.014 + 0.053 + (p[2] - 0.039) * mix(1, 0.84, t)]; }, 30, 2));
  k.add('black', slab(0.104, 0.024, 0.290, 0.008), { p: [0, 0.016, 0.012] });
  for (const [y, z, w] of [[0.082, 0.098, 0.058], [0.122, 0.068, 0.060], [0.205, 0.092, 0.060], [0.272, 0.112, 0.062]]) k.add('black', slab(w * 1.4, 0.014, 0.016, 0.004), { p: [0, y, z + 0.006], r: [-0.3, 0, 0] }).add('chrome', slab(0.032, 0.018, 0.012, 0.003), { p: [w * 0.62, y, z - 0.014], r: [-0.2, 0.7, 0] });
  k.add('black', slab(0.036, 0.150, 0.016, 0.006), { p: [0, 0.235, -0.076], r: [0.26, 0, 0] });
}
/** One finished ski. short: the little skis worn under a speed wing. */
function buildSki(m, short = false) {
  const g = new THREE.Group(), k = new Kit(), t = new Kit(); buildSheet(k, { half: short ? 0.62 : 0.88, waist: 0.043, tip: 0.061, nose: 0.135, tail: 0.060, thick: 0.014, top: 'ski' }); k.build(m, g);
  skiBinding(t); skiBoot(t); const fit = new THREE.Group(); fit.position.y = 0.018; t.build(m, fit); g.add(fit); return g;
}
function buildPole(m) {
  const g = new THREE.Group(), k = new Kit();
  k.add('pole', cyl(0.0075, 1.02, 12, 0.0095), { p: [0, -0.50, 0] }).add('ice', cyl(0.0102, 0.16, 12), { p: [0, -0.24, 0] }).add('grip', cyl(0.0165, 0.13, 14, 0.0185), { p: [0, 0.0, 0] }).add('red', new THREE.SphereGeometry(0.021, 14, 8), { p: [0, 0.070, 0], s: [1, 0.55, 1.2] });
  k.add('black', new THREE.CylinderGeometry(0.046, 0.030, 0.008, 18), { p: [0, -0.945, 0] }).add('steel', cyl(0.0035, 0.05, 8, 0.0065), { p: [0, -1.02, 0] }).add('trim', pipe([[0, 0.055, -0.016], [0.008, -0.01, -0.060], [0, -0.055, -0.016]], 0.0045, { bend: 0.03, seg: 5 }));
  k.build(m, g); return g;
}

/* ---------- skis ---------- */
function buildSkis(m) {
  const root = new THREE.Group(), tip = new THREE.Group(); root.add(tip);
  const skis = [1, -1].map(() => { const g = buildSki(m); tip.add(g); return g; }), poles = [1, -1].map(() => { const g = buildPole(m); root.add(g); return g; });
  const feet = skis.map((g) => anchor(g, 0, 0.036, -0.006)), lead = [0, 0]; let plant = 0;
  const down = V(0, 0, 0), q = new THREE.Quaternion(), DOWN = V(0, -1, 0);
  return { root, tip, hands: null, feet, update(s) {
    const open = s.style, wedge = s.brake * (1 - Math.abs(s.steer) * 0.5), fall = s.wreck;
    skis.forEach((g, i) => {
      const k = i ? -1 : 1, inside = clamp(-k * s.lean * 1.2, -1, 1); lead[i] = inside * 0.13;
      // the inside ski leads and both roll onto the edge; braking pushes the tails apart; a fall releases them
      g.position.set(k * (0.115 + open * 0.34 + wedge * 0.10) + fall * k * 0.9, -s.squash + 0.004 + Math.max(0, inside) * 0.05 + open * 0.20 + fall * (i ? 0.9 : 0.25), lead[i] + open * 0.06 + fall * (i ? 1.1 : -0.6));
      g.rotation.set(-s.airy * 0.10 - open * 0.30 + fall * k * 2.2, -k * (wedge * 0.30 - open * 0.22) + fall * 1.7 * k, s.lean * 0.16 + k * (wedge * 0.24 - open * 0.38) + fall * 2.6 * k);
    });
    plant += ((Math.abs(s.steer) > 0.35 ? Math.sign(s.steer) : 0) - plant) * 0.10;
  }, pose(s) {
    const c = s.crouch, lean = s.lean, open = s.style, swing = Math.sin(s.time * 2.3) * 0.02;
    return {
      hip: V(-lean * 0.10, 0.90 - c * 0.30 - s.squash + open * 0.16, -0.13 - c * 0.13), chest: V(lean * 0.16, 1.26 - c * 0.42 - s.squash + open * 0.16, 0.15 + c * 0.10), facing: V(s.steer * 0.25, 0, 1), look: V(s.steer * 0.5, -0.10, 1),
      hands: [1, -1].map((k) => V(k * (0.40 + open * 0.34 + s.airy * 0.08) + lean * 0.10, 0.98 - c * 0.30 + swing * k + open * 0.30 - plant * k * 0.05, 0.42 - c * 0.02 + plant * k * 0.10 - open * 0.20)), knee: 0.16 + open * 0.9 + s.brake * 0.1, elbow: 0.95, toes: skis.map((g) => V(0, 0, 1).applyQuaternion(g.quaternion)),
    };
  }, follow(p, s) {
    poles.forEach((g, i) => { const k = i ? -1 : 1; g.position.copy(p.hands[i]); down.set(k * (0.22 + s.style * 0.9), -1, -0.50 - s.crouch * 0.85 + plant * k * 0.55).normalize(); g.quaternion.copy(q.setFromUnitVectors(DOWN, down)); });
  } };
}

/* ---------- snowboard ---------- */
/** How a sideways stance moves, shared by the snowboard and the skateboard. low: how much nearer the ground the deck is. */
function sidePose(s, low, hand, style) {
  const c = s.crouch, sway = s.lean * 0.20, grab = s.style, swing = Math.sin(s.time * 2.1) * 0.03;
  return {
    hip: V(0.06 + sway * 0.7, 0.86 - low - c * 0.28 - s.squash + grab * 0.02, -0.03), chest: V(-0.05 + sway, 1.27 - low - c * 0.40 - s.squash - grab * 0.12, 0.03), facing: V(-1, 0, 0.18 - s.steer * 0.5), look: V(s.steer * 0.5 - 0.12, -0.10, 1),
    // chest faces right of travel, so the left hand leads
    hands: [V(-0.10 + sway, 1.14 - low - c * 0.28 + swing + grab * style * 0.5, 0.56), grab > 0.02 ? V(-0.20 + sway, 1.08 - low - c * 0.26, -0.50).lerp(hand, grab) : V(-0.20 + sway, 1.08 - low - c * 0.26 - swing, -0.50)],
    knee: 0.25, elbow: 0.5, toes: [V(-1, 0, 0.35), V(-1, 0, -0.12)],
  };
}
function buildSnowboard(m) {
  const root = new THREE.Group(), tip = new THREE.Group(), deck = new THREE.Group(); tip.add(deck); root.add(tip);
  const k = new Kit(); buildSheet(k, { half: 0.79, waist: 0.124, tip: 0.147, nose: 0.110, tail: 0.100, thick: 0.013, top: 'deck', from: 0.76 }); k.build(m, deck);
  const fit = (z, turn) => {       // disc, baseplate, highback, two ratchet straps
    const g = new THREE.Group(), b = new Kit(); g.position.set(0, 0.018, z); g.rotation.y = turn;
    b.add('black', slab(0.125, 0.014, 0.245, 0.006), { p: [0, 0.008, 0.010] }).add('alloy', cyl(0.046, 0.007, 26), { p: [0, 0.017, 0] }); for (let i = 0; i < 4; i++) b.add('chrome', cyl(0.006, 0.006, 8), { p: [Math.cos(i * PI / 2) * 0.026, 0.022, Math.sin(i * PI / 2) * 0.026] });
    for (const s of [1, -1]) b.add('black', slab(0.010, 0.060, 0.190, 0.004), { p: [s * 0.066, 0.036, -0.018] });
    b.add('ice', surface((u, v) => { const a = mix(-1.15, 1.15, u), y = mix(0.03, 0.270, v); return [Math.sin(a) * (0.070 + v * 0.006), y, -0.060 - Math.cos(a) * (0.052 + v * 0.004) + v * 0.050]; }, 16, 10)).add('black', surface((u, v) => { const a = mix(-1.15, 1.15, u), y = mix(0.03, 0.270, v); return [Math.sin(a) * (0.076 + v * 0.006), y, -0.060 - Math.cos(a) * (0.060 + v * 0.004) + v * 0.050]; }, 16, 10, true));
    for (const [y, z0, r, w] of [[0.128, 0.022, 0.076, 0.042], [0.082, 0.112, 0.060, 0.032]]) b.add('plastic', surface((u, v) => { const a = mix(0.02, PI - 0.02, u); return [Math.cos(a) * r, 0.03 + Math.sin(a) * (y - 0.02), z0 + (v - 0.5) * w + Math.sin(a) * 0.012]; }, 18, 2, true)).add('black', surface((u, v) => { const a = mix(0.02, PI - 0.02, u); return [Math.cos(a) * (r - 0.004), 0.03 + Math.sin(a) * (y - 0.024), z0 + (v - 0.5) * w + Math.sin(a) * 0.012]; }, 18, 2)).add('chrome', slab(0.020, 0.030, 0.022, 0.004), { p: [-r * 0.90, 0.030 + (y - 0.02) * 0.5, z0], r: [0, 0, -0.35] });
    b.build(m, g); deck.add(g); return anchor(g, 0, 0.018, -0.008);
  };
  const feet = [fit(0.255, -PI / 2 + 0.26), fit(-0.255, -PI / 2 - 0.10)], edge = anchor(deck, 0.135, 0.03, 0.06);
  return { root, tip, hands: null, feet, update(s) {
    deck.rotation.set(0, 0, s.lean * 0.10); deck.position.y = -s.squash + 0.003; tip.position.set(0, s.style * 0.34, 0); tip.rotation.set(0, s.style * 0.20, -s.style * 0.62);
  }, pose(s, local) { const p = sidePose(s, 0.16, local(edge), 1); p.toes = [V(-1, 0, 0.27), V(-1, 0, -0.10)]; return p; } };
}

/* ---------- snow tube ---------- */
function buildSled(m) {
  const root = new THREE.Group(), tip = new THREE.Group(), body = new THREE.Group(), k = new Kit(), RT = 0.43, r = 0.175; tip.add(body); root.add(tip); body.position.y = 0.165;
  const ring = surface((a, b) => { const u = a * PI * 2, v = b * PI * 2, seam = 0.006 * Math.abs(Math.sin(u * 8)) ** 8, R0 = r - seam + 0.004 * Math.sin(u * 16 + v * 2); return [Math.sin(u) * (RT + Math.cos(v) * R0), Math.sin(v) * R0 * 0.95, Math.cos(u) * (RT + Math.cos(v) * R0)]; }, 96, 28);
  k.add('tube', ring).add('trim', surface((a, b) => { const u = a * PI * 2, d = b * (RT - 0.02); return [Math.sin(u) * d, -0.075 + 0.015 * (1 - b), Math.cos(u) * d]; }, 40, 3)).add('base', surface((a, b) => { const u = a * PI * 2, d = b * (RT + 0.06); return [Math.sin(u) * d, -0.158 + 0.02 * b ** 4, Math.cos(u) * d]; }, 48, 4, true));
  for (const s of [1, -1]) k.add('black', pipe([[s * 0.475, 0.155, 0.17], [s * 0.500, 0.215, 0.13], [s * 0.500, 0.215, 0.03], [s * 0.475, 0.155, -0.01]], 0.0135, { bend: 0.035, seg: 10 })).add('grip', cyl(0.019, 0.085, 14), { p: [s * 0.500, 0.215, 0.08], r: [PI / 2, 0, 0] }).add('trim', slab(0.055, 0.010, 0.055, 0.003), { p: [s * 0.462, 0.166, 0.18] }).add('trim', slab(0.055, 0.010, 0.055, 0.003), { p: [s * 0.462, 0.166, -0.02] });
  k.add('black', cyl(0.018, 0.022, 14), { p: [0, 0.10, -0.56], r: [-1.0, 0, 0] }).add('chrome', cyl(0.010, 0.03, 10), { p: [0, 0.108, -0.572], r: [-1.0, 0, 0] });
  k.add('strap', pipe([[0.05, 0.02, 0.59], [0.12, -0.02, 0.80], [0, -0.05, 0.92], [-0.12, -0.02, 0.80], [-0.05, 0.02, 0.59]], 0.009, { bend: 0.09, seg: 7 }));
  k.build(m, body);
  const hands = [1, -1].map((s) => anchor(body, s * 0.500, 0.222, 0.08));
  return { root, tip, hands: null, feet: null, update(s) {
    const c = clamp(s.squash * 3.0, -0.2, 0.34) + Math.sin(s.time * 13) * 0.010 * clamp(s.speed / 20); body.scale.set(1 + c * 0.16, 1 - c, 1 + c * 0.16); body.position.y = 0.165 * (1 - c * 0.9); body.rotation.set(-s.style * 0.14, 0, s.lean * 0.25);
  }, pose(s, local) {
    const f = s.style, sway = s.lean * 0.18, kick = Math.sin(s.time * 7) * 0.03 * clamp(s.speed / 16), at = hands.map(local);
    return {
      hip: V(sway, mix(0.37, 0.72, f) - s.crouch * 0.03, mix(-0.14, -0.50, f)), chest: V(sway * 1.8 - s.steer * 0.05, mix(0.79, 0.86, f) - s.crouch * 0.10, mix(-0.24, -0.07, f)), facing: V(0, mix(0.1, -1, f), mix(1, 0.25, f)), look: V(s.steer * 0.45, -0.08, 1), hands: at,
      feetAt: [V(0.17, mix(0.50, 0.80, f) + kick, mix(0.66, -1.30, f)), V(-0.17, mix(0.47, 0.74, f) - kick, mix(0.66, -1.34, f))], soleUp: V(0, mix(0.35, 0.05, f), mix(-1, 1, f)), toes: [V(0.18, mix(1, -1, f), mix(0.35, 0.1, f)), V(-0.18, mix(1, -1, f), mix(0.35, 0.1, f))], knee: 0.55, elbow: 1.2, grips: true,
    };
  } };
}

/* ---------- snowbike ends: a steering ski and a driven track ---------- */
function buildFrontSki(m) {
  const g = new THREE.Group(), k = new Kit(), y = -0.338, s = new Kit(), ski = new THREE.Group(); ski.position.set(0, y, 0.05);
  buildSheet(s, { half: 0.64, waist: 0.098, tip: 0.122, nose: 0.190, tail: 0.030, thick: 0.020, top: 'ice', from: 0.66 }); s.add('steel', slab(0.014, 0.030, 0.62, 0.004), { p: [0, -0.008, -0.04] }); for (const x of [0.055, -0.055]) s.add('black', slab(0.016, 0.022, 0.70, 0.006), { p: [x, 0.030, -0.04] });
  s.add('black', pipe([[0.055, 0.03, 0.34], [0.045, 0.19, 0.56], [-0.045, 0.19, 0.56], [-0.055, 0.03, 0.34]], 0.011, { bend: 0.05, seg: 8 })); s.build(m, ski); g.add(ski);
  for (const x of [0.060, -0.060]) k.add('black', beam([x, 0.0, 0], [x * 0.8, y + 0.055, 0.03], 0.018, 0.070, 0.006)); k.add('alloy', slab(0.13, 0.055, 0.14, 0.012), { p: [0, y + 0.060, 0.03] }).add('chrome', cyl(0.011, 0.15, 10), { p: [0, y + 0.062, 0.03], r: [0, 0, PI / 2] }).add('chrome', cyl(0.013, 0.21, 10), { r: [0, 0, PI / 2] });
  k.build(m, g); g.userData.turn = () => {}; g.userData.ski = ski; return g;
}
function buildTrack(m) {
  const g = new THREE.Group(), k = new Kit(), A = { z: 0.34, y: -0.205 }, B = { z: -0.72, y: -0.205 }, r = 0.118, flat = A.z - B.z, loopLength = flat * 2 + 2 * PI * r;
  const along = (d, lift, out) => {     // once round the belt, starting along the ground
    d = ((d % loopLength) + loopLength) % loopLength; const R = r + lift;
    if (d < flat) return out.set(0, A.y - R, A.z - d, 0); d -= flat;
    if (d < PI * r) { const a = d / r; return out.set(0, B.y - Math.cos(a) * R, B.z - Math.sin(a) * R, a); } d -= PI * r;
    if (d < flat) return out.set(0, A.y + R, B.z + d, PI); d -= flat; const a = d / r; return out.set(0, A.y + Math.cos(a) * R, A.z + Math.sin(a) * R, PI + a);
  };
  const p = new THREE.Vector4(), belt = (lift, flip) => surface((s, t) => { along(s * loopLength, lift, p); return [(t - 0.5) * 0.30, p.y, p.z]; }, 120, 2, flip); k.add('rubber', belt(0.006, true)).add('rubber', belt(-0.008, false));
  for (const x of [0.095, -0.095]) { k.add('alloy', slab(0.022, 0.040, flat + 0.06, 0.008), { p: [x, A.y - r + 0.045, (A.z + B.z) / 2] }); k.add('ice', beam([x, -0.02, 0.02], [x, A.y - r + 0.06, A.z - 0.16], 0.018, 0.050, 0.006)).add('ice', beam([x, -0.02, 0.0], [x, B.y - r + 0.06, B.z + 0.24], 0.018, 0.050, 0.006)); }
  k.add('gold', cyl(0.024, 0.30, 16), { p: [0, -0.11, -0.16], r: [0.95, 0, 0] }); for (let i = 0; i < 8; i++) k.add('white', new THREE.TorusGeometry(0.034, 0.006, 6, 20), { p: [0, -0.165 + i * 0.016, -0.238 + i * 0.022], r: [0.95 - PI / 2, 0, 0] });
  // the tunnel: a folded guard over the belt, with a snow flap behind
  k.add('black', surface((s, t) => { const a = mix(-PI / 2, PI / 2, t), w = 0.185; return [Math.sin(a) * w, 0.035 + Math.cos(a) ** 0.35 * 0.035 - Math.abs(Math.sin(a)) ** 12 * 0.10, mix(0.40, -0.86, s)]; }, 14, 16, true)).add('black', surface((s, t) => { const a = mix(-PI / 2, PI / 2, t), w = 0.180; return [Math.sin(a) * w, 0.028 + Math.cos(a) ** 0.35 * 0.035 - Math.abs(Math.sin(a)) ** 12 * 0.10, mix(0.40, -0.86, s)]; }, 14, 16)).add('trim', slab(0.30, 0.20, 0.010, 0.004), { p: [0, -0.05, -0.90], r: [-0.45, 0, 0] });
  k.build(m, g, { ink: ['rubber', 'black'] });
  const wheels = []; for (const c of [A, B]) for (const x of [0.055, -0.055]) { const w = new THREE.Group(), q = new Kit(); q.add('black', cyl(r - 0.012, 0.026, 26), { r: [0, 0, PI / 2] }).add('alloy', cyl(0.040, 0.032, 18), { r: [0, 0, PI / 2] }); for (let i = 0; i < 6; i++) { const a = i * PI / 3; q.add('alloy', box(0.030, 0.050, 0.014), { p: [0, Math.cos(a) * 0.066, Math.sin(a) * 0.066], r: [a, 0, 0] }); } q.build(m, w, { ink: false }); w.position.set(x, c.y, c.z); g.add(w); wheels.push(w); }
  const LUGS = 34, lug = new THREE.InstancedMesh(slab(0.285, 0.038, 0.014, 0.004), m.rubber, LUGS), mat = new THREE.Matrix4(); lug.castShadow = true; lug.frustumCulled = false; g.add(lug);
  g.userData.turn = (angle) => { const d = angle * 0.12; for (const w of wheels) w.rotation.x = d / r; for (let i = 0; i < LUGS; i++) { along(i / LUGS * loopLength + d, 0.018, p); mat.makeRotationX(p.w).setPosition(0, p.y, p.z); lug.setMatrixAt(i, mat); } lug.instanceMatrix.needsUpdate = true; };
  g.userData.turn(0); return g;
}

/* ---------- motocross ---------- */
function buildMoto(m, sun, snow = false) {
  if (snow) m = { ...m, red: m.ice, white: m.black };
  const head = [0, 0.895, 0.475], axis = [0, 0.90, -0.43], pivot = [0, 0.43, -0.13], front = [0, 0.35, 0.80], rear = [0, 0.335, -0.68];
  const b = twoWheeler(m, {
    head, axis, pivot, front, rear, steerMax: 0.55,
    wheelF: snow ? buildFrontSki(m) : buildWheel(m, { r: 0.35, tyre: 0.078, hub: 0.030, knobs: 34, knob: 0.014, spokes: 32, rimColor: 'gold', disc: 0.125 }), wheelR: snow ? buildTrack(m) : buildWheel(m, { r: 0.335, tyre: 0.112, hub: 0.036, knobs: 30, knob: 0.018, spokes: 32, rimColor: 'gold', disc: 0.11, sprocket: 0.105 }),
    frame(k) {
      for (const s of [1, -1]) {
        k.add('alloy', pipe([[s * 0.035, 0.93, 0.43], [s * 0.115, 0.80, 0.18], [s * 0.115, 0.46, -0.14], [s * 0.10, 0.27, -0.10]], 0.024, { bend: 0.12 })).add('alloy', pipe([[s * 0.03, 0.86, 0.47], [s * 0.07, 0.34, 0.30], [s * 0.10, 0.25, 0.10], [s * 0.10, 0.26, -0.12]], 0.019, { bend: 0.08 })).add('alloy', pipe([[s * 0.085, 0.76, -0.05], [s * 0.075, 0.90, -0.62]], 0.012));
        // shrouds: a folded fairing each side of the tank
        k.add('red', surface((u, v) => { const z = mix(0.60, 0.02, u), y = mix(0.97 - u * 0.05, 0.56 + u * 0.22, v); return [s * (0.10 + 0.085 * Math.sin(Math.min(1, u * 1.5) * PI * 0.55) * (1 - v * 0.55) + 0.02 * smooth(0.45, 0.5, v)), y, z + v * 0.06]; }, 12, 10, s > 0));
        k.add('red', surface((u, v) => { const z = mix(0.60, 0.02, u), y = mix(0.97 - u * 0.05, 0.56 + u * 0.22, v); return [s * (0.085 + 0.085 * Math.sin(Math.min(1, u * 1.5) * PI * 0.55) * (1 - v * 0.55)), y, z + v * 0.06]; }, 12, 10, s < 0));
        k.add('white', slab(0.016, 0.20, 0.30, 0.02), { p: [s * 0.135, 0.745, -0.40], r: [0.18, s * 0.06, 0] }).add('black', slab(0.03, 0.27, 0.14, 0.01), { p: [s * 0.095, 0.68, 0.335], r: [-0.1, 0, 0] });
        for (let i = 0; i < 7; i++) k.add('trim', slab(0.034, 0.006, 0.135, 0.002), { p: [s * 0.096, 0.575 + i * 0.034, 0.335], r: [-0.1, 0, 0] });
        k.add('steel', slab(0.085, 0.014, 0.062, 0.005), { p: [s * 0.205, 0.335, -0.155] }); for (let i = 0; i < 5; i++) k.add('steel', box(0.008, 0.014, 0.060), { p: [s * (0.172 + i * 0.016), 0.346, -0.155] });
      }
      k.add('red', slab(0.19, 0.16, 0.34, 0.06), { p: [0, 0.895, 0.235], r: [0.10, 0, 0] }).add('black', cyl(0.035, 0.03, 18), { p: [0, 0.985, 0.26] });
      k.add('seat', surface((u, v) => { const z = mix(0.16, -0.72, u), a = (v - 0.5) * PI, w = mix(0.065, 0.085, smooth(0, 0.3, u)); return [Math.sin(a) * w, 0.945 - 0.035 * Math.sin(u * PI) + 0.03 * u + Math.cos(a) * 0.035, z]; }, 18, 10, true)).add('seat', slab(0.15, 0.06, 0.80, 0.02), { p: [0, 0.915, -0.28], r: [-0.03, 0, 0] });
      k.add('red', surface((u, v) => { const z = mix(-0.42, -1.02, u), w = mix(0.105, 0.062, u); return [(v - 0.5) * 2 * w, 0.90 + u * 0.115 - Math.abs(v - 0.5) ** 2 * 0.16, z]; }, 12, 8, true)).add('red', surface((u, v) => { const z = mix(-0.42, -1.02, u), w = mix(0.105, 0.062, u); return [(v - 0.5) * 2 * w, 0.888 + u * 0.115 - Math.abs(v - 0.5) ** 2 * 0.16, z]; }, 12, 8));
      /* engine: crankcase, finned barrel, head, covers, exhaust */
      k.add('black', slab(0.22, 0.22, 0.34, 0.05), { p: [0, 0.38, 0.05] }).add('alloy', cyl(0.085, 0.255, 28), { p: [0, 0.37, 0.12], r: [0, 0, PI / 2] }).add('alloy', cyl(0.062, 0.25, 24), { p: [0, 0.40, -0.06], r: [0, 0, PI / 2] });
      for (let i = 0; i < 6; i++) k.add('steel', cyl(0.070 - Math.abs(i - 2.5) * 0.002, 0.009, 24), { p: [0, 0.515 + i * 0.022, 0.125 + i * 0.004], r: [0.16, 0, 0] }); k.add('black', slab(0.13, 0.085, 0.15, 0.02), { p: [0, 0.685, 0.155], r: [0.16, 0, 0] }).add('red', slab(0.08, 0.02, 0.10, 0.006), { p: [0, 0.732, 0.16], r: [0.16, 0, 0] });
      k.add('chrome', pipe([[-0.02, 0.64, 0.24], [-0.05, 0.58, 0.33], [-0.135, 0.44, 0.26], [-0.150, 0.50, 0.02], [-0.135, 0.66, -0.16]], 0.021, { bend: 0.09, seg: 12 })).add('alloy', cyl(0.048, 0.40, 24, 0.043), { p: [-0.150, 0.775, -0.43], r: [-PI / 2 - 0.30, 0, 0], s: [0.85, 1, 1.1] }).add('black', cyl(0.045, 0.04, 20), { p: [-0.150, 0.838, -0.632], r: [-PI / 2 - 0.30, 0, 0] });
      k.add('gold', cyl(0.030, 0.26, 18), { p: [0, 0.60, -0.175], r: [-0.25, 0, 0] }); for (let i = 0; i < 9; i++) k.add('white', new THREE.TorusGeometry(0.040, 0.0065, 6, 22), { p: [0, 0.50 + i * 0.021, -0.15 - i * 0.0054], r: [PI / 2 - 0.25, 0, 0] });
      k.add('steel', pipe([[-0.075, 0.455, -0.10], [-0.085, 0.445, -0.66]], 0.007, { seg: 5 })).add('steel', pipe([[-0.075, 0.345, -0.10], [-0.085, 0.232, -0.66]], 0.007, { seg: 5 }));
    },
    bars(k) {
      for (const x of [0.098, -0.098]) k.add('gold', pipe([[x, -0.30, 0.19], [x, 0.10, -0.002]], 0.027, { seg: 14 }));
      for (const y of [0.075, -0.075]) k.add('black', slab(0.27, 0.036, 0.085, 0.012), { p: [0, y, 0.018 - y * 0.47], r: [-0.44, 0, 0] });
      k.add('black', pipe([[0.41, 0.235, -0.115], [0.20, 0.225, -0.075], [0.10, 0.145, -0.035], [-0.10, 0.145, -0.035], [-0.20, 0.225, -0.075], [-0.41, 0.235, -0.115]], 0.0145, { bend: 0.06 })).add('trim', cyl(0.028, 0.17, 16), { p: [0, 0.225, -0.072], r: [0, 0, PI / 2] });
      for (const s of [1, -1]) k.add('grip', cyl(0.020, 0.13, 14), { p: [s * 0.345, 0.233, -0.103], r: [0, s * 0.18, PI / 2 + s * 0.04] }).add('steel', pipe([[s * 0.245, 0.222, -0.06], [s * 0.26, 0.212, -0.018], [s * 0.37, 0.216, -0.035]], 0.006, { bend: 0.02, seg: 6 })).add('red', slab(0.11, 0.095, 0.03, 0.014), { p: [s * 0.365, 0.245, -0.035], r: [-0.2, s * 0.25, 0] });
      k.add('white', slab(0.20, 0.21, 0.022, 0.03), { p: [0, 0.115, 0.085], r: [-0.42, 0, 0] });
      k.add('red', surface((u, v) => { const z = mix(-0.04, 0.56, u), w = mix(0.07, 0.085, Math.sin(u * PI)) * (1 - 0.45 * smooth(0.7, 1, u)); return [(v - 0.5) * 2 * w, -0.055 + 0.075 * Math.sin(u * 2.1) - Math.abs(v - 0.5) ** 2 * 0.15, z]; }, 14, 8)).add('red', surface((u, v) => { const z = mix(-0.04, 0.56, u), w = mix(0.07, 0.085, Math.sin(u * PI)) * (1 - 0.45 * smooth(0.7, 1, u)); return [(v - 0.5) * 2 * w, -0.067 + 0.075 * Math.sin(u * 2.1) - Math.abs(v - 0.5) ** 2 * 0.15, z]; }, 14, 8, true));
    },
    lowers(k) { const f = V(...front).sub(V(...head)); for (const x of [0.098, -0.098]) k.add('chrome', pipe([[x, -0.24, 0.16], [x, f.y, f.z - 0.02]], 0.0215, { seg: 14 })).add('black', slab(0.04, 0.075, 0.07, 0.014), { p: [x, f.y, f.z - 0.01] }).add('white', slab(0.014, 0.25, 0.07, 0.008), { p: [x * 1.28, f.y + 0.17, f.z - 0.055], r: [-0.44, 0, 0] }); k.add('chrome', cyl(0.012, 0.21, 10), { p: [0, f.y, f.z], r: [0, 0, PI / 2] }); },
    swing(k) { const r = V(...rear).sub(V(...pivot)); for (const x of [0.098, -0.098]) k.add('alloy', beam([x * 0.85, 0, 0], [x, r.y, r.z - 0.04], 0.034, 0.062, 0.010)); k.add('alloy', slab(0.19, 0.06, 0.08, 0.014), { p: [0, -0.01, -0.10] }).add('chrome', cyl(0.012, 0.23, 10), { p: [0, r.y, r.z], r: [0, 0, PI / 2] }); },
  });
  const plate = numberPlate(m, 0.19, 0.19, snow ? '48' : '27', '#f4f7fa', sun); fix(plate(), b.steer, [0, 0.118, 0.0985], [-0.42, 0, 0]);
  for (const s of [1, -1]) fix(plate(0.25, 0.155), b.sprung, [s * 0.1475, 0.752, -0.405], [0, s * (PI / 2 + 0.06 * 0), 0]);
  /* radiators, hoses, skid plate, brake and gear levers, chain guide, side stand */
  const extra = new Kit(); for (const s of [1, -1]) { extra.add('alloy', slab(0.036, 0.25, 0.115, 0.010), { p: [s * 0.115, 0.690, 0.345], r: [-0.1, 0, 0] }).add('trim', pipe([[s * 0.11, 0.80, 0.30], [s * 0.07, 0.78, 0.24], [s * 0.05, 0.70, 0.20]], 0.012, { bend: 0.04, seg: 8 })); for (let i = 0; i < 3; i++) extra.add('chrome', cyl(0.007, 0.010, 8), { p: [s * 0.172, 0.86 - i * 0.07, 0.42 - i * 0.05], r: [0, 0, PI / 2] }); }
  extra.add('alloy', surface((u, v) => { const a = mix(-0.2, 1.5, u); return [(v - 0.5) * 0.20, 0.285 - Math.cos(a) * 0.055, 0.04 + Math.sin(a) * 0.30]; }, 12, 4, true)).add('steel', pipe([[-0.15, 0.335, -0.10], [-0.165, 0.33, 0.02], [-0.16, 0.36, 0.09]], 0.008, { bend: 0.02, seg: 6 })).add('steel', pipe([[0.15, 0.33, -0.12], [0.165, 0.315, 0.0], [0.16, 0.33, 0.06]], 0.008, { bend: 0.02, seg: 6 })).add('black', slab(0.030, 0.07, 0.09, 0.008), { p: [-0.083, 0.300, -0.53] }); extra.build(m, b.sprung);
  const hands = [1, -1].map((s) => anchor(b.steer, s * 0.345, 0.233, -0.103)), feet = [1, -1].map((s) => anchor(b.sprung, s * 0.205, 0.352, -0.165));
  return { ...b, hands, feet, update(s) { b.suspend(s.squash, s.steer, s.roll); b.tip.rotation.set(0, s.style * 0.85, s.style * 1.05); b.tip.position.set(-s.style * 0.10, 0.55, 0); },
    pose(s) { const c = s.crouch; return { hip: V(-s.steer * 0.06, 1.13 - c * 0.14 - s.squash * 0.55, -0.26 - c * 0.14), chest: V(s.steer * 0.06, 1.50 - c * 0.22 - s.squash * 0.4, 0.10), look: V(s.steer * 0.45, -0.10, 1), knee: 0.30, elbow: 1.35 }; } };
}

/* ---------- dirt scooter ---------- */
function buildScooter(m) {
  const root = new THREE.Group(), tip = new THREE.Group(), body = new THREE.Group(), steer = new THREE.Group(), deck = new THREE.Group();
  const head = V(0, 0.235, 0.345), A = V(0, 0.985, -0.17).normalize(); tip.position.set(0, 0.5, 0); body.position.set(0, -0.5, 0); tip.add(body); root.add(tip); steer.position.copy(head); deck.position.copy(head); body.add(steer, deck);
  const wheel = () => buildWheel(m, { r: 0.112, tyre: 0.052, hub: 0.017, knobs: 26, knob: 0.005, rimColor: 'teal', solid: true });
  const wf = wheel(), wr = wheel(); wf.position.set(0, 0.112 - head.y, 0.42 - head.z); wr.position.set(0, 0.112 - head.y, -0.38 - head.z); steer.add(wf); deck.add(wr);
  const k = new Kit(), y = -head.y, z = -head.z;
  k.add('violet', slab(0.135, 0.030, 0.56, 0.012), { p: [0, y + 0.125, z - 0.015] }).add('grip', slab(0.122, 0.004, 0.53, 0.0015), { p: [0, y + 0.1425, z - 0.015] });
  k.add('violet', beam([0, y + 0.125, z + 0.24], [0, 0.01, -0.005], 0.062, 0.050, 0.012)).add('violet', cyl(0.027, 0.11, 20), { p: [0, 0.005, 0], r: [-0.17, 0, 0] });
  for (const s of [1, -1]) k.add('violet', slab(0.014, 0.046, 0.20, 0.006), { p: [s * 0.045, y + 0.120, z - 0.345] }).add('chrome', cyl(0.011, 0.012, 6), { p: [s * 0.056, y + 0.112, z - 0.38], r: [0, 0, PI / 2] });
  k.add('steel', surface((u, v) => { const a = mix(0.7, 2.3, u), r = 0.128; return [(v - 0.5) * 0.062, y + 0.112 + Math.sin(a) * r, z - 0.38 + Math.cos(a) * r]; }, 10, 3, true)).add('steel', surface((u, v) => { const a = mix(0.7, 2.3, u), r = 0.125; return [(v - 0.5) * 0.062, y + 0.112 + Math.sin(a) * r, z - 0.38 + Math.cos(a) * r]; }, 10, 3));
  for (const s of [1, -1]) k.add('chrome', pipe([[s * 0.085, y + 0.085, z - 0.335], [s * 0.085, y + 0.085, z - 0.425]], 0.014));   // stunt pegs
  k.build(m, deck);
  const h = new Kit(), at = (d, x = 0, f = 0) => [x, A.y * d, A.z * d + f];
  h.add('teal', pipe([at(-0.06), at(0.14)], 0.019)).add('chrome', pipe([at(0.12), at(0.70)], 0.0175, { seg: 14 })).add('teal', slab(0.055, 0.075, 0.06, 0.01), { p: at(0.15), r: [-0.17, 0, 0] });
  for (const d of [0.135, 0.165]) for (const s of [1, -1]) h.add('steel', cyl(0.006, 0.012, 6), { p: at(d, s * 0.018, 0.032), r: [PI / 2, 0, 0] });
  h.add('chrome', pipe([at(0.70, 0.29, -0.012), at(0.70, 0, 0), at(0.70, -0.29, -0.012)], 0.0165, { bend: 0.03 })).add('chrome', pipe([at(0.50), at(0.69, 0.12)], 0.010)).add('chrome', pipe([at(0.50), at(0.69, -0.12)], 0.010));
  for (const s of [1, -1]) h.add('grip', cyl(0.0205, 0.135, 14), { p: at(0.70, s * 0.225, -0.010), r: [0, 0, PI / 2] }).add('teal', cyl(0.027, 0.010, 14), { p: at(0.70, s * 0.298, -0.012), r: [0, 0, PI / 2] });
  for (const s of [1, -1]) h.add('teal', beam([s * 0.040, -0.035, 0.022], [s * 0.044, 0.112 - head.y, 0.42 - head.z], 0.013, 0.036, 0.004)).add('chrome', cyl(0.010, 0.012, 6), { p: [s * 0.054, 0.112 - head.y, 0.42 - head.z], r: [0, 0, PI / 2] });
  h.add('teal', slab(0.10, 0.028, 0.055, 0.008), { p: [0, -0.036, 0.02] }); h.build(m, steer);
  const hands = [1, -1].map((s) => anchor(steer, s * 0.225, A.y * 0.70, A.z * 0.70 - 0.010)), feet = [anchor(body, 0.022, 0.146, 0.10), anchor(body, -0.022, 0.146, -0.155)];
  return { root, tip, hands, feet, update(s) {
    body.position.y = -0.5 - s.squash; steer.quaternion.setFromAxisAngle(A, s.steer * 0.6); deck.quaternion.setFromAxisAngle(A, s.whip); wf.rotation.x = wr.rotation.x = s.roll;
    const lift = s.style * 0.20; feet[0].position.y = 0.146 + lift; feet[1].position.y = 0.146 + lift * 1.15; feet[0].position.z = 0.10 - lift * 0.3; tip.rotation.z = s.style * 0.12;
  }, pose(s) { const c = s.crouch; return { hip: V(-s.steer * 0.04, 0.99 - c * 0.24 - s.squash, -0.13 - c * 0.14), chest: V(s.steer * 0.05, 1.42 - c * 0.28 - s.squash, 0.05), look: V(s.steer * 0.45, -0.08, 1), knee: 0.30, elbow: 1.05, toes: [V(0.15, 0, 1), V(-0.55, 0, 0.85)] }; } };
}

/* ---------- skateboard with air tyres ---------- */
function buildBoard(m) {
  const root = new THREE.Group(), tip = new THREE.Group(), deck = new THREE.Group(), L = 0.52; tip.add(deck); root.add(tip);
  const outline = (u) => { const t = Math.abs(u); return 0.128 * (1 - 0.10 * (1 - t * t)) * Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.80) / 0.20) ** 2.2)); }, curve = (u) => 0.172 + 0.085 * smooth(0.66, 1, Math.abs(u)) * Math.abs(u) + 0.006 * (1 - u * u);
  const sheet = (off, flip, inset = 1) => surface((s, t) => { const u = mix(-0.998, 0.998, s), w = outline(u) * inset; return [(t - 0.5) * 2 * w, curve(u) + off + 0.008 * ((t - 0.5) * 2) ** 2, u * L]; }, 46, 8, flip);
  const k = new Kit(); k.add('grip', sheet(0.0068, false, 0.975)).add('lime', sheet(-0.0065, true));
  for (const s of [1, -1]) k.add('steel', surface((a, t) => { const u = mix(-0.998, 0.998, a); return [s * outline(u), curve(u) + 0.008 + mix(-0.0068, 0.0068, t), u * L]; }, 46, 1, s > 0));   // metal edge, for ice
  for (const s of [1, -1]) for (let i = 0; i < 4; i++) k.add('chrome', cyl(0.0055, 0.006, 8), { p: [(i % 2 ? 1 : -1) * 0.024, curve(0.395 / L) + 0.012, s * 0.395 + (i < 2 ? 1 : -1) * 0.028] });
  k.build(m, deck);
  const wheels = [], trucks = [1, -1].map((s) => {
    const g = new THREE.Group(), q = new Kit(); g.position.set(0, 0, s * 0.395);
    q.add('alloy', slab(0.065, 0.024, 0.085, 0.008), { p: [0, 0.158, 0] }).add('alloy', slab(0.30, 0.030, 0.034, 0.010), { p: [0, 0.102, 0] }).add('alloy', slab(0.055, 0.055, 0.05, 0.014), { p: [0, 0.128, 0] }).add('chrome', cyl(0.007, 0.43, 10), { p: [0, 0.10, 0], r: [0, 0, PI / 2] });
    for (const x of [0.045, -0.045]) { q.add('red', cyl(0.015, 0.032, 14), { p: [x, 0.134, 0] }); for (let i = 0; i < 4; i++) q.add('steel', new THREE.TorusGeometry(0.018, 0.003, 5, 16), { p: [x, 0.122 + i * 0.008, 0], r: [PI / 2, 0, 0] }); }
    q.build(m, g); for (const x of [0.185, -0.185]) { const w = buildWheel(m, { r: 0.10, tyre: 0.060, hub: 0.016, knobs: 22, knob: 0.005, rimColor: 'black', solid: true }); w.position.set(x, 0.10, 0); g.add(w); wheels.push(w); }
    root.add(g); tip.add(g); return g;
  });
  const feet = [anchor(deck, 0, curve(0.41) + 0.010, 0.215), anchor(deck, 0, curve(0.41) + 0.010, -0.235)], edge = anchor(deck, -0.10, 0.19, 0.02);
  return { root, tip, hands: null, feet, update(s) {
    deck.rotation.z = -s.lean * 0.24; trucks.forEach((g, i) => { g.rotation.y = s.lean * (i ? 0.22 : -0.22) * -1; }); wheels.forEach((w) => { w.rotation.x = s.roll; }); deck.position.y = -s.squash;
    tip.position.y = s.style * 0.26; tip.rotation.set(0, 0, s.style * 0.35);
  }, pose(s, local) { return sidePose(s, 0, local(edge), 0); } };
}

/* ---------- paraglider ---------- */
function buildChute(m, sun, time, { size = 1, squeeze = 1, hues = [[1.0, 0.24, 0.02], [0.97, 0.97, 0.99], [0.02, 0.26, 0.85]], skis = false } = {}) {
  const root = new THREE.Group(), tip = new THREE.Group(), wing = new THREE.Group(); root.add(tip); wing.position.set(0, 1.28, -0.02); root.add(wing);
  const RIBS = 30, span = (a) => V(Math.sin(a * 0.86) * 5.3, Math.cos(a * 0.86) * 5.3 + 0.9, 0), chord = (a) => 2.25 * (1 - 0.62 * Math.abs(a) ** 3.2);
  const foil = (a, t) => {       // t: 0 trailing edge, over the top to 0.5 nose, back underneath to 1
    const c = chord(a), top = t <= 0.5, x = top ? 1 - t * 2 : (t - 0.5) * 2, k = Math.max(0, x), th = 0.16 * (1.48 * Math.sqrt(k) - 0.63 * k - 1.76 * k * k + 1.42 * k ** 3 - 0.51 * k ** 4);
    const puff = Math.abs(Math.sin((a + 1) * RIBS / 2 * PI)) ** 0.6, up = V(Math.sin(a * 0.86), Math.cos(a * 0.86), 0), p = span(a);
    return p.addScaledVector(up, (top ? th * (0.86 + 0.16 * puff) : -th * 0.42 * (0.8 + 0.25 * puff)) * c).add(V(0, 0, (0.34 - x) * c - 0.10 * Math.abs(a) ** 2)).toArray();
  };
  const geo = surface((s, t) => foil(s * 2 - 1, t), RIBS * 5, 26), pos = geo.attributes.position, uv = new Float32Array(pos.count * 2), col = new Float32Array(pos.count * 3), hue = hues.map((c) => new THREE.Color().setRGB(...c));
  for (let i = 0; i < pos.count; i++) {
    const a = Math.floor(i / 27) / (RIBS * 5) * 2 - 1, t = (i % 27) / 26, band = Math.abs(a) + (t < 0.5 ? 0.10 * (1 - t * 2) : 0), c = band < 0.16 ? hue[1] : band < 0.60 ? hue[0] : band < 0.70 ? hue[1] : hue[2];
    uv.set([a * 9, t * 5], i * 2); col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const cloth = new THREE.MeshPhysicalMaterial({ ...createPBRSet('ripstop', { repeat: 1 }), vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide, sheen: 0.4, sheenRoughness: 0.5 });
  const flap = { value: 0 };
  cloth.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time; shader.uniforms.uFlap = flap;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n uniform float uTime, uFlap;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n float back = smoothstep(0.2, -1.5, position.z); transformed += normal * (sin(uTime * 23.0 + position.x * 5.0 + position.z * 7.0) * 0.020 + sin(uTime * 11.0 + position.x * 2.0) * 0.022) * (0.25 + uFlap) * back;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * (gl_FrontFacing ? 0.03 : 0.16);');   // sun glowing through the cloth
  };
  cloth.customProgramCacheKey = () => 'peakshift-canopy'; sunlit(cloth, sun);
  look(cloth, 0.55, 0.25); const canopy = new THREE.Mesh(geo, cloth); canopy.castShadow = true; wing.add(canopy);                 // no ink hull: the cloth flutters in the shader and would pull away from it
  const pts = [], from = (s) => V(s * 0.21, 0.02, 0);
  for (let i = 0; i <= 14; i++) {
    const a = mix(-0.94, 0.94, i / 14), s = Math.sign(a || 1);
    for (const x of [0.66, 0.80, 0.93]) { const end = V(...foil(a, x)), knot = from(s).lerp(V(...foil(Math.round(a * 3.5) / 3.5 * 0.9, 0.80)), 0.62); pts.push(...from(s).toArray(), ...knot.toArray(), ...knot.toArray(), ...end.toArray()); }
  }
  const lineGeo = new THREE.BufferGeometry(); lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  wing.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x3a4450, transparent: true, opacity: 0.75 })));
  const k = new Kit();       // seat and risers
  k.add('pack', slab(0.40, 0.10, 0.44, 0.045), { p: [0, 0.72, 0.02], r: [-0.18, 0, 0] }).add('pack', slab(0.38, 0.52, 0.11, 0.045), { p: [0, 0.96, -0.24], r: [-0.28, 0, 0] });
  for (const s of [1, -1]) k.add('trim', beam([s * 0.20, 0.74, 0.10], [s * 0.21, 1.28, -0.02], 0.035, 0.010, 0.003)).add('trim', beam([s * 0.20, 0.90, -0.20], [s * 0.21, 1.28, -0.02], 0.035, 0.010, 0.003)).add('chrome', new THREE.TorusGeometry(0.026, 0.006, 8, 18), { p: [s * 0.21, 1.29, -0.02], r: [0, PI / 2, 0] });
  k.build(m, tip); const shoes = skis ? [0, 1].map(() => { const g = buildSki(m, true); root.add(g); return g; }) : [], X = V(0, 0, 0), Yv = V(0, 0, 0), Zv = V(0, 0, 0), M = new THREE.Matrix4();
  return { root, tip, hands: null, feet: null, update(s) {
    const o = s.open; wing.scale.set((0.12 + 0.88 * smooth(0.25, 1, o)) * size, (0.15 + 0.85 * smooth(0, 0.6, o)) * size, (0.15 + 0.85 * smooth(0.15, 0.8, o)) * size * squeeze);
    wing.rotation.set(s.surge, 0, s.sway); flap.value = (1 - o) * 4 + Math.abs(s.steer) * 0.4 + s.speed * 0.02;
  }, pose(s) {
    const legs = smooth(0.25, 0.9, s.flare), pull = (k) => 1.78 - s.flare * 0.72 - Math.max(0, k) * 0.42, run = Math.sin(s.time * 9) * 0.05 * legs;
    if (skis) return { hip: V(0, 0.90, -0.14), chest: V(-s.steer * 0.08, 1.33, -0.06 + legs * 0.06 + s.surge * 0.3), look: V(s.steer * 0.55, -0.24, 1), hands: [V(0.25, pull(-s.steer), 0.10), V(-0.25, pull(s.steer), 0.10)], feetAt: [V(0.13 - s.steer * 0.10, 0.09 + run, 0.14), V(-0.13 - s.steer * 0.10, 0.09 - run, 0.06)], knee: 0.12, elbow: 0.9, toes: [V(0, 0.22 - legs * 0.2, 1), V(0, 0.16 - legs * 0.15, 1)], soleUp: V(0, 1, -0.18 + legs * 0.16) };
    return { hip: V(0, 0.84, -0.06), chest: V(-s.steer * 0.05, 1.24, -0.20 + legs * 0.14), look: V(s.steer * 0.55, -0.22, 1), hands: [V(0.27, pull(-s.steer), 0.05), V(-0.27, pull(s.steer), 0.05)],
      feetAt: [V(0.11, mix(0.50, 0.03, legs) + run, mix(0.70, 0.16, legs)), V(-0.11, mix(0.50, 0.03, legs) - run, mix(0.70, 0.10, legs))], knee: 0.1, elbow: 0.9, toes: [V(0, mix(0.55, 0, legs), 1), V(0, mix(0.55, 0, legs), 1)] };
  }, follow(p) {
    shoes.forEach((g, i) => { Yv.copy(p.soleUp).normalize(); Zv.copy(p.toe[i]).addScaledVector(Yv, -p.toe[i].dot(Yv)).normalize(); X.crossVectors(Yv, Zv); g.quaternion.setFromRotationMatrix(M.makeBasis(X, Yv, Zv)); g.position.copy(p.feet[i]).addScaledVector(Yv, -0.036); });
  } };
}

/* ---------- the whole set, with one rider who moves between them ---------- */
export function createVehicles(sun, time, ground) {
  const m = createMaterials(sun), root = new THREE.Group(); root.name = 'player';
  const rides = {
    ski: buildSkis(m), snowboard: buildSnowboard(m), sled: buildSled(m), snowbike: buildMoto(m, sun, true), moto: buildMoto(m, sun), bike: buildBike(m, sun), scooter: buildScooter(m), board: buildBoard(m),
    speed: buildChute(m, sun, time, { size: 0.64, squeeze: 1.12, hues: [[0.02, 0.62, 0.78], [1.0, 0.78, 0.05], [0.95, 0.06, 0.30]], skis: true }), chute: buildChute(m, sun, time),
  };
  const rider = createRider(m); root.add(rider.group);
  for (const id of ORDER) { rides[id].root.visible = false; root.add(rides[id].root); }
  const tmp = V(0, 0, 0), local = (o) => root.worldToLocal(o.getWorldPosition(tmp)).clone();
  let current = 'bike', last = null, absorb = 0, absorbV = 0, sway = 0, bailing = false, shift = 1, pose = null;
  const UP = V(0, 1, 0), easeBack = (t) => 1 + 2.1 * (t - 1) ** 3 + 1.1 * (t - 1) ** 2;
  const doll = createRagdoll(ground), fallen = { hip: V(0, 0, 0), chest: V(0, 0, 0), facing: V(0, 0, 1), look: V(0, 0, 1), hands: [V(0, 0, 0), V(0, 0, 0)], feet: [V(0, 0, 0), V(0, 0, 0)], toe: [V(0, 0, 1), V(0, 0, 1)], soleUp: V(0, 1, 0), upright: V(0, 1, 0), knee: 0.5, elbow: 0.9, bar: null }, flip = new THREE.Quaternion();
  let drawn = null; const wear = () => rider.wear(!!SPECS[current].snow || current === 'chute');
  const draw = (p) => { drawn = p; rider.pose(p); };
  const VECS = ['hip', 'chest', 'facing', 'look', 'soleUp', 'upright'], PAIRS = ['hands', 'feet', 'toe'], again = { hip: V(0, 0, 0), chest: V(0, 0, 0), facing: V(0, 0, 0), look: V(0, 0, 0), soleUp: V(0, 0, 0), upright: V(0, 0, 0), hands: [V(0, 0, 0), V(0, 0, 0)], feet: [V(0, 0, 0), V(0, 0, 0)], toe: [V(0, 0, 0), V(0, 0, 0)], bar: null, grip: V(0, 0, 0), knee: 0, elbow: 0 };
  const world = (p) => root.localToWorld(p.clone());
  return {
    root, rides, rider, materials: m,
    get bailing() { return bailing; }, get fallenAt() { return doll.hip; },
    /** The rider lets go: from here the body falls on its own while the ride tumbles away. */
    bail(velocity, whirl) {
      if (!pose) return; root.updateMatrixWorld(true); bailing = true;
      const across = V(0, 0, 0).subVectors(pose.hands[0], pose.hands[1]).setY(0); if (across.lengthSq() < 0.01) across.set(1, 0, 0); across.normalize().multiplyScalar(0.19);
      doll.start([pose.hip, pose.chest.clone().add(across), pose.chest.clone().sub(across), pose.hands[0], pose.hands[1], pose.feet[0], pose.feet[1]].map(world), velocity, whirl);
    },
    regroup() { bailing = false; pose = null; absorb = absorbV = sway = 0; },
    get current() { return current; },
    show(id) { if (id === current && rides[id].root.visible) return; last = rides[current].root.visible ? current : null; current = id; shift = 0; wear(); for (const k of ORDER) rides[k].root.visible = k === id || k === last; },
    /** Writes the rider's drawn pose into 42 numbers, for the fall replay. */
    capture(out) {
      if (!drawn) return false; let i = 0; for (const k of VECS) { drawn[k].toArray(out, i); i += 3; } for (const k of PAIRS) for (const v of drawn[k]) { v.toArray(out, i); i += 3; }
      if (drawn.bar) drawn.bar.toArray(out, i); else out.fill(0, i, i + 3); out[i + 3] = drawn.knee; out[i + 4] = drawn.elbow; return true;
    },
    /** Shows a recorded moment exactly as it was. */
    present(id, s, a) {
      if (id !== current) { current = id; wear(); } last = null; shift = 1; for (const k of ORDER) { const o = rides[k].root; o.visible = k === id; o.scale.setScalar(1); o.position.y = 0; }
      let i = 0; for (const k of VECS) { again[k].fromArray(a, i); i += 3; } for (const k of PAIRS) for (const v of again[k]) { v.fromArray(a, i); i += 3; }
      again.grip.fromArray(a, i); again.bar = again.grip.lengthSq() > 0.5 ? again.grip.normalize() : null; again.knee = a[i + 3]; again.elbow = a[i + 4];
      rides[id].update(s); rides[id].follow?.(again, s); rider.pose(again);
    },
    /** s: steer, lean, squash, roll, crank, style, whip, crouch, open, surge, sway, flare, speed, time, jolt (landing speed this frame), tuck and airy (0..1) */
    update(dt, s) {
      shift = Math.min(1, shift + dt * 3.4);
      const r = rides[current], grow = Math.max(0.02, easeBack(shift));
      r.root.scale.setScalar(grow);
      if (last) { const k = Math.max(0.001, 1 - shift * 2.2); rides[last].root.scale.setScalar(k); rides[last].root.position.y = (1 - k) * 0.5; if (shift > 0.45) { rides[last].root.visible = false; rides[last].root.scale.setScalar(1); rides[last].root.position.y = 0; last = null; } }
      r.update(s); root.updateMatrixWorld(true);
      if (bailing) {
        doll.update(dt); doll.read(fallen); flip.copy(root.quaternion).invert();
        for (const p of [fallen.hip, fallen.chest, ...fallen.hands, ...fallen.feet]) root.worldToLocal(p);
        for (const d of [fallen.facing, fallen.look, fallen.soleUp, fallen.upright, ...fallen.toe]) d.applyQuaternion(flip);
        draw(fallen); return;
      }
      /* the body is a damped spring: landings push it down, lips let it float up, turns carry it across */
      absorbV += (-absorb * 130 - absorbV * 15) * dt + s.jolt * 0.34; absorb = clamp(absorb + absorbV * dt, -0.05, 0.26); sway += (s.lean * clamp(s.speed / 14) - sway) * (1 - Math.exp(-dt * 7));
      const p = r.pose(s, local), flying = isWing(current), drop = flying ? 0 : absorb, tuck = flying ? 0 : s.tuck, give = flying ? 0 : 1;
      p.hip.y -= drop * 0.85 + tuck * 0.13; p.hip.z -= drop * 0.30 - tuck * 0.06; p.chest.y -= drop * 1.05 + tuck * 0.24; p.chest.z += drop * 0.10 + tuck * 0.05;
      p.hip.x -= sway * 0.085 * give; p.chest.x += sway * 0.030 * give; p.knee += drop * 2.2 + Math.abs(sway) * 0.25 * give; p.elbow += drop * 1.6;
      const free = !r.hands && !flying && !p.grips; if (free) p.hands.forEach((h, i) => { const k = i ? -1 : 1; h.y += drop * 0.55 + s.airy * 0.20 - sway * k * 0.10; h.z += k * s.airy * 0.05; });
      const bar = r.hands ? local(r.hands[0]).sub(local(r.hands[1])).normalize() : flying ? V(1, 0, 0) : null;
      const want = {
        hip: p.hip, chest: p.chest, facing: p.facing || V(0, 0, 1), look: p.look, hands: p.hands || r.hands.map(local), feet: p.feetAt || r.feet.map(local),
        toe: p.toes || [V(0.12, 0, 1), V(-0.12, 0, 1)], knee: p.knee, elbow: p.elbow, soleUp: p.soleUp || V(0, 1, 0),
      };
      // the body flows from one riding position to the next
      const k = pose ? 1 - Math.exp(-dt * mix(9, 60, smooth(0.5, 1, shift))) : 1;
      if (!pose) pose = want;
      else {
        for (const f of ['hip', 'chest', 'facing', 'look', 'soleUp']) pose[f].lerp(want[f], k);
        for (const f of ['hands', 'feet', 'toe']) pose[f].forEach((v, i) => v.lerp(want[f][i], k));
        pose.knee = mix(pose.knee, want.knee, k); pose.elbow = mix(pose.elbow, want.elbow, k);
      }
      const now = { ...pose, bar, upright: UP }; draw(now); r.follow?.(now, s);
    },
    setRiderVisible(v) { rider.group.visible = v; },
    spec: (id = current) => SPECS[id],
  };
}
