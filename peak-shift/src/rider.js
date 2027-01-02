import * as THREE from 'three';
import { Kit, V, cyl, pipe, slab, surface } from './kit.js';
import { sculpt, smin, smax, ellipsoid, boxy, limb } from './sculpt.js';
import { inkMaterial, outline } from './style.js';
import { Noise, clamp, mix, smooth } from './noise.js';

/* Joint lengths in metres. The body is sculpted standing with arms out and down, then skinned to eleven joints. */
const LEN = { upper: 0.29, fore: 0.27, thigh: 0.43, shin: 0.43, spine: 0.46 };
const Y = V(0, 1, 0), D = Math.SQRT1_2;
const SHOULDER = [0.19, 0.415, -0.005], ELBOW = [SHOULDER[0] + LEN.upper * D, SHOULDER[1] - LEN.upper * D, -0.005], WRIST = [ELBOW[0] + LEN.fore * D, ELBOW[1] - LEN.fore * D, -0.005];
const HIP = [0.095, -0.03, 0], KNEE = [0.095 + LEN.thigh * 0.08, -0.03 - LEN.thigh * 0.9968, 0], ANKLE = [KNEE[0] + LEN.shin * 0.02, KNEE[1] - LEN.shin * 0.9998, 0];
const BONES = { pelvis: 0, chest: 1, upper: 2, fore: 4, thigh: 6, shin: 8 };      // limbs: left is the even slot, right the odd one
const wrinkle = new Noise(37);

