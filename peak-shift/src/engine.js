import * as THREE from 'three';
import { SUN_DIR } from './config.js';
import { installHeightFog } from './fog.js';
import { createSky } from './sky.js';
import { createPost } from './post.js';
import { installStyle, releaseInk } from './style.js';
import { createTerrain } from './terrain.js';

const SHADOW_HALF = 6.2;     // metres each side of the rider: small, so every shadow texel counts
const SHADOW_BACK = 45;

function createSun(scene, mapSize) {
  const light = new THREE.DirectionalLight(0xffe2bd, 4.3);
  light.castShadow = true;
  const { shadow } = light, cam = shadow.camera;
  shadow.mapSize.set(mapSize, mapSize);
  cam.left = cam.bottom = -SHADOW_HALF; cam.right = cam.top = SHADOW_HALF;
  cam.near = 1; cam.far = SHADOW_BACK * 2;
  shadow.bias = -0.0002; shadow.normalBias = 0.012; shadow.radius = 2.2;
  scene.add(light, light.target);

  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
  const up = new THREE.Vector3().crossVectors(SUN_DIR, right).normalize();
  const centre = new THREE.Vector3(), texel = () => (SHADOW_HALF * 2) / shadow.mapSize.x;
  return {
    light,
    setMapSize(n) { if (shadow.mapSize.x === n) return; shadow.mapSize.set(n, n); shadow.map?.dispose(); shadow.map = null; },
    /** Keeps the frustum on the target, moving in whole texels so shadow edges do not crawl. */
    follow(position) {
      const t = texel(), a = Math.round(position.dot(right) / t) * t, b = Math.round(position.dot(up) / t) * t;
      // shifted down-sun, because that is where the shadow falls
      centre.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(SUN_DIR, position.dot(SUN_DIR));
      light.target.position.copy(centre);
      light.position.copy(centre).addScaledVector(SUN_DIR, SHADOW_BACK);
      light.target.updateMatrixWorld();
    },
  };
}

/* Lowers the resolution when frames run late and tries it higher again after a long smooth spell.
   If even the lowest setting brings nothing (a phone capped at 30 fps to save power), it gives the sharpness back. */
function createResolutionGovernor(apply) {
  const WINDOW = 50, SLOW = 1 / 48, SMOOTH = 1 / 57;
  let ratio = 1, top = 1, low = 1, ceiling = 1, frames = 0, sum = 0, good = 0, first = null, resting = false, skip = 20;
  return {
    get ratio() { return ratio; },
    reset(max, min) { top = ceiling = ratio = max; low = Math.min(min, max); frames = sum = good = 0; first = null; resting = false; skip = 20; },
    /** Frames just after a pause, a rotation or a change say nothing about the real load. */
    settle() { skip = 20; frames = sum = 0; },
    sample(dt) {
      if (dt > 0.25) { this.settle(); return; }
      if (skip > 0) { skip--; return; }
      frames++; sum += dt;
      if (frames < WINDOW) return;
      const mean = sum / frames; frames = sum = 0;
      if (mean > SLOW && !resting && ratio > low) {
        first ||= { ratio, mean }; good = 0;
        ceiling = ratio; ratio = Math.max(low, ratio * 0.86); skip = 20; apply();
      } else if (mean > SLOW && !resting && first && first.mean - mean < mean * 0.06) {
        ratio = ceiling = first.ratio; resting = true; skip = 20; apply();
      } else if (mean < SMOOTH && ratio < top) {
        if (++good < (ratio * 1.1 < ceiling * 0.98 ? 8 : 40)) return;      // about 7 s, or 35 s before retrying a level that failed
        good = 0; first = null; ratio = Math.min(top, ratio * 1.1); skip = 20; apply();
      } else if (mean >= SMOOTH) good = 0;
    },
  };
}

/** Frees the GPU memory behind everything in a scene, each resource once. */
function disposeScene(scene) {
  const seen = new Set();
  const free = (x) => { if (x && !seen.has(x)) { seen.add(x); x.dispose(); } };
  const textures = (bag) => { for (const v of Object.values(bag)) { const t = v?.isTexture ? v : v?.value?.isTexture ? v.value : null; if (t) free(t); } };
  scene.traverse((o) => {
    if (o.geometry) free(o.geometry);
    for (const m of [o.material].flat()) if (m) { textures(m); if (m.uniforms) textures(m.uniforms); free(m); }
    if (o.isInstancedMesh) o.dispose();
    if (o.isSkinnedMesh) o.skeleton.dispose();
    if (o.isLight && o.shadow) o.shadow.dispose();
  });
  scene.environment = null; scene.clear();
}

