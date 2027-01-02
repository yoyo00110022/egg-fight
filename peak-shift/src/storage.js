/* Everything worth keeping between visits, in one versioned record. A broken or blocked store never stops the game. */
const KEY = 'peakshift.save';
const number = (v, low = 0) => (Number.isFinite(v) && v >= low ? v : low);

function read() {
  let raw = {};
  try { raw = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* private mode or damaged record */ }
  const t = raw.trick;
  return {
    version: 1, score: number(raw.score), distance: number(raw.distance), total: number(raw.total), runs: number(raw.runs), airTime: number(raw.airTime), speed: number(raw.speed),
    trick: t && typeof t.name === 'string' && Number.isFinite(t.points) ? { name: t.name.slice(0, 80), points: t.points } : null,
    muted: raw.muted === true, tilt: raw.tilt === true, left: raw.left === true, look: typeof raw.look === 'string' ? raw.look : 'alpine', replays: raw.replays === true, quality: raw.quality === 'ultra' || raw.quality === 'balanced' ? raw.quality : null,
  };
}

export const save = read();
export function persist() { try { localStorage.setItem(KEY, JSON.stringify(save)); return true; } catch { return false; } }

/** Files a finished run. Returns the names of the records it broke. */
export function recordRun(run) {
  const broken = [];
  const beat = (key, value) => { if (value > save[key]) { if (value > 0) broken.push(key); save[key] = value; } };
  beat('score', run.score); beat('distance', run.distance); beat('airTime', run.longest); beat('speed', run.top);
  if (run.bestTrick && (!save.trick || run.bestTrick.points > save.trick.points)) { save.trick = { ...run.bestTrick }; broken.push('trick'); }
  save.runs++; persist(); return broken;
}
export const formatScore = (n) => Math.round(n).toLocaleString('en-US');
export const formatDistance = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 1e5 ? 1 : 0)} km`);
export const formatTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