/** Distance to each part of the clothed body, for the x >= 0 half. */
function parts(x, y, z) {
  const arm = limb(x, y, z, SHOULDER, ELBOW, 0.066, 0.053, 0.007), fore = limb(x, y, z, ELBOW, WRIST, 0.054, 0.039, 0.006);
  const thigh = limb(x, y, z, HIP, KNEE, 0.093, 0.068, 0.008), shin = smin(limb(x, y, z, KNEE, ANKLE, 0.068, 0.057, 0.002), ellipsoid(x, y, z, KNEE[0] + 0.004, KNEE[1] - 0.14, -0.030, 0.050, 0.13, 0.048), 0.05);
  const pelvis = smin(ellipsoid(x, y, z, 0, 0.005, -0.008, 0.160, 0.105, 0.118), ellipsoid(x, y, z, 0.075, -0.035, -0.052, 0.082, 0.085, 0.080), 0.06);
  const waist = limb(x, y, z, [0, 0.06, 0], [0, 0.22, 0.004], 0.128, 0.134);
  const ribs = smin(ellipsoid(x, y, z, 0, 0.325, 0.002, 0.172, 0.165, 0.122), ellipsoid(x, y, z, 0.072, 0.355, 0.075, 0.078, 0.062, 0.048), 0.05);
  const yoke = smin(limb(x, y, z, [0, 0.432, -0.014], [0.165, 0.420, -0.008], 0.070, 0.070), ellipsoid(x, y, z, 0.196, 0.412, -0.004, 0.073, 0.078, 0.074), 0.04);
  const collar = limb(x, y, z, [0, 0.45, -0.004], [0, 0.545, 0.006], 0.072, 0.064);
  const hood = smin(ellipsoid(x, y, z, 0, 0.470, -0.088, 0.112, 0.052, 0.050), ellipsoid(x, y, z, 0.066, 0.486, -0.046, 0.046, 0.034, 0.050), 0.04);       // lies folded behind the neck
  return { arm, fore, thigh, shin, pelvis, waist, chest: smin(smin(smin(ribs, yoke, 0.06), collar, 0.045), hood, 0.018) };
}
/** Cloth gathers where it bends: rings at the elbows, knees and waist, loose drag lines elsewhere. */
function folds(x, y, z) {
  const near = (p, r) => Math.exp(-((x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2) / (r * r));
  const joint = near(ELBOW, 0.10) + near(KNEE, 0.13) * 1.1 + Math.exp(-((y - 0.05) ** 2) / 0.003) * (x < 0.2 ? 0.8 : 0) + near(ANKLE, 0.10) * 1.2 + near(WRIST, 0.07);
  const warp = wrinkle.get(x * 9 + 3, y * 9 + z * 7) * 0.35;
  /* wear lines: drag folds under the arms, across the back and behind the knees */
  const pull = 0.0042 * Math.sin((x * 1.0 + y * 1.35) * 62 + warp * 12) * near([0.15, 0.27, 0.02], 0.12) + 0.0036 * Math.sin(y * 96 + x * 20 + warp * 10) * near([KNEE[0], KNEE[1] + 0.02, -0.07], 0.09) + 0.0030 * Math.sin(y * 70 - x * 34 + warp * 14) * near([0.06, 0.20, -0.11], 0.13);
  return pull + joint * 0.0052 * Math.sin((x * 30 + y * 74 + z * 22 + warp * 9)) + 0.0035 * wrinkle.get(x * 15 + z * 11 + 9, y * 11 - z * 9);
}
/** Raised tailoring: jacket hem and cuffs, chest and cargo pockets with flaps, knee panels, a zip placket, boot gaiters. */
function tailoring(x, y, z) {
  const pad = (cx, cy, cz, hx, hy, hz, r) => smooth(0.006, -0.004, boxy(x, y, z, cx, cy, cz, hx, hy, hz, r)), trunk = smooth(0.21, 0.17, x);
  let t = 0.0100 * trunk * smooth(0.008, 0.016, y) * smooth(0.090, 0.050, y);                                                             // hem sits proud of the trousers
  t += 0.0045 * trunk * smooth(0.010, 0.014, y) * smooth(0.040, 0.034, y);
  t += 0.0050 * pad(0.082, 0.325, 0.13, 0.040, 0.046, 0.07, 0.012) + 0.0040 * pad(0.082, 0.362, 0.13, 0.043, 0.014, 0.07, 0.006);          // chest pockets
  t += 0.0080 * pad(KNEE[0] + 0.075, -0.285, 0.0, 0.050, 0.070, 0.055, 0.016) + 0.0045 * pad(KNEE[0] + 0.075, -0.222, 0.0, 0.052, 0.017, 0.058, 0.006);      // cargo pockets
  t += 0.0055 * pad(KNEE[0], KNEE[1] + 0.005, 0.09, 0.056, 0.085, 0.07, 0.030);                                                           // knee panels
  t += 0.0040 * smooth(0.016, 0.011, x) * smooth(0.02, 0.05, z) * smooth(0.03, 0.05, y) * smooth(0.53, 0.50, y);                          // zip placket
  const along = ((x - ELBOW[0]) * D - (y - ELBOW[1]) * D) / LEN.fore; if (x > 0.30) t += 0.0060 * smooth(0.80, 0.84, along) * smooth(1.06, 1.0, along);      // cuffs
  return t + 0.0060 * smooth(-0.655, -0.668, y) * smooth(-0.740, -0.725, y);                                                              // gaiter over the boot
}
function bodyField(x, y, z) {
  const d = parts(x, y, z); let b = smin(smin(d.pelvis, d.waist, 0.09), d.chest, 0.07);
  b = smin(b, d.thigh, 0.045); b = smin(b, d.arm, 0.035); b = Math.min(b, 1); b = smin(b, d.shin, 0.02); b = smin(b, d.fore, 0.014);
  b = smax(b, y - 0.535, 0.010);                                                      // collar opening, hidden under the helmet
  return b + (Math.abs(b) < 0.03 ? folds(x, y, z) - tailoring(x, y, z) : 0);
}
const len2 = (a, b) => Math.sqrt(a * a + b * b);

function skinWeights(g) {
  const p = g.attributes.position, idx = new Uint16Array(p.count * 4), wt = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), s = x < 0 ? 1 : 0, d = parts(Math.abs(x), p.getY(i), p.getZ(i));
    const list = [[BONES.pelvis, Math.min(d.pelvis, d.waist + 0.02 + Math.max(0, p.getY(i) - 0.10) * 0.5)], [BONES.chest, Math.min(d.chest, d.waist + 0.02 + Math.max(0, 0.12 - p.getY(i)) * 0.5)], [BONES.upper + s, d.arm], [BONES.fore + s, d.fore], [BONES.thigh + s, d.thigh], [BONES.shin + s, d.shin]].sort((a, b) => a[1] - b[1]).slice(0, 4);
    let sum = 0; const w = list.map(([, v]) => { const k = Math.exp(-(v - list[0][1]) / 0.017); sum += k; return k; });
    list.forEach(([b], k) => { idx[i * 4 + k] = b; wt[i * 4 + k] = w[k] / sum; });
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(wt, 4)); return g;
}

