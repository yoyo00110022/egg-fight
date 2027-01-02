import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SUN_DIR } from './config.js';

/** Lets a material glow. Everything else, including sunlit snow and sun glints on chrome, never blooms.
    The flag travels in the HDR buffer's alpha channel, so it needs no second scene render
    and a lamp hidden behind the rider or a ridge is hidden from the bloom as well. */
export function markBloom(material, amount = 1) {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const level = amount.toFixed(3);
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>\n gl_FragColor.a = 1.0 - ${level};`,
    );
  };
  material.customProgramCacheKey = () => `${key}|bloom${level}`;
  material.needsUpdate = true;
  return material;
}

const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Sun shafts and lens in one pass. Only light far brighter than sunlit snow streaks, so trees and ridges cut
    real gaps into the beams. The lens part adds edge softness, a hint of fringing and a vignette with speed. */
class AtmospherePass extends Pass {
  constructor(camera, steps, lens) {
    super();
    this.camera = camera; this.sun = new THREE.Vector3(); this.speed = 0; this.flash = 0; this.save = 0; this.hit = 0; this.wheel = 0;
    const opt = { type: THREE.HalfFloatType, depthBuffer: false };
    this.small = new THREE.WebGLRenderTarget(4, 4, opt); this.beams = new THREE.WebGLRenderTarget(4, 4, opt);
    const make = (uniforms, fragmentShader) => new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });
    this.pick = make({ tDiffuse: { value: null }, uSun: { value: new THREE.Vector2() }, uAspect: { value: 1 } }, `
      uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uAspect; varying vec2 vUv;
      void main() {
        vec3 c = min(texture2D(tDiffuse, vUv).rgb, vec3(14.0)); float l = dot(c, vec3(0.3, 0.5, 0.2));
        float near = 1.0 - smoothstep(0.05, 0.42, length((vUv - uSun) * vec2(uAspect, 1.0)));
        gl_FragColor = vec4(c * smoothstep(1.25, 2.6, l) * near, 1.0);
      }`);
    this.streak = make({ tPick: { value: this.small.texture }, uSun: { value: this.pick.uniforms.uSun.value } }, `
      uniform sampler2D tPick; uniform vec2 uSun; varying vec2 vUv;
      void main() {
        vec2 d = (uSun - vUv) / float(${steps}) * 0.92, p = vUv; vec3 sum = vec3(0.0); float w = 1.0, total = 0.0;
        p += d * 0.7 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        for (int i = 0; i < ${steps}; i++) { sum += texture2D(tPick, p).rgb * w; total += w; w *= 0.965; p += d; }
        gl_FragColor = vec4(sum / total, 1.0);
      }`);
    this.lens = make({ tDiffuse: { value: null }, tBeams: { value: this.beams.texture }, uBeam: { value: 0 }, uSpeed: { value: 0 }, uLens: { value: lens }, uFlash: { value: 0 }, uSave: { value: 0 }, uHit: { value: 0 }, uWheel: { value: 0 } }, `
      uniform sampler2D tDiffuse, tBeams; uniform float uBeam, uSpeed, uLens, uFlash, uSave, uHit, uWheel; varying vec2 vUv;
      void main() {
        vec2 q = vUv - 0.5; float r2 = dot(q, q);
        vec2 off = q * r2 * (0.004 + 0.014 * uSpeed) * uLens;
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        ${lens > 0.6 ? `
          c = vec3(texture2D(tDiffuse, vUv - off * 0.55).r, c.g, texture2D(tDiffuse, vUv + off * 0.55).b);
          vec3 soft = c; for (int i = 1; i <= 5; i++) soft += texture2D(tDiffuse, vUv - off * float(i) * 1.15).rgb;
          c = mix(c, soft / 6.0, smoothstep(0.10, 0.34, r2));` : ''}
        if (uWheel > 0.003) {         // gear wheel: the world rushes outward from the middle and goes quiet
          vec2 rush = q * uWheel * 0.030 * smoothstep(0.004, 0.16, r2); float jig = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec3 sum = c; for (int i = 0; i < 9; i++) sum += texture2D(tDiffuse, vUv - rush * (float(i) + jig)).rgb; c = mix(c, sum / 10.0, min(1.0, uWheel * 1.4));
          c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))) * vec3(0.72, 0.90, 1.18), uWheel * 0.42) * (1.0 - uWheel * (0.16 + 1.15 * r2));
        }
        vec2 px = 0.9 / vec2(textureSize(tBeams, 0));          // four soft taps melt the sampling noise
        vec3 beam = texture2D(tBeams, vUv + px * vec2(1.0, 0.4)).rgb + texture2D(tBeams, vUv + px * vec2(-0.4, 1.0)).rgb + texture2D(tBeams, vUv + px * vec2(-1.0, -0.4)).rgb + texture2D(tBeams, vUv + px * vec2(0.4, -1.0)).rgb;
        c += beam * 0.25 * uBeam;
        c *= 1.0 - r2 * (0.30 + 0.35 * uSpeed);
        c += vec3(1.0, 0.55, 0.22) * uFlash * smoothstep(0.10, 0.50, r2) * 0.20;
        if (uSave > 0.003) {          // slow motion: the edges fall into cool dusk, the middle stays true
          float ring = smoothstep(0.03, 0.30, r2) * uSave, l = dot(c, vec3(0.3, 0.55, 0.15));
          c = mix(c, vec3(0.16, 0.42, 1.05) * (l * 0.85 + 0.02), ring * 0.82); c += vec3(0.20, 0.62, 1.5) * uSave * exp(-pow((r2 - 0.235) * 30.0, 2.0)) * 0.16;
        }
        if (uHit > 0.003) { c *= 1.0 - smoothstep(0.02, 0.30, r2) * uHit * 0.92; c += vec3(0.9, 0.07, 0.03) * smoothstep(0.12, 0.40, r2) * uHit * uHit * 0.20; c = mix(c, c * 1.9 + 0.10, uHit * uHit * uHit * 0.55); }
        gl_FragColor = vec4(c, 1.0);
      }`);
    this.quad = new FullScreenQuad();
  }
  setSize(w, h) { const a = Math.max(2, w >> 2), b = Math.max(2, h >> 2); this.small.setSize(a, b); this.beams.setSize(a, b); this.pick.uniforms.uAspect.value = w / h; }
  render(renderer, writeBuffer, readBuffer) {
    const s = this.sun.copy(SUN_DIR).multiplyScalar(1000).add(this.camera.position).project(this.camera), facing = s.z < 1 ? 1 : 0;
    const edge = Math.max(Math.abs(s.x), Math.abs(s.y)), beam = facing * Math.min(1, Math.max(0, 1.9 - edge));
    this.pick.uniforms.uSun.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5);
    const draw = (material, target) => { this.quad.material = material; renderer.setRenderTarget(target); this.quad.render(renderer); };
    if (beam > 0) { this.pick.uniforms.tDiffuse.value = readBuffer.texture; draw(this.pick, this.small); draw(this.streak, this.beams); }
    const u = this.lens.uniforms; u.tDiffuse.value = readBuffer.texture; u.uBeam.value = beam * 0.55; u.uSpeed.value = this.speed; u.uFlash.value = this.flash; u.uSave.value = this.save; u.uHit.value = this.hit; u.uWheel.value = this.wheel;
    draw(this.lens, this.renderToScreen ? null : writeBuffer);
  }
  dispose() { for (const x of [this.small, this.beams, this.pick, this.streak, this.lens, this.quad]) x.dispose(); }
}

export function createPost(renderer, scene, camera, { msaa, bloomScale, shaftSteps, lens }) {
  const size = renderer.getSize(new THREE.Vector2());
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType, samples: Math.min(msaa, renderer.capabilities.maxSamples),
  }));
  composer.setPixelRatio(renderer.getPixelRatio());

  const scenePass = new RenderPass(scene, camera);
  scenePass.clearColor = new THREE.Color(0x000000);
  scenePass.clearAlpha = 1;
  composer.addPass(scenePass);

  const bloom = new UnrealBloomPass(size.clone(), 0.42, 0.62, 0);
  bloom.materialHighPassFilter.fragmentShader = /* glsl */`
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 t = texture2D(tDiffuse, vUv);
      float mask = clamp(1.0 - t.a, 0.0, 1.0), l = dot(t.rgb, vec3(0.3, 0.55, 0.15));
      gl_FragColor = vec4(min(t.rgb, vec3(20.0)) * mask * smoothstep(0.55, 1.25, l), 1.0);
    }`;
  bloom.materialHighPassFilter.needsUpdate = true;
  composer.addPass(bloom);
  const atmosphere = new AtmospherePass(camera, shaftSteps, lens);
  composer.addPass(atmosphere);
  const output = new OutputPass();
  // the alpha channel carried the glow mask, so the final image is made opaque again
  output.material.fragmentShader = output.material.fragmentShader.replace(
    'gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor = vec4( texture2D( tDiffuse, vUv ).rgb, 1.0 );');
  // after tone mapping: cleaner whites, deeper blues, stronger colour, a little extra snap in the midtones
  const grade = { value: new THREE.Vector4() }; output.material.uniforms.uGrade = grade;
  output.material.fragmentShader = output.material.fragmentShader.replace('void main()', 'uniform vec4 uGrade;\n void main()').replace(/}\s*$/, `
    vec3 g = gl_FragColor.rgb; float l = dot(g, vec3(0.2627, 0.678, 0.0593)), chroma = max(g.r, max(g.g, g.b)) - min(g.r, min(g.g, g.b));
    g = mix(vec3(l), g, 1.0 + 0.42 * (1.0 - chroma));
    g = mix(g, g * g * (3.0 - 2.0 * g), 0.42);
    g *= mix(vec3(1.0), vec3(0.965, 1.005, 1.03), smoothstep(0.35, 0.95, l)); g += vec3(-0.006, 0.0, 0.016) * (1.0 - smoothstep(0.0, 0.35, l));
    if (dot(abs(uGrade), vec4(1.0)) > 0.0) {       // the chosen look; all zero leaves the picture untouched
      float k = dot(g, vec3(0.2627, 0.678, 0.0593)); g = mix(vec3(k), g, 1.0 + uGrade.x);
      g *= mix(vec3(1.0), uGrade.y > 0.0 ? vec3(1.10, 0.985, 0.80) : vec3(0.84, 0.97, 1.13), abs(uGrade.y)); g = mix(g, g * g * (3.0 - 2.0 * g), uGrade.z);
      g += (uGrade.y > 0.0 ? vec3(0.085, 0.030, 0.045) : vec3(0.015, 0.040, 0.095)) * uGrade.w * (1.0 - smoothstep(0.0, 0.5, k));
    }
    gl_FragColor.rgb = clamp(g, 0.0, 1.0);
  }`);
  composer.addPass(output);

  return {
    composer, bloom, atmosphere, grade: grade.value,
    setSize(w, h, pixelRatio) {
      composer.setPixelRatio(pixelRatio); composer.setSize(w, h);
      if (bloomScale < 1) bloom.setSize(w * pixelRatio * bloomScale, h * pixelRatio * bloomScale);
    },
    render(dt) { composer.render(dt); },
    dispose() {
      composer.passes.forEach((pass) => pass.dispose()); bloom.materialHighPassFilter.dispose();
      composer.renderTarget1.dispose(); composer.renderTarget2.dispose(); composer.dispose();
    },
  };
}
