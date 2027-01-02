import { SPECS, isWing } from './specs.js';
import { clamp } from './noise.js';

const TAU = Math.PI * 2;
const turns = (a) => Math.floor((Math.abs(a) + 1.0) / TAU);           // the landing assist rounds off the last stretch
const halves = (a) => Math.floor((Math.abs(a) + 0.65) / Math.PI);

/** Names and prices everything done between two landings. */
export function readTrick({ trick, airTime, id, clean, switched, soft, distance }) {
  const parts = []; let points = 0;
  const flips = turns(trick.flip), spins = halves(trick.spin), whips = turns(trick.whip), names = ['', '', 'Double ', 'Triple ', 'Quad '];
  if (flips) { parts.push(`${names[Math.min(flips, 4)]}${trick.flip < 0 ? 'Backflip' : 'Frontflip'}`); points += 600 * flips * (1 + (flips - 1) * 0.6); }
  if (spins) { parts.push(String(spins * 180)); points += 260 * spins * (1 + (spins - 1) * 0.25); }
  if (whips) { parts.push(`${names[Math.min(whips, 4)]}Tailwhip`); points += 430 * whips; }
  if (trick.style > 0.25) { const s = SPECS[id].style || SPECS[trick.from].style; if (s && s.kind !== 'tailwhip') { parts.push(s.name); points += 150 + trick.style * s.rate; } }
  const rides = [...trick.used].filter((r) => !isWing(r)).length;
  if (rides > 1) { parts.push(rides > 2 ? `Peak Shift x${rides - 1}` : 'Peak Shift'); points += 350 * (rides - 1) ** 1.3; }
  if (trick.glide > 1.5) { parts.push(soft ? 'Feather landing' : 'Wing ride'); points += 90 * Math.min(trick.glide, 25) + (soft ? 400 : 0); }
  const plain = airTime - (trick.glide || 0);
  if (plain > 0.9) { if (!parts.length) parts.push(plain > 2.2 ? 'Huge air' : 'Big air'); points += 120 * plain ** 1.3; }
  if (switched && parts.length) { parts.push('to switch'); points += 120; }
  if (!parts.length) return null;
  if (!clean) points *= 0.5;
  return { name: parts.join(' '), points: Math.round(points / 10) * 10, clean, airTime, distance };
}

/** Score, multiplier and boost for one run. */
export function createFlow({ ride, scenery }) {
  const fresh = () => ({ score: 0, multiplier: 1, timer: 0, distance: 0, airTime: 0, longest: 0, bestTrick: null, tricks: 0, crashes: 0, saves: 0, beacons: 0, drop: 0, time: 0, top: 0 });
  const state = fresh(), listeners = new Set(), tell = (type, data) => listeners.forEach((fn) => fn(type, data));
  let carve = 0, lastX = null, lastZ = 0, startY = 0;
  const HOLD = 9, MAX = 10;
  const award = (points, name, kind = 'trick') => { const won = Math.round(points * state.multiplier); state.score += won; tell(kind, { name, points: won, multiplier: state.multiplier }); return won; };

  ride.on((type, d) => {
    if (type === 'land') {
      state.airTime += d.airTime; state.longest = Math.max(state.longest, d.airTime);
      const t = readTrick(d); if (!t) return;
      const won = award(t.points, t.clean ? t.name : `${t.name}, sketchy`); state.tricks++;
      if (!state.bestTrick || won > state.bestTrick.points) state.bestTrick = { name: t.name, points: won };
      if (t.clean) { state.multiplier = Math.min(MAX, state.multiplier + (t.points > 900 ? 2 : 1)); ride.addBoost(0.16 + t.points / 4500); }
      state.timer = HOLD;
    } else if (type === 'save') { state.saves++; state.timer = HOLD; state.multiplier = Math.min(MAX, state.multiplier + 1); award(400, `${d.by}!`, 'save'); }
    else if (type === 'crash') { state.crashes++; tell('crash', { name: d.why, lost: state.multiplier }); state.multiplier = 1; state.timer = 0; carve = 0; } else if (type === 'brush') award(60, 'Close call', 'small');
  });
  return {
    state, on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    begin() { Object.assign(state, fresh()); carve = 0; lastX = null; startY = ride.pos.y; scenery.reset(); },
    update(dt) {
      const r = ride.state, p = ride.pos; if (r.finished) return;
      state.time += dt; state.top = Math.max(state.top, r.speed); state.drop = Math.max(state.drop, startY - p.y);
      if (lastX !== null) { const d = Math.hypot(p.x - lastX, p.z - lastZ); if (d < 8) state.distance += d; } lastX = p.x; lastZ = p.z;
      if (state.timer > 0 && r.mode === 'ground') { state.timer -= dt; if (state.timer <= 0) { state.multiplier = Math.max(1, state.multiplier - 1); state.timer = state.multiplier > 1 ? HOLD * 0.5 : 0; } }
      /* long carves and slides trickle points and boost */
      if (r.mode === 'ground' && r.carve > 0.35 && r.speed > 8) { carve += dt * r.carve * r.speed; ride.addBoost(dt * 0.085 * r.carve); state.timer = Math.max(state.timer, 1.5); }
      else if (carve > 0) { if (carve > 16) award(Math.round(carve * 4 / 10) * 10, r.slip > 3 ? 'Power slide' : 'Deep carve', 'small'); carve = 0; }
      ride.addBoost(dt * (0.010 + 0.004 * state.multiplier) * clamp(r.speed / 20));
      for (const b of scenery.beacons) if (!b.taken && Math.hypot(b.x - p.x, b.z - p.z) < 6.5 && Math.abs(p.y - b.y) < 12) { scenery.take(b); state.beacons++; ride.addBoost(0.22); state.timer = HOLD; award(200, 'Beacon', 'beacon'); }
    },
  };
}
