import { ShaderChunk, FogExp2, Color } from 'three';
import { SUN_DIR, FOG } from './config.js';

const f = (n) => { const s = String(n); return /[.e]/.test(s) ? s : s + '.0'; };

/** Haze colour seen along a direction. The sky dome uses the same function at its horizon,
    so distant peaks dissolve into the sky with no visible line. */
export const HAZE_GLSL = /* glsl */`
  const vec3 SUN_DIR = vec3(${SUN_DIR.toArray().map(f).join(',')});
  vec3 hazeColor(vec3 dir) {
    float s = max(dot(dir, SUN_DIR), 0.0);
    vec3 c = mix(vec3(0.34, 0.60, 0.95), vec3(0.56, 0.72, 0.92), s);
    return c + vec3(1.0, 0.72, 0.42) * (0.34 * pow(s, 5.0) + 0.25 * pow(s, 24.0));
  }
`;

/** Replaces Three's flat fog with an exact integral of exponentially thinning air.
    Must run before any material compiles. */
export function installHeightFog(scene) {
  ShaderChunk.fog_pars_vertex = /* glsl */`
    #ifdef USE_FOG
      varying vec3 vFogRay;
    #endif`;
  ShaderChunk.fog_vertex = /* glsl */`
    #ifdef USE_FOG
      vFogRay = mvPosition.xyz * mat3(viewMatrix);   // camera-to-vertex, world axes
    #endif`;
  ShaderChunk.fog_pars_fragment = /* glsl */`
    #ifdef USE_FOG
      uniform vec3 fogColor;
      uniform float fogDensity;
      varying vec3 vFogRay;
      ${HAZE_GLSL}
      vec3 applyHeightFog(vec3 color) {
        float dist = length(vFogRay);
        float ky = vFogRay.y * ${f(FOG.falloff)};
        float slab = abs(ky) < 1e-3 ? 1.0 - 0.5 * ky : (1.0 - exp(-ky)) / ky;
        float start = exp(-max(cameraPosition.y - ${f(FOG.baseHeight)}, -40.0) * ${f(FOG.falloff)});
        float depth = fogDensity * start * slab * dist;
        return mix(color, hazeColor(vFogRay / max(dist, 1e-3)) * fogColor, 1.0 - exp(-depth));
      }
    #endif`;
  ShaderChunk.fog_fragment = /* glsl */`
    #ifdef USE_FOG
      gl_FragColor.rgb = applyHeightFog(gl_FragColor.rgb);
    #endif`;
  scene.fog = new FogExp2(new Color(1, 1, 1), FOG.density);
  return scene.fog;
}