/** What the camera can see, a little wider than the lens so quick turns never show a gap.
    Everything that stands in the world asks this before it is drawn. */
function createView() {
  const frustum = new THREE.Frustum(), lens = new THREE.PerspectiveCamera(), m = new THREE.Matrix4(), dir = new THREE.Vector3(), turn = new THREE.Vector3(0, 0, 0);
  return {
    turned: 1,
    update(camera) {
      const wide = Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect) + 0.12, tall = camera.fov * Math.PI / 360 + 0.10;
      lens.fov = tall * 360 / Math.PI; lens.aspect = Math.tan(wide) / Math.tan(tall); lens.near = camera.near; lens.far = camera.far; lens.updateProjectionMatrix();
      camera.updateMatrixWorld(); frustum.setFromProjectionMatrix(m.multiplyMatrices(lens.projectionMatrix, camera.matrixWorldInverse));
      camera.getWorldDirection(dir); this.turned += dir.distanceTo(turn); turn.copy(dir);
    },
    sees: (sphere) => frustum.intersectsSphere(sphere),
  };
}

export async function createEngine(canvas, report, { preset, signal }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.84;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.15, 3200);
  installHeightFog(scene); installStyle();

  report(0.02, 'Lighting the sky', 'sky'); await new Promise((r) => setTimeout(r, 30));
  const sky = createSky(renderer, scene);
  const terrain = await createTerrain((v, text, stage) => report(0.05 + v * 0.69, text, stage));
  scene.add(terrain.group);

  const view = createView();
  const focus = new THREE.Vector3();                     // where the shadow frustum sits
  const sun = createSun(scene, preset.shadowMap);

  let paused = true, disposed = false, width = 0, height = 0, last = 0, lens = 50, post = null, active = null;
  const governor = createResolutionGovernor(resize), updates = new Set();

  function resize() {
    if (disposed || !post) return;
    width = canvas.clientWidth || innerWidth; height = canvas.clientHeight || innerHeight;
    camera.aspect = width / height;
    // portrait keeps enough width to frame the rider; landscape keeps a natural lens
    const wide = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(45) / 2) / camera.aspect);
    lens = camera.aspect < 1 ? Math.min(74, THREE.MathUtils.radToDeg(wide)) : 50; camera.fov = lens;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(governor.ratio);
    renderer.setSize(width, height, false);
    post.setSize(width, height, governor.ratio);
    if (paused && active) post.render(0);               // a resized canvas is blank until it is drawn again
  }
  function setPreset(p) {
    if (p !== active) {
      const old = post;
      governor.reset(Math.min(window.devicePixelRatio || 1, p.maxPixelRatio), p.minPixelRatio);
      renderer.setPixelRatio(governor.ratio);
      renderer.setSize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight, false);
      post = createPost(renderer, scene, camera, p); old?.dispose();
      sun.setMapSize(p.shadowMap); active = p;
    }
    resize();
  }

  function frame(now) {
    const real = last ? (now - last) / 1000 : 1 / 60; last = now;
    const dt = Math.min(real, 0.05);
    for (const fn of updates) fn(dt, now / 1000);
    terrain.update(camera, view);
    sun.follow(focus);
    post.render(dt);
    governor.sample(real);
  }
  function loop() {
    const go = !paused && !disposed && !document.hidden;
    last = 0; governor.settle(); renderer.setAnimationLoop(go ? frame : null);
  }
  const watcher = new ResizeObserver(() => { governor.settle(); resize(); });
  watcher.observe(canvas);
  document.addEventListener('visibilitychange', loop, { signal });

  return {
    renderer, scene, camera, sky, sun, terrain, view, focus, governor, resize, setPreset,
    get post() { return post; }, get lens() { return lens; }, get paused() { return paused; },
    onUpdate(fn) { updates.add(fn); return () => updates.delete(fn); },
    setPaused(on) { if (paused === on) return; paused = on; loop(); },
    async start() {
      if (!post) setPreset(preset);
      await renderer.compileAsync(scene, camera);
      if (disposed) return;
      paused = false; loop();
    },
    /** Returns every buffer, texture, target and shader program to the driver. */
    dispose() {
      if (disposed) return;
      disposed = true; renderer.setAnimationLoop(null); watcher.disconnect(); updates.clear();
      post?.dispose(); sky.dispose(); terrain.dispose(); disposeScene(scene); releaseInk();
      renderer.renderLists.dispose(); renderer.resetState(); renderer.dispose();
    },
  };
}
