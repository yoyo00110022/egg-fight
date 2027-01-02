import * as THREE from 'three';
import { SPECS, GROUND, isWing } from './specs.js';
import { clamp, mix, smooth } from './noise.js';
import { RAMP_CURVE } from './scenery.js';
import { directionAt, FINISH_Z } from './route.js';

const G = 9.81, STEP = 1 / 120, PI = Math.PI;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** One body, five sets of rules. The body is a point at ground level with a full orientation;
    springs, tyre or edge grip, flight and the wing all act on that point. */
export function createRide({ terrain }) {
  const { heightAt, normalAt, surfaceAt, trails, scatter, halfSize } = terrain;
  const pos = V(0, 0, 0), vel = V(0, 0, 0), quat = new THREE.Quaternion(), prevPos = V(0, 0, 0), prevQuat = new THREE.Quaternion();
  const input = { x: 0, y: 0, boost: false, brake: false, jump: false };
  const state = {
    id: 'bike', last: 'bike', mode: 'ground', speed: 0, forward: 0, slip: 0, lean: 0, squash: 0, crouch: 0, charge: 0, roll: 0, crank: 0,
    style: 0, whip: 0, open: 0, flare: 0, sway: 0, surge: 0, steer: 0, boost: 0.5, boosting: false, braking: false, height: 0, airTime: 0,
    armed: false, surface: { powder: 1, packed: 0, ice: 0, slate: 0, dirt: 0, moss: 0, wood: 0, sun: 1 }, sun: 1, normal: V(0, 1, 0), ground: V(0, 0, 0), heading: V(0, 0, 1), side: V(1, 0, 0),
    tuck: 0, airy: 0, time: 1, eta: 0, wheel: 0, wing: 'chute', saving: 0, saveLeft: 0, danger: null, wobble: 0, rpm: 1400, drive: 0, load: 0, finished: false, carve: 0, updraft: 0,
  };
  const listeners = new Set(), emit = (type, data = {}) => listeners.forEach((fn) => fn(type, data));
  let yaw = 0, yawRate = 0, squashVel = 0, bank = 0, jumpHeld = false, offGround = 0, crash = null, trick = null, glideSpeed = 12, spool = 0, lowTime = 0, save = null, rest = 0, stop = 0, boostHeld = false, wheel = false;
  const air = { pitch: 0, yaw: 0, roll: 0 };

  /* ---------- the save ---------- */
  /* When a fall is a moment away, time drops to about 0.3x and the controls bite harder: straighten up, brace, steer clear or
     open the wing. It can happen once every few seconds, so it rescues a mistake without making crashes impossible. */
  const SAVE = { slow: 0.30, longest: 1.7, rest: 4.5 };
  const beginSave = (kind, why) => { if (save || rest > 0 || crash) return; save = { kind, why, t: 0, clear: 0 }; emit('danger', { kind, why }); };
  const endSave = (won) => { if (!save) return; const s = save; save = null; rest = SAVE.rest; if (won) { addBoost(0.34); emit('save', { kind: s.kind, why: s.why, by: won }); } };
  const addBoost = (k) => { const was = state.boost; state.boost = clamp(state.boost + k); if (state.boost - was > 0.03) emit('charge', { gain: state.boost - was, full: state.boost > 0.995 && was <= 0.995 }); };

  /* ---------- the ground, with kickers on top ---------- */
  const ramps = scatter.kickers, TILE = 24, cells = new Map(), key = (x, z) => `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
  const stow = (x, z, o) => { const k = key(x, z); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(o); };
  for (const o of scatter.pines) stow(o.x, o.z, { x: o.x, z: o.z, r: 0.16 + o.height * 0.018, top: o.y + o.height * 0.93, crown: o.height * 0.15, y: o.y, kind: 'pine', hit: -9 });
  for (const o of scatter.rocks) stow(o.x, o.z, { x: o.x, z: o.z, r: o.radius * 0.82, top: o.y + o.radius * o.flat * 0.86, y: o.y, kind: 'rock', hit: -9 });
  for (const o of scatter.crystals) stow(o.x, o.z, { x: o.x, z: o.z, r: o.size * 0.28, top: o.y + o.size * 1.1, y: o.y, kind: 'ice', hit: -9 });
  const near = [], gatherAt = V(1e9, 0, 0);
  function gather() {
    if (Math.hypot(pos.x - gatherAt.x, pos.z - gatherAt.z) < 4) return;
    gatherAt.copy(pos); near.length = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const c = cells.get(key(pos.x + i * TILE, pos.z + j * TILE)); if (c) near.push(...c); }
  }
  const t3 = V(0, 0, 0);
  const patch = { y: 0, n: V(0, 1, 0), wood: false };
  function ground(x, z, y, out = patch) {
    out.y = heightAt(x, z); normalAt(x, z, out.n); out.wood = false;
    for (const k of ramps) {
      const px = x - k.x, pz = z - k.z; if (Math.abs(px) > 12 || Math.abs(pz) > 12) continue;
      const a = (px * k.dx + pz * k.dz) / k.length, c = Math.abs(px * k.dz - pz * k.dx);
      if (a < 0 || a > 1 || c > k.width / 2 + 0.55) continue;
      // soft shoulders: the deck melts into the ground beside it, so brushing an edge never trips the wheels
      const over = 1 - smooth(k.width / 2, k.width / 2 + 0.55, c), base = out.y, deck = mix(k.h0, k.h1, a) + k.rise * a ** RAMP_CURVE, top = mix(base, deck, over);
      if (top <= base || y < top - 0.9) continue;
      const slope = (k.h1 - k.h0 + k.rise * RAMP_CURVE * a ** (RAMP_CURVE - 1)) / k.length, w = 1 / Math.hypot(slope, 1);
      out.y = top; out.n.lerp(t3.set(-k.dx * slope * w, w, -k.dz * slope * w), over).normalize(); out.wood = over > 0.5;
    }
    return out;
  }

  /* scratch */
  const fwd = V(0, 0, 1), side = V(1, 0, 0), up = V(0, 1, 0), n = V(0, 1, 0), t1 = V(0, 0, 0), t2 = V(0, 0, 0), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m4 = new THREE.Matrix4();
  const alt = { y: 0, n: V(0, 1, 0), wood: false };
  const orient = (f, u, out) => { t1.crossVectors(u, f).normalize(); t2.crossVectors(t1, u).normalize(); return out.setFromRotationMatrix(m4.makeBasis(t1, u, t2)); };
  const readSurface = () => {
    const s = state.surface; surfaceAt(pos.x, pos.z, s); s.wood = 0;
    if (patch.wood) { s.powder = s.packed = s.ice = s.slate = s.dirt = s.moss = 0; s.wood = 1; }
  };
  const blend = (k) => { const s = state.surface; let sum = 0, w = 0; for (const g in GROUND) { sum += (s[g] || 0) * GROUND[g][k]; w += s[g] || 0; } return w ? sum / w : GROUND.packed[k]; };

  /* ---------- riding ---------- */
  function stepGround(h, spec) {
    ground(pos.x, pos.z, pos.y); readSurface();
    const s = state.surface, half = spec.wheelbase / 2; n.copy(patch.n);
    fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    // pitch comes from the ground under each end, so a ramp lip or a hollow tips the frame
    const a = ground(pos.x + fwd.x * half, pos.z + fwd.z * half, pos.y, alt).y, b = ground(pos.x - fwd.x * half, pos.z - fwd.z * half, pos.y, alt).y;
    fwd.y = clamp((a - b) / spec.wheelbase, -3, 3); fwd.normalize(); side.crossVectors(n, fwd).normalize(); fwd.crossVectors(side, n).normalize();
    const gap = (pos.y - patch.y) * n.y, closing = -vel.dot(n);

    /* spring: holds the body up, lets go over a crest */
    let N = G * n.y - gap * spec.spring + closing * spec.damp;
    if (gap < -spec.travel) N += (-gap - spec.travel) * 900 + Math.max(0, closing) * 20;
    N = clamp(N, 0, 90);
    // small gaps at seams and rollers are bridged by a light pull; a real lip still launches
    const lift = vel.dot(n); if (gap > 0.01 && gap < 0.22 && lift < 1.3 && !input.jump) vel.addScaledVector(n, -Math.min(9, gap * 60) * h);
    if (gap > 0.17 || (N <= 0 && gap > 0.05 && lift > 1.0)) { offGround += h; if (offGround > 0.06) { takeOff(); return; } N = 0; } else offGround = 0;

    const v = vel.dot(fwd), slide = vel.dot(side), pace = Math.abs(v);
    const mu = blend('grip') * mix(1, spec.ice, s.ice) * mix(1, spec.soft, s.powder) * spec.grip, drift = input.brake && Math.abs(input.x) > 0.35 && pace > 4;
    const steer = state.steer, edge = 0.72 + 0.5 * Math.abs(steer);                      // leaning in loads the edge

    /* along the travel direction */
    let push = -Math.sign(v) * Math.min(Math.abs(v) / h, (spec.roll + blend('drag')) * n.y) - spec.drag * v * pace;
    if (spec.dry && v > 3) push -= spec.dry * (s.dirt + s.moss + s.slate);               // snow gear drags on bare ground, but keeps going
    state.drive = 0;
    if (!input.brake && v < spec.top) { const f = Math.max(spec.power * Math.min(1, 0.45 + mu), v < 4 ? 2.8 : 0) * clamp(1.15 - v / spec.top); push += f; state.drive = clamp(f / spec.power * 1.4); }
    state.boosting = input.boost && state.boost > 0.01 && !input.brake;
    if (state.boosting) {
      if (!boostHeld && state.boost > 0.12) { vel.addScaledVector(fwd, 3.2 * (1 - 0.6 * smooth(26, 42, v))); state.boost -= 0.05; emit('boost'); }
      push += spec.boost * 1.45 * (1 - 0.6 * smooth(28, 44, v)) * Math.min(1, 0.35 + mu * 1.3); state.boost = Math.max(0, state.boost - h * 0.27);
    }
    boostHeld = input.boost;
    if (input.brake) push -= Math.sign(v) * Math.min(Math.abs(v) / h, spec.brake * mu * (drift ? 0.45 : 1));

    /* turning, limited by what the surface can hold */
    const most = mu * edge * Math.max(N, 2) * 1.15, want = -steer * Math.min(pace / 1.5, most / Math.max(pace, 2) + 0.28, spec.turn) * (drift ? 1.55 : 1) * (v < -0.5 ? -1 : 1);
    const sharp = save ? 2.3 : 1;                                    // in a save the steering answers at nearly full real-time speed
    yawRate += (want * (save ? 1.5 : 1) - yawRate) * (1 - Math.exp(-h * spec.bite * sharp)); yaw += yawRate * h;
    const catchUp = -slide * (1 - Math.exp(-h * 14)) / h, hold = (save ? 1.7 : 1) * mu * edge * Math.max(N, 1) * (drift ? 0.50 : 1), lateral = clamp(catchUp, -hold, hold);

    vel.addScaledVector(n, N * h).addScaledVector(fwd, push * h).addScaledVector(side, lateral * h); vel.y -= G * h;
    const bury = patch.y - pos.y - spec.travel * 1.6; if (bury > 0) { pos.y += bury > 0.6 ? bury : Math.min(bury, (2.5 + pace * 0.5) * h); const into = vel.dot(n); if (into < 0) vel.addScaledVector(n, -into); }
    pos.addScaledVector(vel, h);

    /* pop: hold to crouch, release to jump. Timed on a lip or a roller it adds the pump */
    if (input.jump) { state.charge = Math.min(1, state.charge + h * 2.4); jumpHeld = true; }
    else if (jumpHeld) {
      jumpHeld = false; const k = 0.62 + 0.38 * state.charge, lip = clamp(fwd.y * 1.6 + 0.1), kick = spec.jump * k * (1 + lip * (spec.pump - 1)) + Math.max(0, vel.dot(n) * 0.1);
      vel.y += kick * 0.75; vel.addScaledVector(n, kick * 0.25); state.charge = 0; emit('jump', { power: k }); takeOff(); return;
    }

    /* body attitude */
    state.slip = Math.abs(slide); state.forward = v;
    const lean = clamp(Math.atan(v * yawRate / G), -0.95, 0.95) * spec.lean;
    state.wobble *= Math.exp(-h * 2.6); state.lean += (-lean + Math.sin(state.clock * 17) * state.wobble * 0.42 - state.lean) * (1 - Math.exp(-h * 9));
    state.carve = clamp(Math.abs(state.lean) * 1.3 + state.slip * 0.10) * clamp(pace / 7);
    squashVel = closing; state.squash += (clamp(-gap, -0.05, spec.travel) - state.squash) * (1 - Math.exp(-h * 30));
    orient(fwd, n, q1); q1.multiply(q2.setFromAxisAngle(t1.set(0, 0, 1), state.lean)); quat.slerp(q1, 1 - Math.exp(-h * 17));
    state.normal.copy(n); state.heading.copy(fwd); state.side.copy(side); state.ground.set(pos.x, patch.y, pos.z);
    state.roll += v / spec.radius * h; if (state.drive > 0.05 && v < 13) state.crank += Math.min(v, 11) * 0.9 * h;
    state.load = N / G; state.airTime = 0; state.height = 0;
    yaw = wrap(yaw);
  }

  function takeOff() {
    state.mode = 'air'; offGround = 0; state.airTime = 0; state.eta = Math.max(0, vel.y) / (G * 0.42); state.charge = 0; jumpHeld = false; state.load = 0;
    air.pitch = 0; air.yaw = clamp(yawRate * 0.5, -1.4, 1.4); air.roll = 0;
    trick = { from: state.id, flip: 0, spin: 0, whip: 0, style: 0, top: 0, startY: pos.y, x: pos.x, z: pos.z, used: new Set([state.id]) }; emit('takeoff');
  }

  const loose = (spec) => (spec.style.kind === 'tailwhip' ? state.whip % (2 * PI) > 1.1 && state.whip % (2 * PI) < 5.2 : Math.abs(state.style) > 0.86);

  function stepAir(h, spec) {
    vel.y -= G * 0.84 * h; const sp = vel.length(); vel.addScaledVector(vel, -0.0022 * sp * h);
    pos.addScaledVector(vel, h); state.airTime += h; ground(pos.x, pos.z, pos.y); state.height = pos.y - patch.y;
    const quick = save ? 2.1 : 1, ease = 1 - Math.exp(-h * 11 * quick), x = input.x, y = input.y, steer = Math.abs(x) > 0.18 ? x : 0;
    /* a hop too short for a flip only tips the nose, so leaning back over a bump never ends upside down */
    const room = Math.abs(trick.flip) > 0.9 ? 1 : smooth(0.24, 0.62, state.eta), pull = Math.abs(y) > 0.25 ? y * room : 0;
    air.pitch += (-pull * spec.flip * quick - air.pitch) * ease; air.yaw += (-steer * spec.spin * (save ? 1.5 : 1) - air.yaw) * ease;     // pulling back lifts the nose
    quat.multiply(q1.setFromEuler(new THREE.Euler(air.pitch * h, 0, 0))); q1.setFromAxisAngle(t1.set(0, 1, 0).applyQuaternion(quat), air.yaw * h); quat.premultiply(q1).normalize();
    trick.flip += air.pitch * h; trick.spin += air.yaw * h; trick.top = Math.max(trick.top, state.height);

    /* the ride settles towards the landing by itself: gently far up, firmly near the ground, and at once while the brake is held */
    const drop = Math.max(state.height, 0), eta = (vel.y + Math.sqrt(Math.max(0, vel.y * vel.y + 2 * G * 0.84 * drop))) / (G * 0.84), spot = ground(pos.x + vel.x * eta * 0.95, pos.z + vel.z * eta * 0.95, pos.y, alt); state.eta = eta;
    const near = 1 - smooth(0.15, 0.75, eta), help = (input.brake ? 7.5 : pull ? 0.35 : 3.1 + 5.0 * near) * (save ? 1.9 : 1);
    {
      t2.set(0, 1, 0).lerp(spot.n, 0.85).normalize(); const f = V(fwd.x, fwd.y, fwd.z);
      if (Math.hypot(vel.x, vel.z) > 2 && (!steer || near > 0.6)) { const go = Math.atan2(vel.x, vel.z), now = Math.atan2(fwd.x, fwd.z); let off = wrap(go - now); if (Math.abs(off) > PI - 1.35) off = wrap(off + PI); if (Math.abs(off) < 1.5) f.applyAxisAngle(t1.set(0, 1, 0), clamp(off, -0.7, 0.7)); }
      orient(f, V(t2.x, t2.y, t2.z), q1); quat.slerp(q1, 1 - Math.exp(-h * help)); if (!pull) air.pitch *= Math.exp(-h * 4);
    }
    /* is this going to hurt? */
    if (state.airTime > 0.15 && eta < 0.62 && vel.y < 2) {
      up.set(0, 1, 0).applyQuaternion(quat); const tilt = Math.acos(clamp(up.dot(spot.n), -1, 1)), hit = -(vel.x * spot.n.x + (vel.y - G * 0.84 * eta) * spot.n.y + vel.z * spot.n.z), deep = surfaceAt(pos.x, pos.z, state.probe ||= {}).powder * 0.25 + 1;
      if (tilt > spec.limit.tilt * 1.12 && eta < 0.55) beginSave('tilt', 'Level out'); else if (hit > spec.limit.impact * deep * 1.02) beginSave('drop', 'Brace or open the wing'); else if (eta < 0.30 && loose(spec)) beginSave('tilt', 'Let go of the trick');
    }
    fwd.set(0, 0, 1).applyQuaternion(quat); if (Math.hypot(fwd.x, fwd.z) > 0.25) yaw = Math.atan2(fwd.x, fwd.z);
    state.heading.copy(fwd); state.side.set(1, 0, 0).applyQuaternion(quat);

    /* style button: whip, tabletop, tailwhip or grab */
    const on = input.boost; state.boosting = false;
    if (spec.style.kind === 'tailwhip') {
      const before = state.whip; if (on) state.whip += h * 8.2; else if (state.whip % (2 * PI) > 0.01) state.whip = Math.min(state.whip + h * 9, Math.ceil(state.whip / (2 * PI)) * 2 * PI);
      trick.whip += state.whip - before; state.style += ((on || state.whip % (2 * PI) > 0.05 ? 1 : 0) - state.style) * (1 - Math.exp(-h * 12));
    } else { const sgn = spec.style.kind === 'grab' || spec.style.kind === 'spread' || spec.style.kind === 'super' ? 1 : (steer || 1) > 0 ? 1 : -1; state.style += ((on ? sgn : 0) - state.style) * (1 - Math.exp(-h * 8)); if (Math.abs(state.style) > 0.5) trick.style += h; }

    state.lean *= Math.exp(-h * 5); state.slip = 0; state.carve = 0; state.drive = 0; state.forward = Math.hypot(vel.x, vel.z); state.squash += (-0.05 - state.squash) * (1 - Math.exp(-h * 10)); state.roll += state.forward * 0.8 / spec.radius * h; state.load = 0; yawRate = 0;
    if (pos.y <= patch.y + 0.02 && vel.dot(patch.n) < 0.4) land(spec);
  }

  function land(spec) {
    n.copy(patch.n); up.set(0, 1, 0).applyQuaternion(quat); fwd.set(0, 0, 1).applyQuaternion(quat); readSurface();
    const impact = -vel.dot(n), tilt = Math.acos(clamp(up.dot(n), -1, 1)), go = Math.atan2(vel.x, vel.z), moving = Math.hypot(vel.x, vel.z) > 3;
    let off = moving ? wrap(go - yaw) : 0, switched = false;
    if (Math.abs(off) > PI - spec.limit.yaw) { switched = true; yaw = wrap(yaw + PI); off = wrap(go - yaw); q1.setFromAxisAngle(t1.copy(up), PI); quat.premultiply(q1); }
    /* three outcomes: clean, a stumble that only costs speed, or a real fall */
    const tough = (state.surface.powder * 0.25 + 1) * (save && input.brake ? 1.38 : 1), late = loose(spec), worst = Math.max(tilt / (spec.limit.tilt * 1.42), impact / (spec.limit.impact * tough * 1.12), moving ? Math.abs(off) / (spec.limit.yaw * 1.45) : 0, late ? 1.01 : 0);
    if (state.airTime > 0.4 && worst > 1) { endSave(null); wipeOut(impact, tilt > spec.limit.tilt * 1.42 ? 'Landed sideways' : late ? 'Still in the trick' : impact > spec.limit.impact * tough * 1.12 ? 'Too heavy' : 'Crossed up'); return; }
    const rough = state.airTime > 0.2 ? smooth(0.72, 1, worst) : 0; if (rough > 0) { vel.x *= 1 - rough * 0.38; vel.z *= 1 - rough * 0.38; state.wobble = Math.max(state.wobble, rough); }
    pos.y = patch.y; const into = vel.dot(n); vel.addScaledVector(n, -into - Math.min(impact, 2.6)); if (spec.bounce && impact > 3.5 && !input.brake) vel.addScaledVector(n, Math.min(impact, 14) * spec.bounce + 2.6);
    state.mode = 'ground'; offGround = 0; if (state.launch) state.armed = state.launch = false; if (Math.abs(off) > 0.02) yaw = wrap(yaw + off * 0.55);
    state.whip = 0; state.style = 0;
    endSave(input.brake ? 'Braced' : 'Straightened');
    emit('land', { impact, clean: tilt < 0.55 && Math.abs(off) < 0.62 && rough < 0.2, switched, airTime: state.airTime, trick, id: state.id, distance: Math.hypot(pos.x - trick.x, pos.z - trick.z) });
  }

  /* ---------- the wing ---------- */
  function openWing() {
    state.mode = 'glide'; jumpHeld = true; state.open = Math.max(state.open, 0.02); state.armed = state.launch = false; glideSpeed = Math.max(8, Math.hypot(vel.x, vel.z));
    trick ||= { from: state.last, flip: 0, spin: 0, whip: 0, style: 0, top: 0, startY: pos.y, x: pos.x, z: pos.z, used: new Set() }; trick.used.add(state.id); trick.glide = trick.glide || 0; endSave('Wing save');
    yaw = Math.hypot(vel.x, vel.z) > 2 ? Math.atan2(vel.x, vel.z) : yaw; yawRate = 0; emit('deploy');
  }
  function stepGlide(h, spec) {
    if (!input.jump) jumpHeld = false; else if (!jumpHeld && state.airTime > 0.5) { jumpHeld = true; choose(state.last); return; }
    state.open = Math.min(1, state.open + h * 1.5); const o = smooth(0, 1, state.open), dive = clamp(-input.y + (input.boost ? 1 : 0)), flareWant = clamp(input.y + (input.brake ? 1 : 0));
    state.flare += (flareWant - state.flare) * (1 - Math.exp(-h * 5));
    ground(pos.x, pos.z, pos.y); state.height = pos.y - patch.y; state.airTime += h; trick.top = Math.max(trick.top, state.height); trick.glide += h;
    /* air rises where slopes face the breeze, most of all along cliffs */
    const ridge = (1 - patch.n.y) * clamp(1 - state.height / 70) * 9; state.updraft += (ridge - state.updraft) * (1 - Math.exp(-h * 1.2));
    const aim = spec.trim + dive * spec.dive - state.flare * spec.slow; glideSpeed += (aim - glideSpeed) * (1 - Math.exp(-h * (state.flare > 0.3 ? 0.9 : 0.7)));
    const ratio = spec.glide * (1 - dive * 0.35), spare = clamp((glideSpeed - spec.stall) / 4), turn = Math.abs(state.sway);
    const sink = mix(glideSpeed / ratio * (1 + turn * 0.9), glideSpeed < spec.stall ? 3.4 : 0.35, state.flare * (glideSpeed < spec.stall ? 0.7 : spare)) - state.updraft;
    vel.y += clamp((-sink - vel.y) * 2.6 * o, -12, 34) * h; if (o < 1) vel.y -= G * (1 - o) * h;
    const lean = -input.x * spec.bank; state.sway += (lean * o - state.sway) * (1 - Math.exp(-h * spec.settle));
    yawRate = G * Math.tan(state.sway) / Math.max(glideSpeed, 8) * 1.15; yaw = wrap(yaw + yawRate * h);
    const k = 1 - Math.exp(-h * 2.2 * o); vel.x += (Math.sin(yaw) * glideSpeed - vel.x) * k; vel.z += (Math.cos(yaw) * glideSpeed - vel.z) * k;
    pos.addScaledVector(vel, h); state.surge += (dive * 0.16 - state.flare * 0.20 - state.surge) * (1 - Math.exp(-h * 4));
    fwd.set(Math.sin(yaw), clamp(vel.y / 22, -0.35, 0.15), Math.cos(yaw)).normalize(); orient(fwd, V(0, 1, 0), q1); q1.multiply(q2.setFromAxisAngle(t1.set(0, 0, 1), -state.sway * 0.85)); quat.slerp(q1, 1 - Math.exp(-h * 5));
    state.forward = glideSpeed; state.heading.copy(fwd); state.lean = -state.sway; state.slip = 0; state.carve = 0; state.load = 0; state.squash = 0; state.boosting = false; state.drive = 0;
    if (pos.y <= patch.y + 0.03 && vel.dot(patch.n) < 0.5) {
      const impact = -vel.dot(patch.n); readSurface();
      if (impact > 11 && state.open > 0.5) { wipeOut(impact, 'Flare before landing'); return; }
      if (impact > 15) { wipeOut(impact, 'Opened too low'); return; }
      const clean = impact < 5, flight = trick, time = state.airTime, wing = state.id; pos.y = patch.y; n.copy(patch.n); vel.addScaledVector(n, impact);
      set(state.last); state.mode = 'ground'; offGround = 0; state.airTime = 0;
      emit('land', { impact, clean, switched: false, airTime: time, trick: flight, id: wing, wing: true, soft: impact < 2.4, distance: Math.hypot(pos.x - flight.x, pos.z - flight.z) });
    }
  }

  /* ---------- obstacles, crashes, recovery ---------- */
  function collide() {
    gather();
    const body = state.mode === 'glide' ? 0.45 : 0.34;
    for (const o of near) {
      const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz); if (pos.y > o.top || pos.y + 1.6 < o.y) continue;
      if (o.kind === 'pine' && d < o.crown && d > o.r + body && state.clock - o.hit > 2 && state.speed > 8) { o.hit = state.clock; emit('brush', { x: o.x, z: o.z }); }   // through the branches: a near miss
      if (d > o.r + body) {
        /* dead ahead and closing fast: the last chance to steer round it or hop */
        if (!save && rest <= 0 && state.speed > 10 && state.mode !== 'crash') { const t = -(dx * vel.x + dz * vel.z) / (state.speed * state.speed); if (t > 0.05 && t < 0.40 && pos.y + vel.y * t < o.top && Math.hypot(dx + vel.x * t, dz + vel.z * t) < (o.r + body) * 0.8) beginSave('ahead', o.kind === 'pine' ? 'Tree' : o.kind === 'rock' ? 'Rock' : 'Ice'); }
        if (save?.kind === 'ahead') { const t = -(dx * vel.x + dz * vel.z) / Math.max(1, state.speed * state.speed); if (t > 0 && t < 0.5 && pos.y + vel.y * t < o.top && Math.hypot(dx + vel.x * t, dz + vel.z * t) < o.r + body) save.clear = 0; }
        continue;
      }
      const nx = dx / (d || 1), nz = dz / (d || 1), into = -(vel.x * nx + vel.z * nz);
      pos.x = o.x + nx * (o.r + body); pos.z = o.z + nz * (o.r + body);
      // a glancing blow costs speed; only a square hit throws the rider
      if (into > 9.5 && into > state.speed * 0.68) { endSave(null); wipeOut(into, o.kind === 'pine' ? 'Tree' : o.kind === 'rock' ? 'Rock' : 'Ice', o.kind); vel.x += nx * into * 1.35; vel.z += nz * into * 1.35; return; }
      if (into > 0) { vel.x += nx * into * 1.2; vel.z += nz * into * 1.2; if (into > 2) { vel.x *= 0.86; vel.z *= 0.86; state.wobble = Math.max(state.wobble, clamp(into / 12)); emit('bump', { force: into }); } }
    }
    const edge = halfSize - 25; if (Math.abs(pos.x) > edge || Math.abs(pos.z) > edge) { pos.x = clamp(pos.x, -edge, edge); pos.z = clamp(pos.z, -edge, edge); if (!crash) recover(); }
  }
  function wipeOut(force, why, struck = null) {
    if (crash) return; wheel = false;
    const flat = Math.hypot(vel.x, vel.z), sx = flat > 1 ? vel.z / flat : 1, sz = flat > 1 ? -vel.x / flat : 0, hard = clamp(force / 20, 0.3, 1);
    /* the rider keeps the speed the ride has just lost, and goes over the front */
    const thrown = vel.clone().multiplyScalar(struck ? 0.34 : 0.78); thrown.y = Math.max(thrown.y, 0) * 0.4 + 2.4 + hard * 3.0; const whirl = V(sx, 0, sz).multiplyScalar(5 + hard * 7).add(V(0, (Math.random() - 0.5) * 5, 0));
    const into = { x: vel.x, y: vel.y, z: vel.z };
    crash = { t: 0, faded: false, spin: V(6 + hard * 9, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 9) }; state.mode = 'crash'; stop = 0.05 + hard * 0.06;
    vel.multiplyScalar(0.55); vel.y = Math.max(vel.y, 0) + 1.6 + hard * 2.6;
    state.style = 0; state.whip = 0; state.open = 0; state.charge = 0; state.wobble = 0; state.boosting = false; trick = null; emit('crash', { force, why, hard, struck, into, thrown, whirl });
  }
  function stepCrash(h) {
    crash.t += h; vel.y -= G * 1.25 * h; pos.addScaledVector(vel, h); ground(pos.x, pos.z, pos.y);
    if (pos.y < patch.y + 0.14) {
      pos.y = patch.y + 0.14; const into = vel.dot(patch.n); if (into < 0) { vel.addScaledVector(patch.n, -into * 1.38); if (into < -2.5) { crash.spin.multiplyScalar(0.72); emit('tumble', { force: -into }); } }
      vel.multiplyScalar(Math.exp(-h * 2.4)); crash.spin.multiplyScalar(Math.exp(-h * 2.2));
    }
    q1.setFromEuler(new THREE.Euler(crash.spin.x * h, crash.spin.y * h, crash.spin.z * h)); quat.multiply(q1).normalize();
    state.slip = vel.length() * 0.6; state.carve = 0; state.height = pos.y - patch.y; readSurface(); state.ground.set(pos.x, patch.y, pos.z); state.forward = 0;
    if (crash.t > 0.98 && !crash.faded) { crash.faded = true; emit('fade'); }
    if (crash.t > 1.18) { crash = null; recover(); }
  }
  /** Back on the nearest trail, a little above where it went wrong, already rolling. */
  function recover(ahead = -3) {
    let best = null, d = Infinity;
    for (const t of trails) t.samples.forEach((p, i) => { const k = (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2 + (p.z > pos.z + 6 ? 900 : 0); if (k < d && i < t.samples.length - 6) { d = k; best = [t, i]; } });
    const [t, i0] = best, i = clamp(i0 + ahead, 2, t.samples.length - 8); crash = null; trick = null;
    place(t, i, isWing(state.id) ? state.last : state.id, 8); emit('recover');
  }
  function place(trail, i, id, speed) {
    const p = trail.samples[i], f = directionAt(trail, i); yaw = Math.atan2(f.x, f.z); pos.set(p.x, 0, p.z); pos.y = ground(p.x, p.z, 1e4).y; n.copy(patch.n);
    vel.copy(f).multiplyScalar(speed); yawRate = 0; orient(f, n, quat); set(id); state.mode = 'ground'; offGround = 0; bank = 0; gatherAt.x = 1e9; crash = null; trick = null; save = null; rest = Math.max(rest, 1.2); stop = 0;
    Object.assign(state, { style: 0, whip: 0, open: 0, lean: 0, flare: 0, sway: 0, surge: 0, charge: 0, squash: 0, slip: 0, airTime: 0, armed: false, steer: 0 }); air.pitch = air.yaw = 0; jumpHeld = false; lowTime = 0;
    prevPos.copy(pos); prevQuat.copy(quat);
  }

  function set(id) { state.id = id; state.whip = 0; if (isWing(id)) state.wing = id; else { state.last = id; state.open = 0; } }
  /** Swaps the ride under you. In the air the turn rate and the trick so far carry over. */
  function choose(id) {
    if (crash) return false;
    if (isWing(id)) {
      if (state.mode === 'glide') { if (id === state.id) return false; set(id); state.open = 0.3; trick.used.add(id); emit('deploy'); return true; }      // one wing for another, in flight
      if (state.armed && state.wing === id && !state.launch) { state.armed = false; return true; }
      state.wing = id;
      if (state.mode === 'air' && state.height > 2.5) { set(id); openWing(); return true; }
      if (state.mode === 'ground' && state.speed > 7) { vel.y += 5.2; emit('jump', { power: 1 }); takeOff(); state.armed = state.launch = true; return true; }
      state.armed = true; return true;                                            // opens by itself on the next big jump
    }
    if (id === state.id) return false;
    const gliding = state.mode === 'glide'; state.armed = false; set(id);
    if (gliding) { state.mode = 'air'; jumpHeld = false; state.airTime = Math.max(state.airTime, 0.4); air.pitch = air.yaw = 0; }
    if (trick) trick.used.add(id);
    emit('switch', { id, air: state.mode === 'air' }); return true;
  }

  function step(h) {
    const spec = SPECS[state.id]; state.clock += h;
    const aim = clamp(input.x, -1, 1); state.steer += (aim - state.steer) * (1 - Math.exp(-h * 11));
    if (state.mode === 'ground') stepGround(h, spec); else if (state.mode === 'air') stepAir(h, spec); else if (state.mode === 'glide') stepGlide(h, spec); else stepCrash(h);
    if (state.armed && state.mode === 'air' && (state.launch ? state.height > 0.7 && vel.y < 2.5 : state.height > 3 && (vel.y < 1.5 || state.height > 9))) { set(state.wing); openWing(); emit('switch', { id: state.wing, air: true }); }
    if (state.mode !== 'crash') collide();
    state.speed = vel.length(); state.braking = input.brake && state.mode === 'ground' && state.speed > 1.5;
  }
  state.clock = 0;

  return {
    pos, vel, quat, input, state, trails, ground,
    renderPos: V(0, 0, 0), renderQuat: new THREE.Quaternion(),
    get yaw() { return yaw; }, get trick() { return trick; }, get crashed() { return !!crash; },
    /** While the gear wheel is open the world all but stops. */
    setWheel(open) { wheel = open && !crash; },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    choose, place, recover() { if (!crash) { emit('fade'); recover(); } }, addBoost,
    /** Advances by real seconds and returns how much game time that was: less during a save, none during a hit-stop. */
    update(real) {
      rest = Math.max(0, rest - real);
      if (save && !wheel) {
        save.t += real; save.clear += real;
        if (state.mode === 'crash') save = null;
        else if (save.kind === 'ahead' && save.clear > 0.28 && save.t > 0.85) endSave('Dodged');
        else if (save.t > SAVE.longest) { save = null; rest = SAVE.rest; }                // the moment passes: whatever was coming, comes
      }
      if (stop > 0) { stop -= real; state.time = 0.02; } else { const want = wheel ? 0.10 : save ? SAVE.slow : crash && crash.t < 0.10 ? 0.35 : 1; state.time += (want - state.time) * (1 - Math.exp(-real * (want < state.time ? 22 : save || wheel ? 10 : 7))); }
      state.wheel += ((wheel ? 1 : 0) - state.wheel) * (1 - Math.exp(-real * 14));
      state.saving += ((save ? 1 : 0) - state.saving) * (1 - Math.exp(-real * 12)); state.saveLeft = save ? 1 - save.t / SAVE.longest : 0; state.danger = save ? save.kind : null;
      const dt = real * state.time;
      bank = Math.min(bank + dt, STEP * 8);
      while (bank >= STEP) { prevPos.copy(pos); prevQuat.copy(quat); step(STEP); bank -= STEP; }
      const k = bank / STEP; this.renderPos.copy(prevPos).lerp(pos, k); this.renderQuat.copy(prevQuat).slerp(quat, k);
      if (!Number.isFinite(pos.x + pos.y + pos.z + vel.x + quat.x)) place(trails[0], 2, state.last, 3);
      // stalled on a flat spot or in a hole: a gentle shove, then a reset
      lowTime = state.mode === 'ground' && state.speed < 0.8 && !input.brake && !state.finished ? lowTime + dt : 0; if (lowTime > 3) { emit('fade'); recover(8); }
      const shade = surfaceAt(pos.x, pos.z, state.probe ||= {}).sun * 1; state.sun += ((state.height > 14 ? 1 : shade) - state.sun) * (1 - Math.exp(-dt * 7));
      state.crouch += ((state.mode === 'ground' ? state.charge * 0.9 + clamp(state.speed / 40) * 0.35 + (state.boosting ? 0.2 : 0) + clamp(squashVel * 0.05) : state.mode === 'air' ? 0.30 + Math.abs(state.style) * 0.25 + clamp(Math.abs(air.pitch) / 6) * 0.45 : 0) - state.crouch) * (1 - Math.exp(-dt * 10));
      const settle = 1 - Math.exp(-dt * 7); state.airy += ((state.mode === 'air' ? smooth(0.1, 0.6, state.airTime) : 0) - state.airy) * settle; state.tuck += ((state.mode === 'air' ? clamp(Math.abs(air.pitch) / 6 + Math.abs(air.yaw) / 12) * 0.9 + 0.12 : 0) - state.tuck) * settle;
      const v = Math.abs(state.forward), engine = !!SPECS[state.id].engine, spin = engine ? 1500 + (v % 7.2) / 7.2 * 5200 * clamp(v / 4) + v * 60 : 1400, wantRpm = state.mode === 'air' && engine ? (input.boost ? 8200 : 4200) : spin + (state.boosting ? 900 : 0);
      spool += (wantRpm - spool) * (1 - Math.exp(-dt * 9)); state.rpm = spool;
      state.finished = state.finished || (pos.z > FINISH_Z && Math.abs(pos.x) < 190 && state.mode !== 'crash');
      return dt;
    },
  };
}
