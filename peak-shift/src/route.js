import * as THREE from 'three';
import { smooth } from './noise.js';

/* Three ways down from one summit, tied together by traverses. Points are [x, z]; heights come from the land. */
export const TRAILS = [
  { name: 'Pinewood', color: [0.10, 0.62, 0.34], main: true, points: [[0, -612], [-62, -545], [-150, -485], [-188, -400], [-122, -330], [-160, -250], [-258, -200], [-290, -118], [-212, -48], [-250, 42], [-328, 112], [-280, 202], [-172, 250], [-198, 340], [-112, 420], [-42, 505], [0, 596]] },
  { name: 'Spine', color: [0.95, 0.30, 0.06], main: true, points: [[0, -612], [22, -530], [72, -450], [20, -370], [52, -280], [-10, -190], [42, -100], [0, 0], [52, 90], [10, 180], [62, 270], [20, 360], [42, 455], [8, 540], [0, 596]] },
  { name: 'Glacier', color: [0.08, 0.42, 0.95], main: true, points: [[0, -612], [92, -562], [200, -500], [270, -410], [212, -320], [262, -230], [350, -160], [322, -60], [230, 0], [282, 92], [362, 172], [300, 262], [190, 312], [222, 400], [122, 480], [38, 545], [0, 596]] },
  { name: 'Traverse', color: [0.9, 0.7, 0.1], points: [[-122, -330], [-62, -288], [-10, -190]] },
  { name: 'Traverse', color: [0.9, 0.7, 0.1], points: [[42, -100], [132, -72], [230, 0]] },
  { name: 'Traverse', color: [0.9, 0.7, 0.1], points: [[10, 180], [-72, 222], [-172, 250]] },
  { name: 'Traverse', color: [0.9, 0.7, 0.1], points: [[62, 270], [128, 300], [190, 312]] },
];
export const SPACING = 2, HALF_WIDTH = 4.2, FINISH_Z = 575;

/** Samples every trail each 2 m and grades it: smoothed along its length, banked in turns, with rollers to pump. */
export function buildTrails(landHeight) {
  const built = [];
  /** Height of a trail already built at this spot, so junctions meet exactly. */
  const meet = (p) => { let best = null, d = 64; for (const t of built) for (const q of t.samples) { const k = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (k < d) { d = k; best = q.y; } } return best; };
  TRAILS.forEach((t, id) => {
    const curve = new THREE.CatmullRomCurve3(t.points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
    curve.arcLengthDivisions = 2000;
    const n = Math.round(curve.getLength() / SPACING), samples = curve.getSpacedPoints(n), last = n;
    let y = samples.map((p) => landHeight(p.x, p.z));
    for (let pass = 0; pass < 2; pass++) y = y.map((_, i) => {
      let s = 0, w = 0;
      for (let k = -14; k <= 14; k++) { const g = Math.exp(-(k * k) / 50); s += g * y[Math.min(last, Math.max(0, i + k))]; w += g; }
      return s / w;
    });
    // never uphill for long: halfway between the lowest and the highest line that only descends
    const low = y.slice(), high = y.slice(), ease = 0.07;
    for (let i = 1; i <= last; i++) low[i] = Math.min(low[i], low[i - 1] - ease);
    for (let i = last - 1; i >= 0; i--) high[i] = Math.max(high[i], high[i + 1] + ease);
    y = y.map((_, i) => { let s = 0, w = 0; for (let k = -6; k <= 6; k++) { const j = Math.min(last, Math.max(0, i + k)), g = Math.exp(-(k * k) / 12); s += g * (low[j] + high[j]) / 2; w += g; } return s / w; });
    const a = meet(samples[0]), b = meet(samples[last]), da = a === null ? 0 : a - y[0], db = b === null ? 0 : b - y[last];
    y = y.map((h, i) => h + da * (1 - smooth(0, 70, i * SPACING)) + db * (1 - smooth(0, 70, (last - i) * SPACING)));
    const bank = samples.map((_, i) => {
      const a = samples[Math.max(0, i - 4)], b = samples[i], c = samples[Math.min(last, i + 4)];
      const bend = Math.atan2((b.z - a.z) * (c.x - b.x) - (b.x - a.x) * (c.z - b.z), (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z));
      return THREE.MathUtils.clamp(bend * 1.0, -0.34, 0.34);                // + bends left, so the right side rises
    });
    samples.forEach((p, i) => {
      const s = i * SPACING, ends = smooth(30, 60, s) * smooth(30, 60, (last - i) * SPACING);
      const straight = 1 - Math.min(1, Math.abs(bank[i]) * 4), wave = (s + id * 37) % 64;
      p.y = y[i] + ends * straight * 1.05 * Math.exp(-(((wave - 32) / 5.5) ** 2));
    });
    built.push({ ...t, id, samples, bank, length: last * SPACING });
  });
  return built;
}

export function directionAt(trail, i, out = new THREE.Vector3()) {
  const s = trail.samples, n = s.length - 1;
  return out.copy(s[Math.min(n, i + 1)]).sub(s[Math.max(0, i - 1)]).normalize();
}
