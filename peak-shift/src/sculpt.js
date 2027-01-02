import * as THREE from 'three';

/* A small sculpting kit: shapes are described as distance fields, melted together, then turned into smooth meshes. */
const len = Math.hypot;
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);
export const ellipsoid = (x, y, z, cx, cy, cz, rx, ry, rz) => { const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, k0 = len(a, b, c), k1 = len(a / rx, b / ry, c / rz); return k1 < 1e-6 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1; };
export const boxy = (x, y, z, cx, cy, cz, hx, hy, hz, r) => { const a = Math.abs(x - cx) - hx + r, b = Math.abs(y - cy) - hy + r, c = Math.abs(z - cz) - hz + r; return len(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r; };
/** A limb: thickness runs from ra to rb between two points, with an optional swell in the middle. */
export function limb(x, y, z, a, b, ra, rb, swell = 0) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return len(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t + swell * Math.sin(t * Math.PI));
}

/** Naive surface nets: one vertex per crossed cell, placed at the mean crossing, normals from the field itself.
    mirror builds only the x >= 0 half and reflects it. */
export function sculpt(field, min, max, step, { mirror = false } = {}) {
  const lo = [...min]; if (mirror) lo[0] = -step * 1.5;
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - lo[i]) / step) + 2), [nx, ny, nz] = n, sx = 1, sy = nx, sz = nx * ny;
  const f = new Float32Array(nx * ny * nz), id = new Int32Array(nx * ny * nz).fill(-1);
  /* first a coarse look: blocks far from the surface are filled in one go, so fine detail costs little */
  const B = 5, probe = (i, j, k) => field(mirror ? Math.abs(lo[0] + i * step) : lo[0] + i * step, lo[1] + j * step, lo[2] + k * step);
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const d = probe(bi + B / 2 - 0.5, bj + B / 2 - 0.5, bk + B / 2 - 0.5), far = Math.abs(d) > step * B * 1.9;
    for (let k = bk; k < Math.min(nz, bk + B); k++) for (let j = bj; j < Math.min(ny, bj + B); j++) for (let i = bi; i < Math.min(nx, bi + B); i++) f[i + j * sy + k * sz] = far ? d : probe(i, j, k);
  }
  const P = [], I = [], corner = []; for (let c = 0; c < 8; c++) corner.push([(c & 1), (c >> 1) & 1, (c >> 2) & 1]);
  const edges = []; for (let a = 0; a < 8; a++) for (const d of [1, 2, 4]) if (!(a & d)) edges.push([a, a | d]);
  const offs = corner.map(([a, b, c]) => a * sx + b * sy + c * sz);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = i + j * sy + k * sz; let inside = 0; for (let c = 0; c < 8; c++) if (f[v + offs[c]] < 0) inside++;
    if (!inside || inside === 8) continue;
    let x = 0, y = 0, z = 0, m = 0;
    for (const [a, b] of edges) {
      const fa = f[v + offs[a]], fb = f[v + offs[b]]; if ((fa < 0) === (fb < 0)) continue;
      const t = fa / (fa - fb), A = corner[a], B = corner[b]; x += A[0] + (B[0] - A[0]) * t; y += A[1] + (B[1] - A[1]) * t; z += A[2] + (B[2] - A[2]) * t; m++;
    }
    id[v] = P.length / 3; P.push(lo[0] + (i + x / m) * step, lo[1] + (j + y / m) * step, lo[2] + (k + z / m) * step);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v = i + j * sy + k * sz, s = f[v] < 0;
    for (const [d, a, b] of [[sx, sy, sz], [sy, sz, sx], [sz, sx, sy]]) {
      if (s === (f[v + d] < 0)) continue;
      const q = [id[v - a - b], id[v - b], id[v], id[v - a]]; if (q.some((w) => w < 0)) continue;
      if (s) I.push(q[0], q[1], q[2], q[0], q[2], q[3]); else I.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
  }
  const at = (x, y, z) => field(mirror ? Math.abs(x) : x, y, z), N = new Float32Array(P.length), e = step * 0.5;
  for (let v = 0; v < P.length; v += 3) {
    let [x, y, z] = [P[v], P[v + 1], P[v + 2]], gx, gy, gz;
    for (let pass = 0; pass < 2; pass++) {       // slide each vertex onto the true surface
      gx = at(x + e, y, z) - at(x - e, y, z); gy = at(x, y + e, z) - at(x, y - e, z); gz = at(x, y, z + e) - at(x, y, z - e); const g = len(gx, gy, gz) || 1; gx /= g; gy /= g; gz /= g;
      if (!pass) { const d = Math.max(-step * 0.6, Math.min(step * 0.6, at(x, y, z))); x -= gx * d; y -= gy * d; z -= gz * d; }
    }
    P[v] = x; P[v + 1] = y; P[v + 2] = z; N[v] = gx; N[v + 1] = gy; N[v + 2] = gz;
  }
  let pos = P, nor = Array.from(N), idx = I;
  if (mirror) {        // keep the right half, reflect it, and close the seam on x = 0
    const keep = [], count = P.length / 3, side = []; for (let v = 0; v < count; v++) { side.push(P[v * 3] > step * 0.25); if (!side[v]) { P[v * 3] = 0; nor[v * 3] = 0; } }
    for (let t = 0; t < I.length; t += 3) if (side[I[t]] || side[I[t + 1]] || side[I[t + 2]]) keep.push(I[t], I[t + 1], I[t + 2]);
    pos = P.slice(); nor = nor.slice(); for (let v = 0; v < count; v++) { pos.push(-P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); nor.push(-nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]); }
    idx = keep.slice(); for (let t = 0; t < keep.length; t += 3) idx.push(keep[t] + count, keep[t + 2] + count, keep[t + 1] + count);
  }
  /* drop vertices no triangle uses */
  const map = new Int32Array(pos.length / 3).fill(-1), op = [], on = []; let c = 0;
  idx = idx.map((v) => { if (map[v] < 0) { map[v] = c++; op.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); on.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]); } return map[v]; });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(op, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(on, 3)); g.setIndex(idx); return g;
}