/* ---------- hard parts ---------- */
/** Full-face shell: domed crown, pushed-forward chin bar, open eye port, carved vents. Origin at the base of the skull. */
function helmetField(x, y, z) {
  let d = ellipsoid(x, y, z, 0, 0.118, -0.006, 0.126, 0.137, 0.150);
  d = smin(d, ellipsoid(x, y, z, 0, 0.060, -0.040, 0.112, 0.098, 0.112), 0.05);
  const a = Math.atan2(x, z + 0.02), r = len2(x / 0.86, z + 0.02), bar = len2(r - 0.150 - 0.018 * Math.exp(-a * a * 5), (y - 0.022 - 0.018 * a * a) * 0.80) - 0.030;
  d = smin(d, smax(bar, 0.005 - z, 0.03), 0.030);
  d = smin(d, limb(x, y, z, [0, 0.262, -0.02], [0, 0.205, -0.150], 0.010, 0.006), 0.045);                    // crown ridge
  d = smax(d, -boxy(x, y, z, 0, 0.116, 0.152, 0.098 - 0.02 * Math.abs(y - 0.116) / 0.05, 0.048, 0.085, 0.030), 0.012);   // eye port
  d = smax(d, -ellipsoid(x, y, z, 0, 0.100, -0.006, 0.104, 0.116, 0.126), 0.006);                            // hollow inside
  d = smax(d, -boxy(x, y, z, 0.034, 0.022, 0.185, 0.017, 0.0085, 0.05, 0.005), 0.006);                       // chin vents
  d = smax(d, -boxy(x, y, z, 0.052, 0.236, 0.060, 0.010, 0.030, 0.045, 0.006), 0.008);                       // brow vents
  return smax(d, -y - 0.030, 0.012);
}
/** An open ski helmet: smooth crown, rear drop, padded ears, a short brim over the goggles. */
function snowHelmetField(x, y, z) {
  let d = ellipsoid(x, y, z, 0, 0.140, -0.012, 0.114, 0.116, 0.136); d = smin(d, ellipsoid(x, y, z, 0, 0.088, -0.050, 0.106, 0.082, 0.094), 0.05);
  const ears = ellipsoid(x, y, z, 0.092, 0.066, -0.006, 0.028, 0.052, 0.044); d = smin(d, ears, 0.03);
  d = smin(d, limb(x, y, z, [0, 0.262, 0.030], [0, 0.226, -0.128], 0.008, 0.006), 0.05);                                                  // centre ridge
  d = smax(d, -boxy(x, y, z, 0, 0.052, 0.120, 0.086, 0.112, 0.105, 0.030), 0.014);                                                         // open face
  d = smin(d, boxy(x, y, z, 0, 0.170 - x * x * 1.6, 0.122 - x * x * 5.5, 0.080, 0.0065, 0.020, 0.006), 0.010);                              // brim
  d = smax(d, -ellipsoid(x, y, z, 0, 0.116, -0.008, 0.098, 0.106, 0.118), 0.006); d = smax(d, 0.016 - y + Math.max(0, z) * 0.2, 0.012);
  for (const [cx, cy, cz] of [[0.030, 0.246, 0.030], [0.034, 0.244, -0.035], [0.060, 0.222, -0.002]]) d = smax(d, -boxy(x, y, z, cx, cy, cz, 0.0075, 0.030, 0.021, 0.006), 0.007);      // vents
  return d;
}
/** A head: brow, cheekbones, nose, lips, jaw and ears. Mostly behind goggles and a neck warmer, but never hollow. */
function faceField(x, y, z) {
  let d = ellipsoid(x, y, z, 0, 0.125, -0.012, 0.078, 0.096, 0.094); d = smin(d, ellipsoid(x, y, z, 0, 0.062, 0.020, 0.056, 0.062, 0.062), 0.05);
  d = smin(d, ellipsoid(x, y, z, 0.040, 0.082, 0.052, 0.024, 0.020, 0.022), 0.03); d = smin(d, ellipsoid(x, y, z, 0, 0.020, 0.062, 0.022, 0.018, 0.018), 0.03);          // cheeks, chin
  d = smin(d, limb(x, y, z, [0, 0.118, 0.080], [0, 0.078, 0.105], 0.009, 0.0135), 0.014); d = smin(d, ellipsoid(x, y, z, 0.012, 0.072, 0.092, 0.008, 0.007, 0.010), 0.008);   // nose
  d = smin(d, limb(x, y, z, [0, 0.052, 0.084], [0.020, 0.049, 0.074], 0.0075, 0.004), 0.008); d = smin(d, limb(x, y, z, [0, 0.040, 0.082], [0.016, 0.041, 0.074], 0.0080, 0.004), 0.008);      // lips
  d = smax(d, -limb(x, y, z, [0, 0.046, 0.094], [0.022, 0.0455, 0.080], 0.0022, 0.0012), 0.004);
  return smin(d, limb(x, y, z, [0, 0.03, -0.012], [0, -0.06, -0.008], 0.052, 0.056), 0.04);
}
/** A knitted tube pulled up over the chin, with soft horizontal slouch folds. */
function gaiterField(x, y, z) {
  const d = smin(limb(x, y, z, [0, -0.050, -0.004], [0, 0.030, 0.006], 0.084, 0.074), ellipsoid(x, y, z, 0, 0.034, 0.046, 0.058, 0.040, 0.054), 0.05);
  return smax(d + 0.0045 * Math.sin(y * 150 + wrinkle.get(x * 14 + 2, z * 14) * 4) * smooth(0.055, 0.02, y), y - 0.064 - z * 0.10, 0.008);
}

