import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { outline } from './style.js';

/* Axes for every vehicle: +Z forward, +Y up, +X left, ground at y = 0. Metres. */
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
const PI = Math.PI;

/* ---------- geometry kit ---------- */

/** Box-projected UVs in metres, so every panel shares one texel density. */
function projectUV(g) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  const a = V(), b = V(), c = V(), n = V();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.subVectors(b, a).cross(c.clone().sub(a));
    const x = Math.abs(n.x), y = Math.abs(n.y), z = Math.abs(n.z);
    [a, b, c].forEach((q, k) => {
      const w = (i + k) * 2;
      if (x >= y && x >= z) { uv[w] = q.z; uv[w + 1] = q.y; } else if (y >= z) { uv[w] = q.x; uv[w + 1] = q.z; } else { uv[w] = q.x; uv[w + 1] = q.y; }
    });
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Collects parts by material and merges each material into one mesh. */
export class Kit {
  constructor() { this.parts = new Map(); }
  add(mat, geometry, { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], keepUV = false } = {}) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.applyMatrix4(new THREE.Matrix4().compose(V(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), V(...s)));
    if (!keepUV || !g.attributes.uv) projectUV(g);
    if (!this.parts.has(mat)) this.parts.set(mat, []);
    this.parts.get(mat).push(g);
    return this;
  }
  /** Same part on the left and right, turned (not mirrored), for parts symmetrical front to back. */
  pair(mat, geometry, o) {
    const [x, y, z] = o.p, [a, b, c] = o.r || [0, 0, 0];
    return this.add(mat, geometry, o).add(mat, geometry, { ...o, p: [-x, y, z], r: [a, -b, -c] });
  }
  build(materials, parent, { cast = true, ink = null } = {}) {
    const out = {};
    for (const [name, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list), materials[name]);
      mesh.name = name; mesh.castShadow = cast; mesh.receiveShadow = true;
      parent.add(mesh); out[name] = mesh;
      list.forEach((g) => g.dispose());
    }
    /* one ink hull for everything built here, or only for the named materials */
    if (ink !== false) { const g = new THREE.Group(); for (const [name, mesh] of Object.entries(out)) if (!ink || ink.includes(name)) g.children.push(mesh); outline(g); const hull = g.children.find((o) => o.userData.ink); g.children.length = 0; if (hull) parent.add(hull); }
    return out;
  }
}

export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const cyl = (r, len, seg = 16, r2 = r) => new THREE.CylinderGeometry(r2, r, len, seg);

/** Box with chamfered edges, which catch highlights the way pressed metal does. */
export function slab(w, h, d, c = 0.012) {
  c = Math.min(c, w / 2.2, h / 2.2, d / 2.2);
  const s = new THREE.Shape(), x = w / 2 - c, y = h / 2 - c;
  s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * c, bevelEnabled: true, bevelThickness: c, bevelSize: c, bevelSegments: 3, curveSegments: 1 });
  return toCreasedNormals(g.translate(0, 0, -(d / 2 - c)), 0.75);        // round shoulders, flat faces
}

/** Rounded plate lying in XZ. */
export function plate(w, d, h, radius, bevel = 0.015) {
  const s = new THREE.Shape(), x = w / 2 - bevel, y = d / 2 - bevel, r = radius;
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  const g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
  return g.rotateX(-PI / 2).translate(0, bevel - h / 2, 0);
}

/** Bent steel tube: straight runs joined by rounded corners. */
export function pipe(points, radius, { bend = 0.07, seg = 10, closed = false } = {}) {
  const path = new THREE.CurvePath(), pts = points.map((p) => V(...p)), n = pts.length;
  let from = pts[0];
  for (let i = 1; i < n - 1; i++) {
    const inn = pts[i - 1].clone().sub(pts[i]), out = pts[i + 1].clone().sub(pts[i]);
    const b = Math.min(bend, inn.length() * 0.48, out.length() * 0.48);
    const a = pts[i].clone().add(inn.setLength(b)), c = pts[i].clone().add(out.setLength(b));
    path.add(new THREE.LineCurve3(from, a));
    path.add(new THREE.QuadraticBezierCurve3(a, pts[i], c));
    from = c;
  }
  path.add(new THREE.LineCurve3(from, pts[n - 1]));
  const list = [];
  for (const c of path.curves) {
    const tube = new THREE.TubeGeometry(c, c.isLineCurve3 ? 1 : 6, radius, seg, closed);
    list.push(tube);
  }
  const ends = [[pts[0], pts[1]], [pts[n - 1], pts[n - 2]]];
  for (const [p] of ends) {
    const cap = new THREE.SphereGeometry(radius, seg, 6);
    cap.translate(p.x, p.y, p.z); list.push(cap);
  }
  return mergeGeometries(list);
}

/** Square-section beam between two points (pillars, brackets). */
export function beam(a, b, w, d, c = 0.01) {
  const A = V(...a), B = V(...b), dir = B.clone().sub(A), len = dir.length();
  const g = slab(w, d, len, c), m = new THREE.Matrix4().lookAt(B, A, Math.abs(dir.y) > len * 0.9 ? V(0, 0, 1) : V(0, 1, 0));
  const mid = A.add(B).multiplyScalar(0.5);
  return g.applyMatrix4(m).translate(mid.x, mid.y, mid.z);
}

/** Surface from a function (s, t) -> [x, y, z], with smooth normals. flip turns it to face the other way. */
export function surface(fn, ns, nt, flip = false) {
  const P = [], I = [], ss = Array.isArray(ns) ? ns : Array.from({ length: ns + 1 }, (_, i) => i / ns);
  const nS = ss.length - 1;
  for (const s of ss) for (let j = 0; j <= nt; j++) P.push(...fn(s, j / nt));
  for (let i = 0; i < nS; i++) for (let j = 0; j < nt; j++) {
    const a = i * (nt + 1) + j, b = a + nt + 1;
    if (flip) I.push(a, a + 1, b, b, a + 1, b + 1); else I.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I); g.computeVertexNormals();
  return g;
}


/** Lets mountain and tree shade, baked into the ground, darken a moving object too. */
export function sunlit(material, sun) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.uSun = sun;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n uniform float uSun;')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(/getDirectionalLightInfo\( directionalLight, directLight \);/, '$&\n directLight.color *= uSun;'));
  };
  const glints = material.onBeforeCompile;             // the brightest highlights on paint, chrome and lenses flare
  material.onBeforeCompile = (shader, renderer) => { glints.call(material, shader, renderer); shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a *= 1.0 - 0.55 * smoothstep(1.3, 3.2, max(gl_FragColor.r, gl_FragColor.g));'); };
  material.customProgramCacheKey = () => `${key}|sunlit`;
  return material;
}
