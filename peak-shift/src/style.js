import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { SUN_DIR } from './config.js';

const sun = `vec3(${SUN_DIR.toArray().map((v) => v.toFixed(5)).join(',')})`;

/** Gives every lit material a drawn look on top of its PBR textures: sunlight falls in three soft-edged tones,
    and edges facing away from the eye catch a clean rim. Each material can set its own TOON and RIM amounts.
    Must run before anything compiles, and is safe to run again. */
export function installStyle() {
  const C = THREE.ShaderChunk;
  if (!C.lights_physical_pars_fragment.includes('celTone')) {
    C.lights_physical_pars_fragment = `
      #ifndef TOON
        #define TOON 0.42
      #endif
      #ifndef RIM
        #define RIM 0.0
      #endif
      float celTone(float x) {
        float s = smoothstep(0.03, 0.09, x) * 0.40 + smoothstep(0.34, 0.41, x) * 0.32 + smoothstep(0.70, 0.78, x) * 0.28;
        return mix(x, s, TOON);
      }
      ${C.lights_physical_pars_fragment.replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );', 'float dotNL = celTone( saturate( dot( geometryNormal, directLight.direction ) ) );')}`;
    C.lights_fragment_end += `
      #ifdef STANDARD
        if (RIM > 0.0) {
          vec3 sunV = normalize((viewMatrix * vec4(${sun}, 0.0)).xyz);
          float edge = 1.0 - saturate(dot(normal, geometryViewDir)), lit = smoothstep(-0.35, 0.65, dot(normal, sunV));
          float line = smoothstep(0.58, 0.80, edge) * 0.65 + edge * edge * edge * 0.35;
          reflectedLight.directSpecular += line * RIM * mix(vec3(0.16, 0.34, 0.62), vec3(1.35, 1.05, 0.72), lit);
        }
      #endif`;
  }
}

/** Sets how strongly a material takes the drawn look. */
export function look(material, toon, rim) { material.defines = { ...material.defines, TOON: toon.toFixed(2), RIM: rim.toFixed(2) }; return material; }

/* ---------- ink line ---------- */
export const ink = { width: { value: 0.006 } };
function createInk() {
  const m = new THREE.MeshBasicMaterial({ color: 0x07121f, side: THREE.BackSide, fog: false });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uInk = ink.width;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n uniform float uInk;').replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normalize(normal) * uInk;');
  };
  m.customProgramCacheKey = () => 'peakshift-ink'; return m;
}
let shared = null;
export const inkMaterial = () => (shared ||= createInk());
export const releaseInk = () => { shared?.dispose(); shared = null; };

/** Adds one dark hull behind all meshes sitting directly in a group, so the group reads as one crisp silhouette. */
export function outline(group) {
  const parts = [];
  for (const o of group.children) {
    if (!o.isMesh || o.isSkinnedMesh || o.userData.ink) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', o.geometry.attributes.position.clone()); if (o.geometry.index) g.setIndex(o.geometry.index.clone());
    o.updateMatrix(); g.applyMatrix4(o.matrix); parts.push(g.index ? g.toNonIndexed() : g);
  }
  if (parts.length) {
    const g = mergeVertices(mergeGeometries(parts), 1e-3); g.computeVertexNormals();
    const hull = new THREE.Mesh(g, inkMaterial()); hull.userData.ink = true; hull.name = 'ink'; group.add(hull); parts.forEach((p) => p.dispose());
  }
  return group;
}

/** Paints crisp panels in the fragment shader from the unposed position, so edges stay sharp at any distance.
    The GLSL body may set: c (linear colour), rough, metal, glow. It can read p (bind position) and q (|x|, y, z). */
export function zoned(material, key, body) {
  const before = material.onBeforeCompile, old = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n varying vec3 vBind;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vBind = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBind; float zRough = 0.7, zMetal = 0.0; vec3 zGlow = vec3(0.0);
        float band(float d, float w) { float a = fwidth(d) * 0.8 + 1e-5; return 1.0 - smoothstep(w - a, w + a, abs(d)); }
        float side(float d) { float a = fwidth(d) * 0.8 + 1e-5; return smoothstep(-a, a, d); }
        float zh(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float zn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(zh(i), zh(i + vec3(1,0,0)), f.x), mix(zh(i + vec3(0,1,0)), zh(i + vec3(1,1,0)), f.x), f.y), mix(mix(zh(i + vec3(0,0,1)), zh(i + vec3(1,0,1)), f.x), mix(zh(i + vec3(0,1,1)), zh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        { vec3 p = vBind, q = vec3(abs(p.x), p.y, p.z), c = diffuseColor.rgb; float rough = 0.7, metal = 0.0; vec3 glow = vec3(0.0);
          ${body}
          diffuseColor.rgb = c; zRough = rough; zMetal = metal; zGlow = glow; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = zRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = zMetal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += zGlow;');
  };
  material.customProgramCacheKey = () => `${old}|zone-${key}`; return material;
}