/** A gloved fist closed round a bar that runs along x. Origin at the bar's centre, back of the hand up and forward. */
function gloveField(x, y, z) {
  let d = boxy(x, y, z, 0, 0.026, -0.020, 0.042, 0.017, 0.036, 0.014);
  d = smin(d, limb(x, y, z, [0, 0.022, -0.045], [0, 0.020, -0.085], 0.030, 0.034), 0.02);
  for (let i = 0; i < 4; i++) {
    const f = (i - 1.5) * 0.0205, k = 1 - Math.abs(i - 1.2) * 0.05, r = 0.0108;
    const finger = Math.min(limb(x, y, z, [f, 0.031, 0.010], [f, 0.014, 0.034 * k], r, r), limb(x, y, z, [f, 0.014, 0.034 * k], [f, -0.019, 0.026 * k], r, r * 0.95), limb(x, y, z, [f, -0.019, 0.026 * k], [f, -0.030, 0.002], r * 0.95, r * 0.85));
    d = smin(d, finger, 0.005);
  }
  d = smin(d, limb(x, y, z, [-0.040, 0.012, -0.024], [-0.050, -0.012, 0.004], 0.013, 0.011), 0.010); d = smin(d, limb(x, y, z, [-0.050, -0.012, 0.004], [-0.030, -0.025, 0.020], 0.011, 0.010), 0.006);
  return d;
}
/** A riding boot: moulded sole, toe box, ankle hinge, tall shaft. Origin under the ankle, toes along +z. */
function bootField(x, y, z) {
  let d = smin(ellipsoid(x, y, z, 0, 0.052, 0.120, 0.050, 0.040, 0.078), boxy(x, y, z, 0, 0.056, 0.020, 0.044, 0.042, 0.088, 0.034), 0.05);
  d = smin(d, limb(x, y, z, [0, 0.085, -0.026], [0, 0.130, -0.022], 0.056, 0.060), 0.05);
  d = smin(d, ellipsoid(x, y, z, 0, 0.060, -0.070, 0.042, 0.046, 0.036), 0.03);
  const heel = smooth(-0.005, 0.020, z) * smooth(0.075, 0.045, z) * 0.010;
  d = smin(d, boxy(x, y, z, 0, 0.015, 0.046, 0.050 - 0.010 * smooth(0.10, 0.20, z), 0.015, 0.150, 0.014), 0.006);
  d = smax(d, heel - y, 0.004); d = smax(d, -limb(x, y, z, [0, 0.150, -0.022], [0, 0.25, -0.022], 0.050, 0.050), 0.004);
  return smax(d, y - 0.158, 0.010);
}
function packField(x, y, z) {
  let d = boxy(x, y, z, 0, 0.0, 0, 0.135, 0.200, 0.064, 0.050); d = smin(d, boxy(x, y, z, 0, -0.065, -0.060, 0.092, 0.088, 0.034, 0.024), 0.018); d = smin(d, limb(x, y, z, [0, 0.150, -0.045], [0.085, 0.145, -0.040], 0.032, 0.028), 0.02);
  d = smin(d, limb(x, y, z, [0.142, -0.13, 0.0], [0.142, 0.06, 0.0], 0.020, 0.018), 0.012);
  return d + 0.0022 * Math.sin(y * 62 + wrinkle.get(x * 12, z * 12 + 4) * 3) * smooth(0.02, -0.03, z);
}

