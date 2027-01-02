/** Deterministic gradient noise, with an optional whole-number period for seamless textures. */
export class Noise {
  constructor(seed = 1) {
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    let s = seed >>> 0 || 1;
    for (let i = 255; i > 0; i--) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const j = (s >>> 8) % (i + 1);
      const t = p[i]; p[i] = p[j]; p[j] = t;
    }
    this.perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    this.gx = new Float32Array(256);
    this.gy = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const a = (i / 256) * Math.PI * 2;
      this.gx[i] = Math.cos(a) * 1.5;
      this.gy[i] = Math.sin(a) * 1.5;
    }
  }

  hash(ix, iy, period = 256) {
    ix = ((ix % period) + period) % period;
    iy = ((iy % period) + period) % period;
    return this.perm[this.perm[ix & 255] + (iy & 255)];
  }

  /** Gradient noise, roughly -1..1. */
  get(x, y, period = 256) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const { gx, gy } = this;
    const a = this.hash(x0, y0, period), b = this.hash(x0 + 1, y0, period);
    const c = this.hash(x0, y0 + 1, period), d = this.hash(x0 + 1, y0 + 1, period);
    const na = gx[a] * fx + gy[a] * fy;
    const nb = gx[b] * (fx - 1) + gy[b] * fy;
    const nc = gx[c] * fx + gy[c] * (fy - 1);
    const nd = gx[d] * (fx - 1) + gy[d] * (fy - 1);
    const top = na + u * (nb - na);
    return top + v * (nc + u * (nd - nc) - top);
  }

  fbm(x, y, octaves, period = 256, gain = 0.5) {
    let sum = 0, amp = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.get(x, y, period);
      norm += amp;
      amp *= gain; x *= 2; y *= 2; period = Math.min(period * 2, 256);
    }
    return sum / norm;
  }

  /** Sharp-crested noise, 0..1. Each octave is weighted by the one before, so valleys stay smooth. */
  ridged(x, y, octaves, period = 256) {
    let sum = 0, amp = 0.5, weight = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      let n = 1 - Math.abs(this.get(x, y, period));
      n *= n * weight;
      weight = Math.min(1, n * 1.8);
      sum += n * amp; norm += amp;
      amp *= 0.5; x = x * 2 + 17.3 * (period === 256); y = y * 2 + 9.1 * (period === 256);
      period = Math.min(period * 2, 256);
    }
    return sum / norm;
  }

  /** Cellular noise: writes [nearest distance, gap to the second nearest, cell id 0..1] to out. */
  cell(x, y, period, out) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    let d1 = 9, d2 = 9, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const h = this.hash(x0 + i, y0 + j, period), k = this.perm[h + 71];
      const dx = x0 + i + h / 255 - x, dy = y0 + j + k / 255 - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < d1) { d2 = d1; d1 = d; id = h / 255; } else if (d < d2) d2 = d;
    }
    out[0] = d1; out[1] = d2 - d1; out[2] = id;
    return out;
  }
}

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
