import * as THREE from 'three';
import { HAZE_GLSL } from './fog.js';

const SKY_GLSL = /* glsl */`
  ${HAZE_GLSL}
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), q = fract(p); q = q * q * (3.0 - 2.0 * q);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), q.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), q.x), q.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.7; a *= 0.5; }
    return s;
  }
  vec3 alpineSky(vec3 d) {
    float up = max(d.y, 0.0);
    float s = max(dot(d, SUN_DIR), 0.0);
    vec3 zenith = vec3(0.012, 0.085, 0.42), mid = vec3(0.045, 0.27, 0.86);
    vec3 c = mix(mid, zenith, smoothstep(0.12, 0.85, up));
    c = mix(hazeColor(d), c, 1.0 - exp(-up * 7.5));

    // high cirrus, combed by the wind, plus thin broken cloud
    vec2 p = d.xz / (up + 0.16);
    float warp = fbm(p * 1.3);
    float cirrus = smoothstep(0.50, 0.95, fbm(vec2(p.x * 0.75 + p.y * 0.35, p.y * 3.2 - p.x * 1.1) + warp * 1.7));
    float puffs = smoothstep(0.54, 0.80, fbm(p * 1.05 + vec2(7.3, 2.1)));
    float cloud = clamp(cirrus * 0.55 + puffs * 0.55, 0.0, 1.0) * smoothstep(0.03, 0.22, up);
    vec3 lit = vec3(0.92, 0.96, 1.02) + vec3(1.0, 0.78, 0.52) * (0.9 * pow(s, 8.0) + 2.2 * pow(s, 60.0));
    c = mix(c, lit, cloud * 0.8);

    // forward-scattered light around the sun
    c += vec3(1.0, 0.80, 0.56) * (0.22 * pow(s, 10.0) + 0.9 * pow(s, 90.0) + 3.0 * pow(s, 900.0));

    // below the horizon: sunlit snow, which bounces light up into paint and steel
    vec3 snow = mix(vec3(0.60, 0.71, 0.88), vec3(0.95, 0.92, 0.90), 0.45 + 0.4 * s);
    return mix(c, snow * 0.82, smoothstep(0.0, -0.10, d.y));
  }
`;

function bakeEquirect(renderer, width, height) {
  const target = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.LinearSRGBColorSpace,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false, generateMipmaps: false,
  });
  target.texture.mapping = THREE.EquirectangularReflectionMapping;
  const material = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      ${SKY_GLSL}
      void main() {
        float phi = (vUv.x - 0.5) * 6.28318530718, theta = (vUv.y - 0.5) * 3.14159265359;
        gl_FragColor = vec4(alpineSky(vec3(cos(theta) * cos(phi), sin(theta), cos(theta) * sin(phi))), 1.0);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(quad, new THREE.Camera());
  renderer.setRenderTarget(before);
  material.dispose();
  quad.geometry.dispose();
  return target;
}

/** Bakes the HDR panorama once, lights the scene with it, and returns the visible dome. */
export function createSky(renderer, scene) {
  const panorama = bakeEquirect(renderer, 2048, 1024);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(panorama.texture);
  pmrem.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.92;

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
      uniforms: { tSky: { value: panorama.texture } },
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position.z = gl_Position.w * 0.999999;
        }`,
      // The disc is drawn analytically, so it stays sharp at any screen resolution.
      fragmentShader: /* glsl */`
        uniform sampler2D tSky;
        varying vec3 vDir;
        ${HAZE_GLSL}
        void main() {
          vec3 d = normalize(vDir);
          vec2 uv = vec2(atan(d.z, d.x) * 0.15915494309 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830988618 + 0.5);
          vec3 c = texture2D(tSky, uv).rgb;
          float angle = length(cross(d, SUN_DIR));
          if (dot(d, SUN_DIR) > 0.0) {
            c += vec3(1.0, 0.94, 0.82) * 42.0 * (1.0 - smoothstep(0.0105, 0.0122, angle));
            c += vec3(1.0, 0.84, 0.62) * (2.6 * exp(-angle * 62.0) + 0.5 * exp(-angle * 15.0));
          }
          // triangular dither hides banding in the long gradients
          float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float rim = dot(d, SUN_DIR) > 0.0 ? (1.0 - smoothstep(0.011, 0.024, angle)) + 1.1 * exp(-angle * 9.0) : 0.0;   // the sun and the glare around it feed the bloom
          gl_FragColor = vec4(c * (1.0 + (n - 0.5) * 0.012), 1.0 - min(0.5, 0.22 * rim));
        }`,
    }),
  );
  dome.name = 'sky';
  dome.frustumCulled = false;
  dome.renderOrder = 10;   // after opaque objects, so hidden sky pixels cost nothing
  scene.add(dome);

  return { dome, panorama: panorama.texture, environment: environment.texture, dispose() { panorama.dispose(); environment.dispose(); } };
}
