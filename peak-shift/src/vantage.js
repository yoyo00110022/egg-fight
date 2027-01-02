import { clamp } from './noise.js';

const TILE = 24;
/** Finds places to stand a camera: above the snow, with a clean view past ridges and trees. */
export function createVantage(terrain) {
  const { heightAt, scatter } = terrain, cells = new Map(), key = (x, z) => `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
  const stow = (o, r, top) => { const k = key(o.x, o.z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push({ x: o.x, y: o.y, z: o.z, r, top }); };
  for (const o of scatter.pines) stow(o, o.height * 0.19, o.height); for (const o of scatter.rocks) stow(o, o.radius, 0); for (const o of scatter.signs) stow({ x: o.x, y: o.y + 1.15, z: o.z }, 0.95, 0);
  for (const k of scatter.kickers) for (const a of [0.35, 0.65, 0.95]) stow({ x: k.x + k.dx * k.length * a, y: k.h0 + (k.h1 - k.h0) * a + k.rise * a * a * 0.45, z: k.z + k.dz * k.length * a }, Math.max(k.width * 0.48, k.rise * a * 0.5), 0);
  const near = (x, z, visit) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const o of cells.get(key(x + i * TILE, z + j * TILE)) || []) visit(o); };
  /** 1 when b can be seen from a, 0 when it is hidden. Branches count less than rock and snow. */
  function sees(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, length = Math.hypot(dx, dy, dz), steps = Math.max(4, Math.ceil(length / 1.4)); let leaves = 0;
    for (let i = 0; i < steps; i++) {
      const t = i / steps, x = a.x + dx * t, y = a.y + dy * t, z = a.z + dz * t; if (y < heightAt(x, z) + 0.22) return 0;
      for (const o of cells.get(key(x, z)) || []) { const up = y - o.y, r = o.top ? o.r * clamp(1.08 - up / o.top) : Math.sqrt(Math.max(0, o.r * o.r - up * up)); if (up < (o.top || o.r) && Math.hypot(x - o.x, z - o.z) < r) { if (!o.top) return 0; leaves++; } }
    }
    return clamp(1 - leaves * 0.34);
  }
  return {
    sees,
    /** Lifts a point clear of the ground and out of any tree or rock. */
    settle(p, above = 0.5) {
      for (let pass = 0; pass < 3; pass++) near(p.x, p.z, (o) => { const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz) || 0.01, r = o.r + 0.5; if (d < r && p.y < o.y + (o.top || o.r)) { p.x = o.x + dx / d * r; p.z = o.z + dz / d * r; } });
      p.y = Math.max(p.y, heightAt(p.x, p.z) + above); return p;
    },
    /** The best of several spots: the one from which most of the targets can be seen. Earlier spots win ties. */
    best(spots, targets, above) {
      let pick = spots[0], top = -1; spots.forEach((s, i) => { this.settle(s, above); let score = -i * 0.01; for (const t of targets) score += sees(s, t) / targets.length; if (score > top + 1e-4) { top = score; pick = s; } }); return pick;
    },
  };
}
