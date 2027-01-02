/* Peak Shift service worker.
   - App files: network first (3 s limit), cached copy when offline or slow.
   - Three.js from the CDN: cache first. Their URLs carry an exact version, so they never change.
   Raise VERSION whenever the APP list changes. */
const VERSION = 'v4';
const APP_CACHE = `peakshift-app-${VERSION}`;
const LIB_CACHE = 'peakshift-lib-three-0.170.0';
const CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0/';

const APP = [
  './', 'index.html', 'manifest.webmanifest',
  'src/main.js', 'src/game.js', 'src/engine.js', 'src/config.js', 'src/noise.js', 'src/fog.js', 'src/sky.js', 'src/post.js',
  'src/textures.js', 'src/route.js', 'src/terrain.js', 'src/scenery.js', 'src/kit.js', 'src/rider.js', 'src/vehicles.js',
  'src/specs.js', 'src/ride.js', 'src/flow.js', 'src/effects.js', 'src/cameras.js', 'src/controls.js', 'src/audio.js', 'src/hud.js', 'src/storage.js',
  'src/style.js', 'src/sculpt.js', 'src/fullscreen.js', 'src/ragdoll.js', 'src/icons.js', 'src/wheel.js', 'src/replay.js', 'src/vantage.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-192.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png',
];

const LIB = [
  'build/three.module.min.js',
  'examples/jsm/utils/BufferGeometryUtils.js',
  'examples/jsm/postprocessing/EffectComposer.js',
  'examples/jsm/postprocessing/Pass.js',
  'examples/jsm/postprocessing/MaskPass.js',
  'examples/jsm/postprocessing/ShaderPass.js',
  'examples/jsm/postprocessing/RenderPass.js',
  'examples/jsm/postprocessing/UnrealBloomPass.js',
  'examples/jsm/postprocessing/OutputPass.js',
  'examples/jsm/shaders/CopyShader.js',
  'examples/jsm/shaders/LuminosityHighPassShader.js',
  'examples/jsm/shaders/OutputShader.js',
].map((p) => CDN + p);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const app = await caches.open(APP_CACHE);
    await app.addAll(APP.map((u) => new Request(u, { cache: 'reload' })));
    const lib = await caches.open(LIB_CACHE);
    await Promise.all(LIB.map(async (u) => {
      if (!(await lib.match(u))) await lib.add(new Request(u, { mode: 'cors', credentials: 'omit' }));
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('peakshift-') && key !== APP_CACHE && key !== LIB_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function libFirst(request) {
  const cache = await caches.open(LIB_CACHE);
  const hit = await cache.match(request.url);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request.url, res.clone());
  return res;
}

async function networkFirst(event) {
  const { request } = event;
  const cache = await caches.open(APP_CACHE);
  const cached = () => cache.match(request, { ignoreSearch: true })
    .then((r) => r || (request.mode === 'navigate' ? cache.match('index.html') : undefined));

  const network = fetch(request).then(async (res) => {
    if (res.ok && res.type === 'basic') await cache.put(request, res.clone());
    return res;
  });
  event.waitUntil(network.catch(() => {}));

  const slow = new Promise((resolve) => setTimeout(resolve, 3000, null));
  try {
    const first = await Promise.race([network, slow]);
    return first || (await cached()) || (await network);
  } catch {
    return (await cached()) || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  if (LIB.includes(request.url)) { event.respondWith(libFirst(request)); return; }
  if (new URL(request.url).origin === self.location.origin) event.respondWith(networkFirst(event));
});