/** An articulated rider: one continuous skinned body, with helmet, goggles, gloves, boots and pack fixed to its joints. */
export function createRider(m) {
  const group = new THREE.Group(); group.name = 'rider';
  const body = skinWeights(sculpt(bodyField, [0, -0.935, -0.20], [0.66, 0.56, 0.17], 0.0102, { mirror: true }));
  const bones = Array.from({ length: 10 }, () => { const b = new THREE.Bone(); group.add(b); return b; });

  const basis = new THREE.Matrix4(), up = V(0, 1, 0), fwd = V(0, 0, 1), left = V(1, 0, 0), one = V(1, 1, 1), quat = new THREE.Quaternion();
  const facing = (upward, front, out) => { up.copy(upward).normalize(); fwd.copy(front).addScaledVector(up, -front.dot(up)); if (fwd.lengthSq() < 1e-8) fwd.set(up.y, up.z, up.x).addScaledVector(up, -up.y * up.x - up.z * up.y - up.x * up.z); fwd.normalize(); left.crossVectors(up, fwd); return out.setFromRotationMatrix(basis.makeBasis(left, up, fwd)); };
  const v3 = (p, s = 1) => V(p[0] * s, p[1], p[2]), rest = [];
  const bind = (i, from, dir, front) => { rest[i] = new THREE.Matrix4().compose(from, facing(dir, front, quat).clone(), one).invert(); };
  const Z = V(0, 0, 1); bind(BONES.pelvis, V(0, 0, 0), Y, Z); bind(BONES.chest, V(0, LEN.spine, 0), Y, Z);
  for (const [i, s] of [[0, 1], [1, -1]]) {
    bind(BONES.upper + i, v3(SHOULDER, s), v3(ELBOW, s).sub(v3(SHOULDER, s)), Z); bind(BONES.fore + i, v3(ELBOW, s), v3(WRIST, s).sub(v3(ELBOW, s)), Z);
    bind(BONES.thigh + i, v3(HIP, s), v3(KNEE, s).sub(v3(HIP, s)), Z); bind(BONES.shin + i, v3(KNEE, s), v3(ANKLE, s).sub(v3(KNEE, s)), Z);
  }
  const skeleton = new THREE.Skeleton(bones, rest), skin = new THREE.SkinnedMesh(body, m.suit), line = new THREE.SkinnedMesh(body, inkMaterial());
  for (const s of [skin, line]) { s.bind(skeleton, new THREE.Matrix4()); s.frustumCulled = false; group.add(s); } skin.castShadow = skin.receiveShadow = true; line.userData.ink = true;

  const hard = (fill) => { const g = new THREE.Group(); fill(g); outline(g); group.add(g); return g; };
  const put = (g, geometry, material, mirror = false) => { const o = new THREE.Mesh(geometry, material); o.castShadow = o.receiveShadow = true; if (mirror) o.scale.x = -1; g.add(o); return o; };
  const kit = (g, fn) => { const k = new Kit(); fn(k); k.build(m, g); };

  const head = hard((g) => {
    put(g, sculpt(helmetField, [0, -0.045, -0.18], [0.16, 0.28, 0.20], 0.0055, { mirror: true }), m.helmet);
    const arc = (r, a, y, bow = 0) => [Math.sin(a) * r * 0.86, y, Math.cos(a) * r - 0.014 + bow];
    const port = (s, t) => { const a = (s - 0.5) * 2, h = (t - 0.5) * 2, c = Math.sqrt(Math.max(0, 1 - Math.abs(a) ** 5)); return [a * 0.66, 0.116 + h * c * 0.040 - 0.006 * (1 - Math.abs(a) * 2.4) * (h < 0 ? -1.5 : 0.2)]; };
    kit(g, (k) => {
      k.add('goggle', surface((s, t) => { const [a, y] = port(s, t); return arc(0.156 - 0.018 * ((t - 0.5) * 2) ** 2, a, y); }, 30, 14));
      const ring = []; for (let i = 0; i <= 56; i++) { const q = i / 56 * Math.PI * 2, a = Math.sign(Math.cos(q)) * Math.abs(Math.cos(q)) ** 0.62 * 0.70, h = Math.sign(Math.sin(q)) * Math.abs(Math.sin(q)) ** 0.75; ring.push(V(...arc(0.152, a, 0.116 + h * 0.044 + (h < 0 ? 0.010 * Math.exp(-a * a * 40) : 0)))); }
      k.add('trim', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ring.slice(0, -1), true), 72, 0.0085, 8, true));
      k.add('strap', surface((s, t) => { const a = mix(0.72, Math.PI * 2 - 0.72, s); return [Math.sin(a) * 0.1305, 0.112 + (t - 0.5) * 0.036, Math.cos(a) * 0.155 - 0.006]; }, 40, 2));
      const peak = (o) => (s, t) => { const a = (s - 0.5) * 2, w = mix(0.108, 0.082, t); return [a * w, 0.214 + 0.022 * t - a * a * 0.026 + o, mix(0.085, 0.232, t) - a * a * 0.030 * t]; };
      k.add('helmetTrim', surface(peak(0.0045), 20, 12)).add('trim', surface(peak(-0.0045), 20, 12, true));
      k.add('helmetTrim', surface((s, t) => { const a = (s - 0.5) * 2, p = peak(mix(-0.0045, 0.0045, t))(s, 1); return [p[0] + 0 * a, p[1], p[2]]; }, 20, 1));
      for (const s of [1, -1]) k.add('chrome', new THREE.CylinderGeometry(0.009, 0.009, 0.008, 14), { p: [s * 0.116, 0.186, 0.050], r: [0, 0, Math.PI / 2] });
      k.add('trim', new THREE.SphereGeometry(0.100, 20, 14), { p: [0, 0.092, -0.004], s: [0.98, 1.05, 1.1] });          // liner behind the lens
      for (const x of [-0.034, 0.034]) k.add('trim', slab(0.030, 0.012, 0.006, 0.002), { p: [x, 0.022, 0.158] });
    });
  });
  /* the snow head: open helmet, real face, neck warmer and a big cylindrical goggle */
  const snowHead = hard((g) => {
    put(g, sculpt(snowHelmetField, [0, 0.0, -0.165], [0.135, 0.275, 0.165], 0.0050, { mirror: true }), m.helmet); put(g, sculpt(faceField, [0, -0.075, -0.12], [0.095, 0.24, 0.135], 0.0048, { mirror: true }), m.skin); put(g, sculpt(gaiterField, [0, -0.13, -0.10], [0.10, 0.085, 0.115], 0.0056, { mirror: true }), m.knit);
    kit(g, (k) => {
      const bow = (a, y, out = 0) => [Math.sin(a) * (0.101 + out), y, Math.cos(a) * (0.112 + out) - 0.004];
      const lens = (s, t) => { const a = (s - 0.5) * 2, h = (t - 0.5) * 2, c = Math.max(0, 1 - Math.abs(a) ** 6) ** 0.5, nose = h < 0 ? 0.016 * Math.exp(-((a * 4.2) ** 2)) : 0; return bow(a * 0.98, 0.116 + h * c * 0.038 + nose * -h, 0.012 - 0.008 * h * h); };
      k.add('goggle', surface(lens, 36, 14)); const ring = []; for (let i = 0; i < 64; i++) { const q = i / 64 * Math.PI * 2, a = Math.sign(Math.cos(q)) * Math.abs(Math.cos(q)) ** 0.58 * 1.0, h = Math.sign(Math.sin(q)) * Math.abs(Math.sin(q)) ** 0.72; ring.push(V(...bow(a, 0.116 + h * 0.042 + (h < 0 ? 0.016 * Math.exp(-a * a * 17) : 0), 0.006))); }
      k.add('trim', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ring, true), 90, 0.0080, 8, true)).add('helmetTrim', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ring.map((p) => V(p.x * 1.02, 0.116 + (p.y - 0.116) * 0.94, p.z * 1.022 + 0.001)), true), 90, 0.0034, 6, true));
      k.add('strap', surface((s, t) => { const a = mix(1.02, Math.PI * 2 - 1.02, s), back = smooth(0.2, 1, -Math.cos(a)); return [Math.sin(a) * (0.1205 + 0.002 * back), 0.120 + (t - 0.5) * 0.038, Math.cos(a) * (0.128 + 0.024 * back) - 0.006 - 0.012 * back]; }, 48, 2)).add('trim', slab(0.046, 0.044, 0.016, 0.005), { p: [0, 0.120, -0.172] });
      for (const s of [1, -1]) k.add('trim', pipe([[s * 0.100, 0.040, -0.008], [s * 0.072, -0.004, 0.030], [s * 0.030, -0.012, 0.062], [0, -0.012, 0.070]], 0.0050, { bend: 0.03, seg: 6 })).add('chrome', cyl(0.007, 0.006, 12), { p: [s * 0.117, 0.120, 0.020], r: [0, 0, Math.PI / 2] });
      k.add('trim', slab(0.024, 0.014, 0.010, 0.003), { p: [0.022, -0.012, 0.072] });
    });
  });
  snowHead.visible = false;
  const pack = hard((g) => {
    put(g, sculpt(packField, [0, -0.23, -0.12], [0.19, 0.22, 0.08], 0.0075, { mirror: true }), m.pack);
    kit(g, (k) => {
      for (const s of [1, -1]) {
        k.add('trim', surface((a, t) => { const q = mix(0, 1, a), x = s * (0.088 + (t - 0.5) * 0.044 + 0.018 * Math.sin(q * Math.PI)); return [x, 0.165 - 0.285 * q + 0.030 * Math.sin(q * 3), 0.062 + 0.262 * Math.sin(Math.min(1, q * 1.5 + 0.04) * Math.PI * 0.5) ** 0.8 - 0.052 * smooth(0.5, 1, q)]; }, 22, 3, s > 0 ? false : false));
        k.add('chrome', slab(0.046, 0.020, 0.010, 0.004), { p: [s * 0.104, -0.01, 0.318] });
      }
      k.add('trim', slab(0.17, 0.018, 0.008, 0.003), { p: [0, 0.03, 0.322] }).add('reflect', slab(0.034, 0.030, 0.012, 0.004), { p: [0, 0.03, 0.326] }).add('chrome', slab(0.11, 0.006, 0.006, 0.002), { p: [0, 0.005, -0.094] });
    });
  });
  const hands = [1, -1].map((s) => hard((g) => { const q = sculpt(gloveField, [-0.085, -0.055, -0.13], [0.065, 0.065, 0.065], 0.0042); if (s < 0) { q.scale(-1, 1, 1); const i = q.index.array; for (let t = 0; t < i.length; t += 3) { const k = i[t + 1]; i[t + 1] = i[t + 2]; i[t + 2] = k; } } put(g, q, m.glove); }));
  const feet = [1, -1].map(() => hard((g) => {
    put(g, sculpt(bootField, [0, -0.01, -0.13], [0.09, 0.180, 0.22], 0.0072, { mirror: true }), m.boot);
    kit(g, (k) => { for (const [y, w] of [[0.112, 0.062]]) k.add('chrome', slab(0.030, 0.020, 0.010, 0.004), { p: [w * 0.55, y, 0.040], r: [0, 0.65, 0] }).add('helmetTrim', surface((s, t) => { const a = mix(-1.15, 1.15, s); return [Math.sin(a) * w, y + (t - 0.5) * 0.020, Math.cos(a) * w - 0.018]; }, 14, 1)); });
  }));

  /* ---------- posing ---------- */
  const a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0), dir = V(0, 0, 0), bend = V(0, 0, 0), across = V(1, 0, 0), front = V(0, 0, 1), spine = V(0, 1, 0), q = new THREE.Quaternion();
  const set = (i, from, to, towards) => { const o = bones[i]; o.position.copy(from); facing(dir.copy(to).sub(from), towards, o.quaternion); };
  /** Two-bone reach. Returns the joint in b and the direction it points in bend. */
  function reach(from, to, l1, l2, hint) {
    dir.copy(to).sub(from); let d = dir.length(); dir.divideScalar(d || 1); const most = (l1 + l2) * 0.9985; if (d > most) { to.copy(from).addScaledVector(dir, most); d = most; } d = Math.max(d, Math.abs(l1 - l2) + 0.02);
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)); bend.copy(hint).addScaledVector(dir, -hint.dot(dir)).normalize(); b.copy(from).addScaledVector(dir, x).addScaledVector(bend, h);
  }
  return {
    group, skin,
    /** snow: open helmet and goggles. Otherwise the full-face one. */
    wear(snow) { snowHead.visible = snow; head.visible = !snow; },
    /** upright: what the rider treats as up (the spine itself during a fall). hip, chest: points. facing, look: directions. hands, feet: [left, right] points. toe: where each foot points. bar: direction the hands grip along, or null when they are free. */
    pose({ hip, chest, facing: face, look, hands: grip, feet: soles, toe, knee = 0.35, elbow = 0.8, soleUp = Y, bar = null, upright = Y }) {
      spine.copy(chest).sub(hip); const length = clamp(spine.length(), 0.43, 0.50); spine.normalize(); const neck = c.copy(hip).addScaledVector(spine, length);
      // the back curves: the pelvis stays more upright than the ribs, and the shoulders roll forward
      facing(spine, face, q); front.set(0, 0, 1).applyQuaternion(q); across.set(1, 0, 0).applyQuaternion(q);
      const pelvis = bones[BONES.pelvis], ribs = bones[BONES.chest];
      pelvis.position.copy(hip); facing(a.copy(spine).multiplyScalar(0.72).addScaledVector(upright, 0.28).addScaledVector(front, -0.10), face, pelvis.quaternion);
      ribs.position.copy(neck); facing(a.copy(spine).addScaledVector(front, 0.13), face, ribs.quaternion); front.set(0, 0, 1).applyQuaternion(ribs.quaternion); const top = V(0, 1, 0).applyQuaternion(ribs.quaternion), wide = V(1, 0, 0).applyQuaternion(ribs.quaternion);
      head.position.copy(neck).addScaledVector(top, 0.062).addScaledVector(front, 0.012); facing(a.copy(top).multiplyScalar(0.30).add(upright), look, head.quaternion); snowHead.position.copy(head.position); snowHead.quaternion.copy(head.quaternion);
      pack.position.copy(neck).addScaledVector(top, -0.205).addScaledVector(front, -0.178); pack.quaternion.copy(ribs.quaternion);
      const low = V(1, 0, 0).applyQuaternion(pelvis.quaternion), belly = V(0, 0, 1).applyQuaternion(pelvis.quaternion), rise = V(0, 1, 0).applyQuaternion(pelvis.quaternion);
      for (let i = 0; i < 2; i++) {
        const s = i ? -1 : 1, hand = grip[i].clone(), wrist = hand.clone();
        /* arms: the fist closes on the bar, and the wrist sits behind it */
        a.copy(neck).addScaledVector(wide, s * SHOULDER[0]).addScaledVector(top, SHOULDER[1] - LEN.spine);
        dir.copy(hand).sub(a).normalize(); wrist.addScaledVector(dir, -0.082).addScaledVector(Y, bar ? 0.020 : 0);
        reach(a, wrist, LEN.upper, LEN.fore, V(0, 0, 0).addScaledVector(wide, s * elbow).addScaledVector(front, -0.45).addScaledVector(Y, -0.35));
        const flex = bend.clone().negate(); set(BONES.upper + i, a, b, flex); set(BONES.fore + i, b, wrist, flex);
        const g = hands[i]; g.position.copy(hand); dir.copy(hand).sub(b).normalize();
        if (bar) { left.copy(bar).multiplyScalar(s > 0 ? 1 : 1); const f = dir.clone().addScaledVector(bar, -dir.dot(bar)).normalize(), u = V(0, 0, 0).crossVectors(f, bar).normalize(); g.quaternion.setFromRotationMatrix(basis.makeBasis(bar, u, f)); } else { facing(a.crossVectors(dir, V(0, 0, 0).copy(wide).multiplyScalar(1)).normalize().lengthSq() < 0.1 ? Y : a.y < 0 ? a.negate() : a, dir, g.quaternion); }
        /* legs */
        a.copy(hip).addScaledVector(low, s * HIP[0]).addScaledVector(rise, HIP[1]); const t = toe[i] || toe, ankle = soles[i].clone().addScaledVector(soleUp, 0.105);
        reach(a, ankle, LEN.thigh, LEN.shin, V(0, 0, 0).copy(belly).addScaledVector(low, s * knee).addScaledVector(Y, 0.25).addScaledVector(t, 0.5));
        const shinFront = bend.clone(); set(BONES.thigh + i, a, b, shinFront); set(BONES.shin + i, b, ankle, shinFront);
        // the boot's shaft leans with the shin while its sole stays flat on the pedal
        const f = feet[i]; f.position.copy(soles[i]); facing(soleUp, t, f.quaternion);
      }
    },
  };
}
