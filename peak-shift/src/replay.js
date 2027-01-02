import * as THREE from 'three';
import { clamp, mix, smooth } from './noise.js';
import { SPECS } from './specs.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), RIDER = 47, MAX = 620, BEFORE = 3.4;
export const ANGLES = { auto: 'Auto', spot: 'Launch', impact: 'Impact', wide: 'Wide', gear: 'Gear', trackside: 'Trackside', helmet: 'Helmet' };

/** Keeps the last few seconds of riding, and plays a fall back from any side.
    Everything is stored as numbers: where the ride was, how its parts stood, and the rider's whole pose. */
export function createReplay({ ride, vehicles, effects, audio, terrain, vantage, camera, clock, params }) {
  const P = params.length, make = () => ({ t: 0, id: 'bike', mode: 'ground', p: V(), q: new THREE.Quaternion(), h: 0, s: new Float32Array(P), r: new Float32Array(RIDER) });
  const ring = Array.from({ length: MAX }, make); let write = 0, filled = 0, clip = null, pending = null, launch = null, events = [];
  const held = { t: -1 };
  ride.on((type, d) => {
    if (type === 'takeoff' && ride.state.speed > 4) launch = { t: clock.value, p: ride.pos.clone() };
    if (type === 'crash') pending = { at: clock.value, why: d.why, hard: d.hard, struck: d.struck, speed: Math.hypot(d.into.x, d.into.y, d.into.z), into: V(d.into.x, 0, d.into.z), point: ride.pos.clone(), launch: launch && clock.value - launch.t < 9 ? { ...launch } : null, force: d.force };
    const s = ride.state.surface;
    if (type === 'crash' || type === 'tumble' || (type === 'land' && d.impact > 2)) { events.push({ type, t: clock.value, pos: ride.pos.clone(), vel: ride.vel.clone(), surface: { ...s }, force: d.force || d.impact || 4, into: d.into && { ...d.into }, hard: d.hard, metal: d.struck === 'rock' || s.slate + (s.wood || 0) > 0.35 }); if (events.length > 40) events.shift(); }
    if (type === 'recover') { if (pending) cut(); pending = null; launch = null; filled = 0; events = []; }
  });

  /* ---------- recording ---------- */
  function record(pose) {
    if (clock.value - held.t < 1 / 90 && clock.value >= held.t) return; held.t = clock.value;                      // a hit-stop adds nothing new
    const f = ring[write]; if (!vehicles.capture(f.r)) return; write = (write + 1) % MAX; filled = Math.min(MAX, filled + 1);
    f.t = clock.value; f.id = vehicles.current; f.mode = ride.state.mode; f.h = Math.max(0, ride.state.height); f.p.copy(vehicles.root.position); f.q.copy(vehicles.root.quaternion); params.forEach((k, i) => { f.s[i] = pose[k]; });
  }
  /** The fall is over: lift its frames out of the ring so riding on cannot overwrite them. */
  function cut() {
    const list = []; for (let i = 0; i < filled; i++) list.push(ring[(write - filled + i + MAX) % MAX]); if (list.length < 12) return;
    const end = list[list.length - 1].t, lead = pending.launch ? clamp(pending.at - pending.launch.t + 0.55, 1.2, BEFORE + 1.6) : 2.2, from = pending.at - lead;
    const kept = list.filter((f) => f.t >= from && f.t <= end).map((f) => ({ ...f, p: f.p.clone(), q: f.q.clone(), s: f.s.slice(), r: f.r.slice() })); if (kept.length < 8 || end - pending.at < 0.25) return;
    clip = { ...pending, frames: kept, from: kept[0].t, to: end, events: events.filter((e) => e.t >= kept[0].t) };
  }

  /* ---------- playing ---------- */
  const a47 = new Float32Array(RIDER), s = {}, pos = V(), quat = new THREE.Quaternion(), hip = V(), chest = V(), look = V(), eye = V(), aim = V(), last = V(), probe = V(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), view = { shot: null, fov: 50 };
  const ghost = { renderPos: V(), pos: V(), vel: V(), state: { id: 'bike', mode: 'replay', surface: {}, speed: 0, height: 0, heading: V(0, 0, 1), boosting: false } };
  let t = 0, playing = true, angle = 'auto', shots = [], shot = 0, on = false, fresh = true, spots = null, hit = 0;
  const find = (time) => { const f = clip.frames; let lo = 0, hi = f.length - 1; while (hi - lo > 1) { const k = (lo + hi) >> 1; if (f[k].t <= time) lo = k; else hi = k; } return [f[lo], f[hi]]; };
  function pointAt(time, out) { const [a, b] = find(time), k = clamp((time - a.t) / Math.max(1e-4, b.t - a.t)); return out.copy(a.p).lerp(b.p, k); }
  function pose(time) {
    const [a, b] = find(time), k = clamp((time - a.t) / Math.max(1e-4, b.t - a.t)), same = a.id === b.id && (a.mode === 'crash') === (b.mode === 'crash'), near = k < 0.5 ? a : b;
    pos.copy(a.p).lerp(b.p, k); quat.copy(a.q).slerp(b.q, k);
    for (let i = 0; i < RIDER; i++) a47[i] = same ? mix(a.r[i], b.r[i], k) : near.r[i];
    params.forEach((name, i) => { s[name] = Math.abs(a.s[i] - b.s[i]) < 1.5 || name === 'time' ? mix(a.s[i], b.s[i], k) : near.s[i]; });
    vehicles.root.position.copy(pos); vehicles.root.quaternion.copy(quat); vehicles.present(near.id, s, a47); vehicles.root.updateMatrixWorld(true);
    hip.fromArray(a47, 0).applyQuaternion(quat).add(pos); chest.fromArray(a47, 3).applyQuaternion(quat).add(pos); look.fromArray(a47, 9).applyQuaternion(quat).normalize();
    ghost.vel.subVectors(b.p, a.p).divideScalar(Math.max(1e-3, b.t - a.t)); ghost.renderPos.copy(pos); ghost.pos.copy(pos); ghost.state.id = near.id; ghost.state.height = mix(a.h, b.h, k); ghost.state.mode = near.mode === 'crash' ? 'crash' : 'replay'; ghost.state.heading.set(0, 0, 1).applyQuaternion(quat); ghost.state.speed = ghost.vel.length();
  }
  /** Tripod places for this fall, each chosen for a clear view of the part it has to show. */
  function plan() {
    const c = clip, f = c.into.clone().setY(0); if (f.lengthSq() < 1) f.subVectors(c.frames[c.frames.length - 1].p, c.frames[0].p).setY(0); f.normalize(); const side = V(f.z, 0, -f.x), track = (times) => times.map((k) => pointAt(clamp(k, c.from, c.to), V()).add(V(0, 0.8, 0)));
    const around = (o, list) => [1, -1].flatMap((k) => list.map(([along, across, up]) => V(o.x + f.x * along + side.x * across * k, o.y + up, o.z + f.z * along + side.z * across * k)));
    const start = c.launch ? c.launch.p : c.frames[0].p, rest = c.frames[c.frames.length - 1], body = V().fromArray(rest.r, 0).applyQuaternion(rest.q).add(rest.p), path = track([c.from + 0.3, mix(c.from, c.at, 0.5), c.at - 0.1, c.at + 0.3]), toBody = body.clone().sub(rest.p).setY(0), gap = toBody.length(); if (gap < 0.8) toBody.copy(f); toBody.normalize(); const off = V(toBody.z, 0, -toBody.x), E = rest.p;
    spots = {
      spot: vantage.best(around(start, [[-2.6, 2.2, 1.7], [-1, 3.4, 1.5], [-4.5, 3, 2.8], [1, 5, 2.2]]), path, 0.8),
      impact: vantage.best(around(c.point, [[3.4, 1.9, 0.45], [2.4, 3.2, 0.7], [4.6, 2.6, 1.1], [-0.5, 3.8, 0.9], [-2.6, 3.0, 1.3]]), track([c.at - 0.3, c.at, c.at + 0.4, c.to]), 0.32),
      wide: vantage.best(around(c.point, [[2, 13, 4.5], [-3, 11, 4], [7, 11, 5.5], [0, 8, 7], [10, 5, 6]]), path.concat(track([c.to])), 1.6),
      gear: vantage.best([1, -1].flatMap((k) => [[2.5, 0.9, 0.75], [1.8, 1.8, 1.0], [3.2, 0.3, 1.3]].map(([b, x, up]) => V(E.x - toBody.x * b + off.x * x * k, E.y + up, E.z - toBody.z * b + off.z * x * k))), [E.clone().add(V(0, 0.4, 0)), body.clone().add(V(0, 0.3, 0))], 0.35),
      trackside: vantage.best(around(pointAt(mix(c.from, c.at, 0.6), V()), [[1, 6, 1.5], [3, 8, 2.4], [-2, 7, 2], [0, 5, 3.4]]), path, 0.8),
    };
    spots.body = body; spots.end = rest.p;
  }
  const slow = (time, far, close, before = 0.35, after = 0.55) => mix(far, close, smooth(clip.at - before - 0.25, clip.at - before, time) * (1 - smooth(clip.at + after, clip.at + after + 0.35, time)));
  function script() {
    const c = clip; return [
      { cam: 'spot', from: c.from, to: c.to, rate: (k) => slow(k, 0.95, 0.42) }, { cam: 'impact', from: Math.max(c.from, c.at - 0.55), to: Math.min(c.to, c.at + 0.85), rate: (k) => slow(k, 0.55, 0.16, 0.12, 0.35) },
      { cam: 'wide', from: Math.max(c.from, c.at - 1.0), to: c.to, rate: (k) => slow(k, 0.9, 0.5) }, { cam: 'gear', from: Math.min(c.to - 0.4, c.at + 0.15), to: c.to, rate: () => 0.40, hold: 0.9 },
    ];
  }
  function aimCamera(cam, dt) {
    const p = aim.copy(hip).lerp(pos, 0.28); let fov, tall = camera.aspect < 1 ? 1.35 : 1;
    if (cam === 'helmet') {
      eye.copy(chest).addScaledVector(look, 0.20); eye.y += 0.16; eye.y = Math.max(eye.y, terrain.heightAt(eye.x, eye.z) + 0.18); p.copy(eye).addScaledVector(look, 4); fov = 92;
    } else {
      eye.copy(spots[cam]); for (const o of [pos, hip]) { const close = eye.distanceTo(o); if (close < 2.0) { eye.addScaledVector(probe.subVectors(eye, o).normalize(), 2.0 - close); eye.y = Math.max(eye.y, terrain.heightAt(eye.x, eye.z) + 0.3); } }       // nobody tumbles through the lens
      if (cam === 'gear') p.copy(hip).lerp(pos, 0.45); else if (cam === 'wide') p.lerp(clip.point, 0.35);
      const d = Math.max(1.6, eye.distanceTo(p)), size = cam === 'impact' ? 2.5 : cam === 'wide' ? 4.2 : cam === 'gear' ? 2.3 + pos.distanceTo(hip) * 0.45 : 2.7; fov = clamp(2 * Math.atan(size * tall / d) * 57.3, 12, 82);
    }
    if (cam === 'impact') { eye.x += Math.sin(t * 1.7) * 0.05; const j = hit * hit * 0.05; eye.x += (Math.random() - 0.5) * j; eye.y += (Math.random() - 0.5) * j; }
    const k = fresh || view.shot !== cam ? 1 : 1 - Math.exp(-dt * (cam === 'helmet' ? 9 : 11)); last.lerp(p, k); view.fov = mix(view.fov, fov, k); view.shot = cam; fresh = false;
    camera.position.copy(eye); camera.quaternion.copy(q.setFromRotationMatrix(m.lookAt(eye, last, UP))); if (Math.abs(camera.fov - view.fov) > 0.01) { camera.fov = view.fov; camera.updateProjectionMatrix(); }
  }
  let rest = 0;
  const cameraNow = () => (angle === 'auto' ? shots[shot].cam : angle);
  const api = {
    record, ghost, get ready() { return !!clip; }, get active() { return on; }, get recording() { return !!pending; }, get hit() { return hit; }, get hip() { return hip; },
    get playing() { return playing; }, get angle() { return angle; }, get camera() { return cameraNow(); }, get done() { return on && !playing && rest < 0; },
    get progress() { return clip ? (t - clip.from) / (clip.to - clip.from) : 0; }, get crashAt() { return clip ? (clip.at - clip.from) / (clip.to - clip.from) : 0; }, get facts() { return clip && { why: clip.why, speed: clip.speed, hard: clip.hard, force: clip.force, air: clip.launch ? clip.at - clip.launch.t : 0, label: SPECS[clip.frames[0].id].label }; },
    open() { if (!clip) return false; plan(); shots = script(); on = true; this.choose('auto'); effects.clearAir(); return true; },
    close() { on = false; hit = 0; effects.clearAir(); },
    forget() { clip = null; pending = null; filled = 0; launch = null; events = []; held.t = -1; },
    choose(next) { angle = next; shot = 0; fresh = true; playing = true; rest = 0; t = next === 'auto' ? shots[0].from : Math.max(clip.from, next === 'impact' || next === 'gear' ? clip.at - 0.9 : clip.from); hit = 0; },
    toggle() { if (!playing && (rest < 0 || t >= clip.to - 1e-3)) { this.choose(angle); return; } playing = !playing; },
    /** Moves to a moment. While the auto cut is on, the angle that covers it stays. */
    seek(k) { playing = false; rest = 0; t = mix(clip.from, clip.to, clamp(k)); hit = 0; if (angle === 'auto') { const c = shots[shot]; if (t < c.from || t > c.to) { shot = 0; fresh = true; } } },
    update(real) {
      let dt = 0; const was = t;
      if (playing) {
        const c = angle === 'auto' ? shots[shot] : { from: clip.from, to: clip.to, rate: (k) => slow(k, 0.85, 0.34) };
        dt = real * c.rate(t); t = Math.min(c.to, t + dt); dt = t - was;
        if (t >= c.to - 1e-4 && (rest += real) > (c.hold || 0.25)) { rest = 0; if (angle === 'auto' && shot < shots.length - 1) { shot++; t = shots[shot].from; fresh = true; effects.clearAir(); hit = 0; } else { playing = false; rest = -1; } }
        else for (const e of clip.events) if (e.t > was && e.t <= t) { effects.again(e); if (e.type === 'crash') { hit = 1; audio.again(clip.hard); } }
      }
      hit = Math.max(0, hit - real * 0.9); pose(t); aimCamera(cameraNow(), real); return dt;
    },
  };
  return api;
}
