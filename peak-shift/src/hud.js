import { formatScore, formatDistance, formatTime, save } from './storage.js';
import { SPECS } from './specs.js';
import { icon } from './icons.js';
import { ANGLES } from './replay.js';

const $ = (id) => document.getElementById(id);
/** Writes only when something changed, so the browser never lays out text for nothing. */
const text = (id) => { const el = $(id); let last = null; return (v) => { if (v !== last) { last = v; el.textContent = v; } }; };
const fill = (selector) => { const el = document.querySelector(selector); let last = -1; return (v) => { const k = Math.round(v * 100); if (k !== last) { last = k; el.style.transform = `scaleX(${k / 100})`; } }; };

export function createHud({ actions, signal }) {
  const put = Object.fromEntries(['hudScore', 'hudMulti', 'hudSpeed', 'hudNote', 'feedName', 'feedPoints', 'boost', 'brake', 'jump', 'saveWhy', 'saveHow'].map((id) => [id, text(id)])), timerBar = fill('#hudTimer i'), boostBar = fill('#hudBoost i');
  const on = (id, fn) => $(id).addEventListener('click', () => { actions.tick(); fn(); }, { signal });
  on('resume', actions.resume); on('restart', actions.restart); on('endRun', actions.endRun); on('again', actions.restart); on('soundToggle', actions.toggleMute); on('tilt', actions.toggleTilt);
  on('handed', actions.toggleHand); on('look', actions.nextLook); on('autoReplay', actions.toggleAutoReplay); on('watch', actions.watch); on('rideOn', actions.rideOn); on('replayPlay', () => actions.replay.toggle());
  $('angles').innerHTML = Object.entries(ANGLES).map(([id, label]) => `<button type="button" data-angle="${id}" aria-pressed="false">${label}</button>`).join('');
  $('angles').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { actions.tick(); actions.replay.choose(b.dataset.angle); } }, { signal });
  { const bar = $('scrub'); let id = null; const go = (e) => { const b = bar.getBoundingClientRect(); actions.replay.seek((e.clientX - b.left) / b.width); };
    bar.addEventListener('pointerdown', (e) => { e.preventDefault(); id = e.pointerId; bar.setPointerCapture(id); go(e); }, { signal }); bar.addEventListener('pointermove', (e) => { if (e.pointerId === id) go(e); }, { signal });
    for (const t of ['pointerup', 'pointercancel']) bar.addEventListener(t, (e) => { if (e.pointerId === id) id = null; }, { signal });
    bar.addEventListener('keydown', (e) => { const d = { ArrowLeft: -0.02, ArrowRight: 0.02, Home: -1, End: 1 }[e.code]; if (d) { e.preventDefault(); e.stopPropagation(); actions.replay.seek(actions.replay.progress + d); } }, { signal }); }
  { let at = -1e9; const go = () => actions.toggleFullscreen(); $('fullscreen').addEventListener('pointerup', () => { at = performance.now(); go(); }, { signal }); $('fullscreen').addEventListener('click', () => { if (performance.now() - at > 700) go(); }, { signal }); }
  on('qualityUltra', () => actions.setQuality('ultra')); on('qualityBalanced', () => actions.setQuality('balanced'));
  let replayed = -1, playing = null, angle = '', shot = '', ouchTimer = 0, offerTimer = 0, viewTimer = 0, wing = '', noteTimer = 0, feedTimer = 0, flashTimer = 0, shown = 0, big = 0, ride = '', armed = null, saving = false, left = -1, meter = '', gainTimer = 0;
  const show = (id) => {
    for (const p of ['pausePanel', 'endPanel']) $(p).hidden = p !== id;
    $('veil').hidden = !id; $('hud').classList.toggle('dimmed', !!id); $('controls').inert = !!id;
    if (id) $(id).querySelector('.main').focus({ preventScroll: true }); else document.activeElement?.blur?.();
  };
  return {
    update(dt, flow, state) {
      shown += (flow.score - shown) * Math.min(1, dt * 9); if (Math.abs(flow.score - shown) < 1) shown = flow.score;
      put.hudScore(formatScore(shown)); put.hudMulti(`x${flow.multiplier}`); timerBar(flow.multiplier > 1 ? Math.min(1, flow.timer / 9) : 0); boostBar(state.boost);
      put.hudSpeed(String(Math.round(state.speed * 3.6)));
      put.hudNote(state.mode === 'glide' ? `${Math.round(state.height)} m up${state.updraft > 1.2 ? ', lift' : ''}` : state.armed ? 'Wing ready' : state.mode === 'air' && state.height > 3 ? `${Math.round(state.height)} m up` : `${formatDistance(flow.distance)}`);
      const air = state.mode === 'air', glide = state.mode === 'glide'; put.boost(glide ? 'Dive' : air ? 'Trick' : 'Boost'); put.brake(glide ? 'Flare' : air ? (state.danger === 'drop' ? 'Brace' : 'Level') : 'Brake');
      if (!!state.danger !== saving) { saving = !!state.danger; $('save').classList.toggle('on', saving); $('controls').classList.toggle('saving', saving); }
      if (saving) { const k = Math.round(state.saveLeft * 50); if (k !== left) { left = k; $('saveRing').style.strokeDashoffset = String(100 - k * 2); } }
      const full = state.boost > 0.995, lit = state.boosting ? 'burn' : full ? 'full' : ''; if (lit !== meter) { meter = lit; $('hudBoost').className = lit; $('boost').classList.toggle('ready', full && !state.boosting); } put.jump(glide ? 'Drop' : 'Jump');
      if (state.id !== ride) { ride = state.id; $('gearIcon').innerHTML = icon(ride); $('gearName').textContent = SPECS[ride].label; $('gear').setAttribute('aria-label', `Gear wheel. Riding: ${SPECS[ride].label}`); }
      if (state.wing !== wing) { wing = state.wing; $('wingIcon').innerHTML = icon(wing); }
      if (state.armed !== armed) { armed = state.armed; $('wing').classList.toggle('armed', armed); }
    },
    /** kind: trick, beacon, small or crash. A small note never covers a trick that has just been named. */
    feed(kind, name, points) {
      const now = performance.now(); if (kind === 'small' && now < big) return;
      if (kind !== 'small') big = now + 1500;
      put.feedName(name); put.feedPoints(points); const el = $('feed'); el.className = `on ${kind === 'small' || kind === 'beacon' ? 'small' : ''} ${kind === 'crash' ? 'bad' : ''}`;
      clearTimeout(feedTimer); feedTimer = setTimeout(() => el.classList.remove('on'), kind === 'small' ? 1100 : 1900);
    },
    /** Names the danger and the way out. */
    danger(kind, why) { put.saveWhy(kind === 'ahead' ? `${why}!` : 'Save it!'); put.saveHow(kind === 'ahead' ? 'Steer clear or jump' : kind === 'drop' ? 'Hold Brace or tap Wing' : why === 'Let go of the trick' ? 'Let go of the trick' : 'Hold Level or tap Wing'); },
    /** A kick of the meter when boost is earned. */
    charge(gain) { const el = $('boostGain'); el.textContent = `+${Math.round(gain * 100)}%`; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); clearTimeout(gainTimer); gainTimer = setTimeout(() => el.classList.remove('on'), 900); },
    /** The blow lands: a shout, what went wrong, and the offer to see it again. */
    ouch(why, hard, fact) {
      const words = hard > 0.8 ? ['OUCH!', 'CRUNCH!', 'THAT HURT!'] : hard > 0.5 ? ['OUCH!', 'OOF!', 'WHAM!'] : ['OOF!', 'OW!', 'BONK!']; $('ouchWord').textContent = words[Math.floor(Math.random() * words.length)]; $('ouchWhy').textContent = `${why}${fact ? `, ${fact}` : ''}`;
      const el = $('ouch'); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); clearTimeout(ouchTimer); ouchTimer = setTimeout(() => el.classList.remove('on'), 1700);
    },
    offer(on) { clearTimeout(offerTimer); $('watch').classList.toggle('on', on); $('watch').tabIndex = on ? 0 : -1; if (on) offerTimer = setTimeout(() => this.offer(false), 7000); },
    view(name) { const el = $('viewName'); el.textContent = name; el.classList.add('on'); clearTimeout(viewTimer); viewTimer = setTimeout(() => el.classList.remove('on'), 1300); },
    showReplay(facts, crashAt) {
      $('replay').hidden = false; $('hud').classList.add('dimmed'); $('controls').inert = true; $('controls').classList.add('away'); $('ouch').classList.remove('on'); this.offer(false); replayed = -1; playing = null; angle = shot = '';
      $('replayWhy').textContent = facts.why; $('replayFacts').textContent = [`${Math.round(facts.speed * 3.6)} km/h`, facts.air > 0.5 ? `${facts.air.toFixed(1)} s of air` : '', facts.label].filter(Boolean).join(', '); $('scrubMark').style.left = `${(crashAt * 100).toFixed(1)}%`; $('rideOn').focus({ preventScroll: true });
    },
    hideReplay() { $('replay').hidden = true; $('hud').classList.remove('dimmed'); $('controls').inert = false; $('controls').classList.remove('away'); document.activeElement?.blur?.(); },
    replay(r) {
      const k = Math.round(r.progress * 1000); if (k !== replayed) { replayed = k; $('scrubFill').style.transform = `scaleX(${k / 1000})`; $('scrubKnob').style.left = `${k / 10}%`; $('scrub').setAttribute('aria-valuenow', String(Math.round(k / 10))); }
      if (r.playing !== playing) { playing = r.playing; $('replayPlay').setAttribute('aria-pressed', String(playing)); $('replayPlay').setAttribute('aria-label', playing ? 'Pause replay' : 'Play replay'); }
      if (r.angle !== angle) { angle = r.angle; for (const b of $('angles').children) b.setAttribute('aria-pressed', String(b.dataset.angle === angle)); }
      if (r.camera !== shot) { shot = r.camera; $('replayShot').textContent = `${ANGLES[shot]} cam`; }
    },
    setLook(label) { $('look').textContent = `Look: ${label}`; }, setAutoReplay(on) { $('autoReplay').textContent = on ? 'Auto replay on' : 'Auto replay off'; $('autoReplay').setAttribute('aria-pressed', String(on)); },
    clearFlash() { clearTimeout(flashTimer); $('flash').classList.remove('on'); },
    flash() { const el = $('flash'); el.classList.add('on'); clearTimeout(flashTimer); flashTimer = setTimeout(() => el.classList.remove('on'), 380); },
    showPause() {
      $('bestScore').textContent = formatScore(save.score); $('bestTotal').textContent = formatDistance(save.total);
      $('bestTrick').textContent = save.trick ? `${save.trick.name}, ${formatScore(save.trick.points)}` : 'None yet'; show('pausePanel');
    },
    showEnd(run, broken, arrived) {
      $('endTitle').textContent = arrived ? 'Valley reached' : 'Run ended'; $('endScore').textContent = formatScore(run.score); $('endScore').classList.toggle('new', broken.includes('score'));
      $('endNote').textContent = broken.includes('score') ? 'New best run' : `Best run ${formatScore(save.score)}`;
      const rows = [['Distance', formatDistance(run.distance), 'distance'], ['Time', formatTime(run.time)], ['Longest air', `${run.longest.toFixed(1)} s`, 'airTime'], ['Top speed', `${Math.round(run.top * 3.6)} km/h`, 'speed'], ['Saves', String(run.saves)], ['Beacons', String(run.beacons)], ['Best trick', run.bestTrick ? `${run.bestTrick.name}, ${formatScore(run.bestTrick.points)}` : 'None', 'trick', true]];
      $('endFacts').replaceChildren(...rows.map(([label, value, key, wide]) => { const d = document.createElement('div'), t = document.createElement('dt'), v = document.createElement('dd'); t.textContent = label; v.textContent = value; d.classList.toggle('new', !!key && broken.includes(key)); d.classList.toggle('all', !!wide); d.append(t, v); return d; }));
      show('endPanel');
    },
    hidePanels() { show(null); }, resetScore() { shown = 0; },
    setMuted(m) { $('mute').setAttribute('aria-pressed', String(m)); $('mute').setAttribute('aria-label', m ? 'Turn sound on' : 'Mute sound'); $('soundToggle').textContent = m ? 'Sound off' : 'Sound on'; $('soundToggle').setAttribute('aria-pressed', String(!m)); },
    setTilt(t, note) { $('tilt').textContent = note || (t ? 'Tilt steering on' : 'Tilt steering off'); $('tilt').setAttribute('aria-pressed', String(t)); },
    setHand(left) { $('controls').classList.toggle('lefty', left); $('hud').classList.toggle('lefty', left); $('handed').textContent = left ? 'Left-handed' : 'Right-handed'; $('handed').setAttribute('aria-pressed', String(left)); },
    setFullscreen(on) { $('fullscreen').setAttribute('aria-pressed', String(on)); $('fullscreen').setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen'); },
    /** A short line of help that closes by itself. */
    note(message) { const el = $('note'); el.textContent = message; el.classList.add('on'); clearTimeout(noteTimer); noteTimer = setTimeout(() => el.classList.remove('on'), 5200); },
    setQuality(q) { $('qualityUltra').setAttribute('aria-pressed', String(q === 'ultra')); $('qualityBalanced').setAttribute('aria-pressed', String(q === 'balanced')); document.documentElement.dataset.quality = q; },
    reveal() { $('hud').hidden = false; },
    dispose() { clearTimeout(ouchTimer); clearTimeout(offerTimer); clearTimeout(viewTimer); $('ouch').classList.remove('on'); $('watch').classList.remove('on'); $('viewName').classList.remove('on'); $('replay').hidden = true; $('controls').classList.remove('away'); $('angles').innerHTML = ''; clearTimeout(feedTimer); clearTimeout(flashTimer); clearTimeout(noteTimer); clearTimeout(gainTimer); $('save').classList.remove('on'); $('controls').classList.remove('saving'); $('note').classList.remove('on'); $('feed').className = ''; $('flash').classList.remove('on'); show(null); $('hud').hidden = true; },
  };
}
