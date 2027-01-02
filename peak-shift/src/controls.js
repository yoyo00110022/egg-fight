import { clamp } from './noise.js';

const $ = (id) => document.getElementById(id);

/** A floating thumb stick or tilt, large action buttons, vehicle bar, and a keyboard. Writes into ride.input. */
export function createControls({ ride, cameras, actions, signal }) {
  const on = (el, type, fn) => el.addEventListener(type, fn, { signal });
  const { input } = ride, pad = $('stick'), knob = $('knob'), keys = new Set();
  const touch = { x: 0, y: 0, boost: false, brake: false, jump: false }, lean = { on: false, x: 0, y: 0, zero: null };
  let enabled = true, held = null, cx = 0, cy = 0, kx = 0, ky = 0;

  /* the whole lower half of the screen on the stick's side steers: the stick jumps to wherever the thumb lands */
  const zone = $('steerZone'); let home = 0, tapAt = 0, moved = 0, tapJump = 0;
  const float = (x, y) => { const r = pad.getBoundingClientRect(); pad.style.translate = `${(x - r.left - r.width / 2).toFixed(0)}px ${(y - r.top - r.height / 2).toFixed(0)}px`; };
  on(zone, 'pointerdown', (e) => { if (held !== null) return; held = e.pointerId; zone.setPointerCapture(held); cx = e.clientX; cy = e.clientY; tapAt = performance.now(); moved = 0; clearTimeout(home); pad.style.translate = ''; float(cx, cy); pad.classList.add('held'); e.preventDefault(); });
  on(zone, 'pointermove', (e) => {
    if (e.pointerId !== held) return;
    const r = pad.clientWidth * 0.34; let x = (e.clientX - cx) / r, y = (e.clientY - cy) / r; const d = Math.hypot(x, y); moved = Math.max(moved, d * r);
    if (d > 1.25) { cx = e.clientX - x / d * r * 1.25; cy = e.clientY - y / d * r * 1.25; x /= d / 1.25; y /= d / 1.25; }   // the centre follows, so turning back answers at once
    touch.x = clamp(x, -1, 1); touch.y = clamp(y, -1, 1);
  });
  const letGo = (e) => {
    if (e.pointerId !== held) return; held = null; touch.x = touch.y = 0; pad.classList.remove('held'); home = setTimeout(() => { pad.style.translate = ''; }, 500);
    if (e.type === 'pointerup' && performance.now() - tapAt < 200 && moved < 12) tapJump = 0.10;      // a quick tap hops, so one thumb can steer and jump
  };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) on(zone, t, letGo);

  /* action buttons also steer when the thumb slides sideways on them, which makes one-handed riding work */
  const slide = { id: null, x: 0, from: 0 };
  const hold = (id, name) => {
    const el = $(id), ids = new Set(), sync = () => { touch[name] = ids.size > 0; el.classList.toggle('down', ids.size > 0); };
    on(el, 'pointerdown', (e) => { e.preventDefault(); ids.add(e.pointerId); el.setPointerCapture(e.pointerId); if (slide.id === null) { slide.id = e.pointerId; slide.from = e.clientX; slide.x = 0; } sync(); });
    on(el, 'pointermove', (e) => { if (e.pointerId !== slide.id) return; const d = e.clientX - slide.from, k = Math.max(0, Math.abs(d) - 10) / 52; if (k > 1.15) slide.from = e.clientX - Math.sign(d) * 70; slide.x = Math.sign(d) * Math.min(1, k); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) on(el, t, (e) => { ids.delete(e.pointerId); if (e.pointerId === slide.id) { slide.id = null; slide.x = 0; } sync(); });
    return () => { ids.clear(); slide.id = null; slide.x = 0; sync(); };
  };
  const release = [hold('boost', 'boost'), hold('brake', 'brake'), hold('jump', 'jump')];
  // acts on touch-down, which stays reliable while the other thumb is steering
  const tap = (el, fn) => { on(el, 'pointerdown', (e) => { e.preventDefault(); fn(); }); on(el, 'click', (e) => { if (e.detail === 0) fn(); }); };
  tap($('wing'), () => actions.wing());
  /* the gear button: hold and slide to a slot, or tap to leave the wheel open */
  const gear = { id: null, x: 0, y: 0, moved: false }, gearButton = $('gear');
  on(gearButton, 'pointerdown', (e) => { e.preventDefault(); if (gear.id !== null || !actions.openWheel()) return; gear.id = e.pointerId; gear.x = e.clientX; gear.y = e.clientY; gear.moved = false; gearButton.setPointerCapture(e.pointerId); gearButton.classList.add('down'); });
  on(gearButton, 'pointermove', (e) => { if (e.pointerId !== gear.id) return; gear.moved ||= Math.hypot(e.clientX - gear.x, e.clientY - gear.y) > 16; if (gear.moved) actions.wheel.drag(e.clientX, e.clientY); });
  const drop = (e) => { if (e.pointerId !== gear.id) return; gear.id = null; gearButton.classList.remove('down'); if (e.type === 'pointerup') actions.wheel.release(e.clientX, e.clientY, gear.moved); else actions.wheel.close(); };
  for (const t of ['pointerup', 'pointercancel']) on(gearButton, t, drop);
  on(gearButton, 'click', (e) => { if (e.detail === 0) actions.openWheel(); });                 // keyboard and screen readers
  tap($('camera'), () => actions.toggleCamera()); tap($('mute'), () => actions.toggleMute()); tap($('pause'), () => actions.pause());

  const once = { ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`Digit${(i + 1) % 10}`, () => actions.slot(i)])), KeyG: () => actions.wing(), KeyV: () => actions.watch(), KeyC: () => actions.toggleCamera(), KeyR: () => ride.recover(), KeyF: () => actions.toggleFullscreen() };
  on(window, 'keydown', (e) => {
    if (!e.repeat && (e.code === 'KeyP' || e.code === 'Escape')) actions.togglePause();
    if (!e.repeat && e.code === 'KeyM') actions.toggleMute();
    if (e.code === 'Tab' || e.code === 'KeyQ') { if (enabled && !e.ctrlKey && !e.altKey) { e.preventDefault(); if (!e.repeat) actions.openWheel(); } return; }
    if (actions.wheel.open) { const d = { ArrowRight: 1, ArrowDown: 1, KeyD: 1, ArrowLeft: -1, ArrowUp: -1, KeyA: -1 }[e.code]; if (d) { e.preventDefault(); actions.wheel.step(d); return; } if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); actions.wheel.accept(); return; } }
    if (!enabled || e.ctrlKey || e.metaKey) return;
    if (!e.repeat && once[e.code]) once[e.code]();
    keys.add(e.code); if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
  });
  on(window, 'keyup', (e) => { keys.delete(e.code); if ((e.code === 'Tab' || e.code === 'KeyQ') && actions.wheel.open) actions.wheel.accept(); });
  const clear = () => { keys.clear(); gear.id = null; gearButton.classList.remove('down'); held = null; touch.x = touch.y = 0; pad.classList.remove('held'); pad.style.translate = ''; release.forEach((fn) => fn()); };
  on(window, 'blur', clear); on(document, 'visibilitychange', clear);

  /* tilt: the way the phone is held when tilt starts counts as level */
  on(window, 'deviceorientation', (e) => {
    if (!lean.on || e.beta === null || e.gamma === null) return;
    const turn = (screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI / 180, b = e.beta, g = e.gamma;
    const x = Math.cos(turn) * g + Math.sin(turn) * b, y = Math.cos(turn) * b - Math.sin(turn) * g;
    if (!lean.zero || lean.zero.turn !== turn) lean.zero = { x: 0, y, turn };
    const curve = (v, full) => { const k = clamp(v / full, -1, 1); return Math.sign(k) * Math.max(0, Math.abs(k) - 0.06) / 0.94; };
    lean.x = curve(x - lean.zero.x, 26); lean.y = curve(y - lean.zero.y, 24); lean.seen = true;
  });
  const any = (...c) => c.some((k) => keys.has(k));
  $('controls').hidden = false;
  return {
    get tilt() { return lean.on; },
    /** Must run inside a tap: iOS asks for permission. Resolves to whether tilt is now on. */
    async setTilt(want) {
      if (!want) { lean.on = false; lean.x = lean.y = 0; return false; }
      const D = window.DeviceOrientationEvent; if (!D) return false;
      try { if (typeof D.requestPermission === 'function' && await D.requestPermission() !== 'granted') return false; } catch { return false; }
      lean.on = true; lean.zero = null; lean.seen = false;
      await new Promise((r) => setTimeout(r, 450)); if (!lean.seen) lean.on = false;       // no sensor, or the page is not allowed to read it
      return lean.on;
    },
    recentre() { lean.zero = null; },
    setEnabled(v) { enabled = v; if (!v) { clear(); kx = ky = 0; Object.assign(input, { x: 0, y: 0, boost: false, brake: false, jump: false }); } },
    dispose() { clear(); $('controls').hidden = true; },
    update(dt) {
      if (!enabled) return;
      const sx = (any('ArrowRight', 'KeyD') ? 1 : 0) - (any('ArrowLeft', 'KeyA') ? 1 : 0), sy = (any('ArrowDown', 'KeyS') ? 1 : 0) - (any('ArrowUp', 'KeyW') ? 1 : 0);
      kx += clamp(sx - kx, -dt * 6, dt * 6); ky += clamp(sy - ky, -dt * 7, dt * 7);
      tapJump = Math.max(0, tapJump - dt); const stick = held !== null, slid = !stick && Math.abs(slide.x) > 0.01, x = slid ? slide.x : stick ? Math.sign(touch.x) * Math.abs(touch.x) ** 1.3 : lean.on && Math.abs(kx) < 0.05 ? lean.x : kx, y = stick ? touch.y : lean.on && Math.abs(ky) < 0.05 ? lean.y : ky;
      input.x = x; input.y = y; input.boost = touch.boost || any('ShiftLeft', 'ShiftRight'); input.brake = touch.brake || any('KeyE', 'KeyX'); input.jump = touch.jump || tapJump > 0 || any('Space');
      knob.style.transform = `translate(${(x * 32).toFixed(1)}%,${(y * 32).toFixed(1)}%)`;
      const label = $('camera'); if (label.getAttribute('aria-label') !== cameras.next) label.setAttribute('aria-label', cameras.next);
    },
  };
}
