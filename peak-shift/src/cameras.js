import * as THREE from 'three';
import { clamp, mix, smooth } from './noise.js';
import { isWing } from './specs.js';

const MODES = ['chase', 'wide', 'rider', 'deck', 'orbit', 'trackside', 'spot'], COUNT = MODES.length;
export const VIEW_NAMES = { chase: 'Chase cam', wide: 'Wide cam', rider: 'Helmet cam', deck: 'Deck cam', orbit: 'Orbit cam', trackside: 'Trackside cam', spot: 'Launch spot cam' };

/** Follows on the ground, opens up in the air, backs off for the wing. Every change is eased, switches included. */
export function createCameras({ camera, terrain, canvas, ride, vehicles, vantage, lens, signal }) {
  const eye = new THREE.Vector3(), aim = new THREE.Vector3(), want = new THREE.Vector3(), look = new THREE.Vector3(), head = new THREE.Vector3(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), e = new THREE.Euler();
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const drag = { id: null, x: 0, y: 0, yaw: 0, pitch: 0 }, now = { far: 5, high: 1.7, look: 1, air: 0 };
  let mode = 'chase', yaw = null, height = 0, shake = 0, kick = 0, roll = 0, pov = 0, arrive = 1, trauma = 0, punch = 0, deck = 0, seen = 0, hidden = 0, placed = false;
  const post = new THREE.Vector3(), target = new THREE.Vector3(), launch = new THREE.Vector3(), flow = new THREE.Vector3(), probe = new THREE.Vector3(); let launched = false;
  const on = (type, fn) => canvas.addEventListener(type, fn, { signal });
  on('pointerdown', (ev) => { if (drag.id !== null) return; drag.id = ev.pointerId; drag.x = ev.clientX; drag.y = ev.clientY; canvas.setPointerCapture(ev.pointerId); });
  on('pointermove', (ev) => { if (ev.pointerId !== drag.id) return; drag.yaw -= (ev.clientX - drag.x) * 0.007; drag.pitch = clamp(drag.pitch + (ev.clientY - drag.y) * 0.004, -0.3, 0.9); drag.x = ev.clientX; drag.y = ev.clientY; });
  const end = (ev) => { if (ev.pointerId === drag.id) { drag.id = null; drag.yaw = Math.atan2(Math.sin(drag.yaw), Math.cos(drag.yaw)); } };
  on('pointerup', end); on('pointercancel', end);
  ride.on((type, d) => { if (type === 'takeoff' && ride.state.speed > 6) { launched = true; launch.copy(ride.pos); placed = placed && mode !== 'spot'; } if (type === 'recover') launched = false; if (type === 'land') kick = Math.min(1, kick + d.impact * 0.055); if (type === 'crash') { kick = 1; trauma = calm ? 0.35 : 0.55 + d.hard * 0.45; } if (type === 'tumble') trauma = Math.max(trauma, calm ? 0.1 : Math.min(0.45, d.force * 0.05)); if (type === 'boost') punch = calm ? 0.3 : 1; });

  /** A camera on a tripod beside the line. It moves on once the rider has gone by or is out of sight. */
  function stand(dt, p) {
    flow.copy(ride.vel).setY(0); const pace = flow.length(); if (pace > 1) flow.divideScalar(pace); else flow.set(Math.sin(ride.yaw), 0, Math.cos(ride.yaw)); target.copy(p); target.y += 0.9;
    const away = post.distanceTo(p), passed = (p.x - post.x) * flow.x + (p.z - post.z) * flow.z, air = ride.state.mode === 'air' || ride.state.mode === 'glide', far = mode === 'spot' && launched ? 75 : 30;
    if ((seen -= dt) < 0) { seen = 0.25; hidden = placed && vantage.sees(post, target) < 0.3 ? hidden + 1 : 0; }
    if (placed && !(passed > far) && hidden < 3 && away < 90) return false;
    const spots = [], side = probe.set(flow.z, 0, -flow.x);
    if (mode === 'spot' && launched && air) for (const k of [1, -1]) for (const [b, s, h] of [[2.4, 2.2, 1.7], [0.5, 3.4, 1.4], [5, 3, 2.6]]) spots.push(new THREE.Vector3(launch.x - flow.x * b + side.x * s * k, launch.y + h, launch.z - flow.z * b + side.z * s * k));
    const lead = clamp(10 + pace * 1.15, 12, 40); for (const k of [1, -1]) for (const [a, s, h] of [[1, 4.2, 1.1], [0.7, 6, 2.2], [1, 8, 3.2], [0.45, 5, 1.6]]) { const x = p.x + flow.x * lead * a + side.x * s * k, z = p.z + flow.z * lead * a + side.z * s * k; spots.push(new THREE.Vector3(x, terrain.heightAt(x, z) + h, z)); }
    const ahead = target.clone().addScaledVector(flow, lead * 0.6); ahead.y = Math.max(terrain.heightAt(ahead.x, ahead.z) + 1, ahead.y + ride.vel.y * lead * 0.6 / Math.max(pace, 4));
    post.copy(vantage.best(spots, [target, ahead], 0.7)); placed = true; hidden = 0; seen = 0.5; return true;
  }

  return {
    get mode() { return mode; }, get name() { return VIEW_NAMES[mode]; }, get next() { return VIEW_NAMES[MODES[(MODES.indexOf(mode) + 1) % COUNT]]; },
    toggle() { mode = MODES[(MODES.indexOf(mode) + 1) % COUNT]; drag.yaw = drag.pitch = 0; placed = false; return mode; },
    set(next) { if (!MODES.includes(next)) return false; mode = next; drag.yaw = drag.pitch = 0; placed = false; return true; },
    snap() { yaw = null; placed = false; },
    /** Flies in from high over the ridge and settles behind the rider. */
    intro() { if (!matchMedia('(prefers-reduced-motion: reduce)').matches) arrive = 0; },
    update(dt) {
      const { state, vel, renderQuat } = ride, p = vehicles.bailing ? vehicles.fallenAt : ride.renderPos, c = vehicles.spec().camera, ease = (k) => 1 - Math.exp(-dt * k), tall = camera.aspect < 1;
      if (drag.id === null && mode !== 'orbit') { drag.yaw *= 1 - ease(3.2); drag.pitch *= 1 - ease(3.2); }
      const flying = state.mode === 'air' || state.mode === 'glide', wide = mode === 'wide' ? 1.55 : mode === 'orbit' ? 1.2 : 1, k = ease(4);
      trauma = Math.max(0, trauma - dt * 1.35); punch *= 1 - ease(3.6); now.far += (c.far * wide * (tall ? 1.16 : 1) * (1 + (state.boosting ? 0.16 : 0) - state.saving * 0.16) - now.far) * k; now.high += (c.high * (mode === 'wide' ? 1.35 : 1) - now.high) * k; now.look += (c.look - now.look) * k;
      now.air += ((flying ? smooth(1, 14, state.height) : 0) - now.air) * ease(3);
      pov += ((mode === 'rider' && state.mode !== 'crash' ? 1 : 0) - pov) * ease(7); if (pov > 0.985) pov = 1; if (pov < 0.015) pov = 0;
      deck += ((mode === 'deck' && state.mode !== 'crash' ? 1 : 0) - deck) * ease(7); if (deck > 0.985) deck = 1; if (deck < 0.015) deck = 0; if (mode === 'orbit' && drag.id === null) drag.yaw += dt * 0.28;

      const flat = Math.hypot(vel.x, vel.z), along = flat > 2 ? Math.atan2(vel.x, vel.z) : ride.yaw;
      if (yaw === null) { yaw = along; height = p.y; now.far = c.far * wide; roll = 0; }
      yaw += Math.atan2(Math.sin(along - yaw), Math.cos(along - yaw)) * ease(state.mode === 'crash' ? 1 : 2.8 + state.speed * 0.13);
      height += (p.y - height) * ease(flying ? 16 : 13); height = clamp(height, p.y - 1.4, p.y + 1.4);
      const fall = clamp(-vel.y / Math.max(flat, 6), -0.5, 1.3), arriving = (1 - (arrive = Math.min(1, arrive + dt / 2.6))) ** 3, far = now.far * (1 + arriving * 9) * (1 + now.air * (isWing(state.id) ? 0 : 0.55)) + Math.min(state.speed, 40) * 0.035, pitch = (tall ? 0.20 : 0.15) + fall * (isWing(state.id) ? 0.10 : 0.42) + now.air * 0.12 + drag.pitch + arriving * 0.55, a = yaw + drag.yaw + arriving * 1.5;
      aim.set(p.x, height + now.look, p.z);
      want.set(aim.x - Math.sin(a) * far * Math.cos(pitch), aim.y + Math.sin(pitch) * far + (now.high - now.look), aim.z - Math.cos(a) * far * Math.cos(pitch));
      for (const f of [0.45, 0.72, 1]) { const gx = mix(aim.x, want.x, f), gz = mix(aim.z, want.z, f), floor = terrain.heightAt(gx, gz) + 0.55; want.y = Math.max(want.y, aim.y + (floor - aim.y) / f); }
      const t = performance.now() * 0.001; shake += (smooth(16, 40, state.speed) * (state.mode === 'ground' ? 1 : 0.4) + (state.boosting ? 0.5 : 0) - shake) * ease(4); kick *= 1 - ease(7);
      eye.copy(want); eye.y += Math.sin(t * 41) * 0.010 * shake - kick * 0.22; eye.x += Math.sin(t * 33 + 1) * 0.008 * shake;
      look.copy(aim); look.x += Math.sin(yaw) * (tall ? 1.1 : 1.9); look.z += Math.cos(yaw) * (tall ? 1.1 : 1.9); look.y -= fall * 0.9 + now.air * 0.3 - (tall ? -0.25 : 0);
      roll += ((state.mode === 'glide' ? -state.sway * 0.30 : -state.lean * 0.10 * smooth(5, 20, state.speed)) - roll) * ease(4);
      q.setFromRotationMatrix(m.lookAt(eye, look, UP)).multiply(q2.setFromAxisAngle(head.set(0, 0, 1), -roll));

      vehicles.rider.group.visible = pov < 0.6 || vehicles.bailing;
      if (pov > 0) {
        // eyes inside the helmet; it steadies most of the lean so the horizon stays readable
        head.set(...c.pov); head.y -= state.crouch * 0.20; head.applyQuaternion(renderQuat).add(p);
        q2.copy(renderQuat).multiply(new THREE.Quaternion().setFromEuler(e.set(0.10 - drag.pitch * 0.5, Math.PI + drag.yaw - state.steer * 0.18, state.lean * 0.55, 'YXZ')));
        eye.lerp(head, pov); q.slerp(q2, pov);
      }
      if (deck > 0) {
        // clamped low beside the rear of the ride: the nose, the rider's legs and the snow rushing past
        head.set(...c.deck); head.applyQuaternion(renderQuat).add(p); head.y = Math.max(head.y, terrain.heightAt(head.x, head.z) + 0.16);
        q2.copy(renderQuat).multiply(new THREE.Quaternion().setFromEuler(e.set(0.03 - drag.pitch * 0.5, Math.PI + 0.24 + drag.yaw, 0, 'YXZ'))); eye.lerp(head, deck); q.slerp(q2, deck);
      }
      let zoom = 0;
      if (mode === 'trackside' || mode === 'spot') {
        const cut = stand(dt, p); eye.copy(post); target.copy(p); target.y += 0.9; probe.copy(target).addScaledVector(vel, 0.10 * state.time); q.setFromRotationMatrix(m.lookAt(eye, probe, UP));
        zoom = clamp(2 * Math.atan((isWing(state.id) ? 6.5 : 3.1) * (tall ? 1.35 : 1) / Math.max(3, eye.distanceTo(p))) * 57.3, 14, 74); if (cut) { camera.fov = zoom; camera.updateProjectionMatrix(); }
      }
      if (trauma > 0) { const j = trauma * trauma, n = (a1, b1) => Math.sin(t * a1 + b1) * 0.6 + Math.sin(t * a1 * 1.9 + b1 * 3) * 0.4; eye.x += n(61, 1) * 0.34 * j; eye.y += n(67, 2) * 0.30 * j; eye.z += n(57, 3) * 0.34 * j; q.multiply(q2.setFromEuler(e.set(n(53, 4) * 0.045 * j, n(59, 5) * 0.045 * j, n(47, 6) * 0.085 * j, 'XYZ'))); }
      camera.position.copy(eye); camera.quaternion.copy(q);
      const open = lens() * (1 + 0.16 * smooth(12, 38, state.speed) + (state.boosting ? 0.17 : 0) + punch * 0.13 - state.saving * 0.13 + pov * 0.22), next = camera.fov + ((zoom || Math.min(open - state.wheel * 7 + deck * 10, 104)) - camera.fov) * ease(zoom ? 9 : state.boosting || state.saving > 0.3 ? 7 : 3.5);
      if (Math.abs(next - camera.fov) > 0.01) { camera.fov = next; camera.updateProjectionMatrix(); }
    },
  };
}
