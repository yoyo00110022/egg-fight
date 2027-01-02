import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/* points: 0 hip, 1 left shoulder, 2 right shoulder, 3 left hand, 4 right hand, 5 left foot, 6 right foot */
const SOLID = [[0, 1, 0.47], [0, 2, 0.47], [1, 2, 0.38]];
const LOOSE = [[1, 3, 0.20, 0.54], [2, 4, 0.20, 0.54], [0, 5, 0.36, 0.84], [0, 6, 0.36, 0.84], [5, 6, 0.16, 1.3], [3, 4, 0.14, 1.4], [3, 0, 0.18, 1.2], [4, 0, 0.18, 1.2]];
const RADIUS = [0.17, 0.15, 0.15, 0.06, 0.06, 0.05, 0.05], STEP = 1 / 90, G = 9.81;

/** A thrown rider: seven linked points that fall, hit the ground and drag, in world space.
    The articulated body is then posed from them, so arms and legs trail and fold by themselves. */
export function createRagdoll(ground) {
  const now = RADIUS.map(() => V()), old = RADIUS.map(() => V()), d = V(), patch = { y: 0, n: V(0, 1, 0), wood: false }, mid = V(), spine = V(), wide = V(), front = V();
  let bank = 0;
  const pull = (a, b, want, share = 0.5) => { d.subVectors(now[b], now[a]); const l = d.length() || 1e-4; d.multiplyScalar((l - want) / l); now[a].addScaledVector(d, share); now[b].addScaledVector(d, share - 1); };
  function step() {
    for (let i = 0; i < 7; i++) { const p = now[i], q = old[i], x = p.x, y = p.y, z = p.z; p.x += (p.x - q.x) * 0.997; p.y += (p.y - q.y) * 0.997 - G * STEP * STEP; p.z += (p.z - q.z) * 0.997; q.set(x, y, z); }
    for (let pass = 0; pass < 6; pass++) {
      for (const [a, b, l] of SOLID) pull(a, b, l);
      for (const [a, b, least, most] of LOOSE) { const l = now[a].distanceTo(now[b]); if (l > most) pull(a, b, most, a === 0 || a < 3 ? 0.25 : 0.5); else if (l < least) pull(a, b, least); }
    }
    for (let i = 0; i < 7; i++) {
      const p = now[i], g = ground(p.x, p.z, p.y + 0.5, patch), deep = g.y + RADIUS[i] - p.y; if (deep <= 0) continue;
      // pushed out along the slope, keeps sliding, loses some speed to the snow
      const q = old[i], vx = p.x - q.x, vy = p.y - q.y, vz = p.z - q.z, into = vx * g.n.x + vy * g.n.y + vz * g.n.z, grip = 0.90, back = into < 0 ? -into * 1.25 : 0;
      p.addScaledVector(g.n, deep * g.n.y); q.set(p.x - (vx * grip + g.n.x * back), p.y - (vy * grip + g.n.y * back), p.z - (vz * grip + g.n.z * back));
    }
  }
  return {
    get hip() { return now[0]; },
    /** points: seven world positions. velocity: how the rider leaves the ride. whirl: turning speed about its own centre. */
    start(points, velocity, whirl) {
      mid.set(0, 0, 0); points.forEach((p) => mid.addScaledVector(p, 1 / 7)); bank = 0;
      points.forEach((p, i) => { now[i].copy(p); d.subVectors(p, mid); const spin = front.crossVectors(whirl, d), loose = i > 2 ? 2.2 : 0.3; old[i].copy(p).addScaledVector(velocity, -STEP).addScaledVector(spin, -STEP).add(d.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(loose * STEP)); });
    },
    update(dt) { bank = Math.min(bank + dt, STEP * 8); while (bank >= STEP) { step(); bank -= STEP; } },
    /** World-space pose in the form the rider expects. */
    read(out) {
      mid.addVectors(now[1], now[2]).multiplyScalar(0.5); spine.subVectors(mid, now[0]).normalize(); wide.subVectors(now[1], now[2]).normalize(); front.crossVectors(wide, spine).normalize();
      out.hip.copy(now[0]); out.chest.copy(now[0]).addScaledVector(spine, 0.46); out.facing.copy(front); out.look.copy(front).addScaledVector(spine, 0.15); out.hands[0].copy(now[3]); out.hands[1].copy(now[4]); out.feet[0].copy(now[5]); out.feet[1].copy(now[6]);
      out.soleUp.copy(now[0]).addScaledVector(now[5], -0.5).addScaledVector(now[6], -0.5).normalize(); out.toe[0].copy(front); out.toe[1].copy(front); out.upright.copy(spine); return out;
    },
  };
}
