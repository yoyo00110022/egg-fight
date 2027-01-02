import { Vector3 } from 'three';
import { createEngine } from './engine.js';
import { createScenery } from './scenery.js';
import { createVehicles } from './vehicles.js';
import { createRide } from './ride.js';
import { createFlow } from './flow.js';
import { createEffects } from './effects.js';
import { createCameras } from './cameras.js';
import { createControls } from './controls.js';
import { createAudio, prepareAudio } from './audio.js';
import { createHud } from './hud.js';
import { ink } from './style.js';
import { ORDER, SPECS, isWing } from './specs.js';
import { createVantage } from './vantage.js';
import { createReplay } from './replay.js';
import { createWheel } from './wheel.js';
import { toggleFullscreen, watchFullscreen } from './fullscreen.js';
import { DEFAULT_PRESET, PRESETS, LOOKS } from './config.js';
import { save, persist, recordRun, formatScore } from './storage.js';

/** One complete session. dispose() gives back every listener, sound and GPU resource it made.
    resume (from snapshot()) carries a run over a graphics reset. */
export async function createGame(canvas, report, resume = null) {
  const life = new AbortController(), { signal } = life;
  let quality = save.quality || DEFAULT_PRESET;
  const engine = await createEngine(canvas, report, { preset: PRESETS[quality], signal });
  const { scene, camera, terrain, renderer } = engine, pause = () => new Promise((r) => setTimeout(r, 0));
  report(0.75, 'Planting the forest', 'forest'); await pause();
  const scenery = createScenery(engine), sun = { value: 1 }, clock = { value: 0 };
  report(0.82, 'Suiting up', 'riders'); await pause();
  const vehicles = createVehicles(sun, clock, (x, z, y, out) => ride.ground(x, z, y, out)); scene.add(vehicles.root);
  const ride = createRide({ terrain }), flow = createFlow({ ride, scenery });
  const effects = createEffects({ scene, terrain, camera, renderer, ride, sun });
  const vantage = createVantage(terrain), cameras = createCameras({ camera, terrain, canvas, ride, vehicles, vantage, lens: () => engine.lens, signal });
  report(0.90, 'Recording the wind', 'audio'); await pause(); prepareAudio();
  const audio = createAudio({ ride, muted: save.muted, signal });

  const pose = { steer: 0, lean: 0, squash: 0, roll: 0, crank: 0, style: 0, whip: 0, crouch: 0, open: 0, surge: 0, sway: 0, flare: 0, speed: 0, time: 0, jolt: 0, tuck: 0, airy: 0, brake: 0, wreck: 0 };
  const replay = createReplay({ ride, vehicles, effects, audio, terrain, vantage, camera, clock, params: Object.keys(pose) });
  let mode = 'ride', coast = 0, banked = 0, asked = false;
  const bank = () => { const d = flow.state.distance - banked; if (d > 0) { save.total += d; banked += d; } persist(); };
  function setMode(next) {
    mode = next; if (next !== 'ride') wheel.close(); controls.setEnabled(next === 'ride'); audio.setLevel(next === 'ride' ? 1 : next === 'ended' ? 0.3 : 0); engine.setPaused(next === 'paused');
  }
  function finish(arrived) {
    bank(); const run = { ...flow.state }, broken = recordRun(run); coast = 3.2; setMode('ended'); audio.chime(true); hud.showEnd(run, broken, arrived);
  }
  const actions = {
    choose(id) { if (mode === 'ride') ride.choose(id); },
    slot(i) { if (ORDER[i]) actions.choose(ORDER[i]); }, wing() { actions.choose(ride.state.mode === 'glide' ? ride.state.last : ride.state.wing); },
    get wheel() { return wheel; }, get replay() { return replay; },
    openWheel() { return mode === 'ride' && !ride.crashed && wheel.show(ride.state.id); },
    /** Shows the last fall. Asked for while still tumbling, the rest of the tumble is worked out at once. */
    watch() {
      if (mode !== 'ride') return; if (ride.crashed) { asked = true; for (let i = 0; i < 400 && ride.crashed; i++) simulate(1 / 60); asked = false; }
      if (!replay.ready || !replay.open()) return; hud.clearFlash(); setMode('replay'); cameras.snap(); hud.showReplay(replay.facts, replay.crashAt);
    },
    rideOn() { if (mode !== 'replay') return; replay.close(); hud.hideReplay(); vehicles.regroup(); vehicles.show(ride.state.id); cameras.snap(); controls.recentre(); setMode('ride'); },
    nextLook() { const names = Object.keys(LOOKS); save.look = names[(names.indexOf(save.look) + 1) % names.length]; persist(); hud.setLook(lookNow().label); applyLook(); engine.resize(); },
    toggleAutoReplay() { save.replays = !save.replays; persist(); hud.setAutoReplay(save.replays); },
    pause() { if (mode !== 'ride') return; setMode('paused'); bank(); hud.showPause(); },
    resume() { if (mode !== 'paused') return; hud.hidePanels(); controls.recentre(); setMode('ride'); },
    togglePause() { if (mode === 'ride') actions.pause(); else if (mode === 'paused') actions.resume(); else if (mode === 'replay') actions.rideOn(); },
    /** Back to the summit. It reuses every buffer already on the GPU, so nothing new is allocated and nothing can leak. */
    restart() {
      wheel.close(); bank(); ride.state.finished = false; ride.state.boost = 0.5; ride.place(terrain.trails[1], 3, ride.state.last, 2.5); flow.begin(); banked = 0; hit = 0; replay.forget(); hud.offer(false);
      vehicles.regroup(); effects.reset(); cameras.snap(); hud.resetScore(); hud.hidePanels(); controls.recentre(); setMode('ride');
    },
    endRun() { if (mode === 'paused') { engine.setPaused(false); finish(false); } },
    toggleCamera() { cameras.toggle(); hud.view(cameras.name); }, toggleMute() { save.muted = !save.muted; persist(); audio.setMuted(save.muted); hud.setMuted(save.muted); },
    async toggleTilt() { const want = !controls.tilt, got = await controls.setTilt(want); save.tilt = got; persist(); hud.setTilt(got, want && !got ? 'Tilt not available' : ''); },
    setQuality(q) { if (q === quality) return; quality = save.quality = q; persist(); applyQuality(); },
    toggleHand() { save.left = !save.left; persist(); hud.setHand(save.left); },
    async toggleFullscreen() { const reply = await toggleFullscreen(); if (reply) hud.note(reply); },
    tick() { audio.tick(); },
  };
  const wheel = createWheel({ choose: (id) => actions.choose(id), sound: (kind, open) => (kind === 'notch' ? audio.notch() : audio.wheel(open)), setOpen: (on) => ride.setWheel(on), signal });
  const lookNow = () => LOOKS[save.look] || LOOKS.alpine, applyLook = () => engine.post?.grade.set(...lookNow().grade);
  const controls = createControls({ ride, cameras, actions, signal }), hud = createHud({ actions, signal });
  function applyQuality() { const p = PRESETS[quality]; scenery.setDetail(p); effects.setDetail(p); hud.setQuality(quality); engine.setPreset(p); applyLook(); }

  flow.on((type, d) => {
    if (mode !== 'ride') return;
    if (type === 'crash') return;
    hud.feed(type === 'save' ? 'trick' : type, d.name, `+${formatScore(d.points)}`);
    if (type === 'trick') audio.trick(d.multiplier, d.points > 2500); else if (type === 'beacon') audio.chime(false);
  });
  ride.on((type, d) => { if (type === 'land') jolt = Math.min(14, d.impact); if (type === 'danger') hud.danger(d.kind, d.why); if (type === 'charge' && mode === 'ride') hud.charge(d.gain);
    if (type === 'crash' && mode === 'ride') { wheel.close(); hud.ouch(d.why, d.hard, `${Math.round(Math.hypot(d.into.x, d.into.y, d.into.z) * 3.6)} km/h`); hud.offer(true); }
    if (type === 'crash') { fell = 0; vehicles.bail(d.thrown, d.whirl); hit = 1; navigator.vibrate?.([70, 40, 40]); } if (type === 'save') navigator.vibrate?.(25);
    if (type === 'fade' && !asked) hud.flash(); if (type === 'recover') { vehicles.regroup(); cameras.snap(); if (save.replays && !asked && replay.ready && mode === 'ride') queueMicrotask(() => actions.watch()); } if (type === 'switch') vehicles.show(d.id); });

  let jolt = 0, hit = 0, fell = 0; const lift = new Vector3();
  /** real is wall-clock time; dt is game time, which a save slows and a heavy hit holds still. */
  const simulate = (real) => {
    const dt = ride.update(real); clock.value += dt;
    if (mode === 'ended') {
      Object.assign(ride.input, { x: 0, y: 0, boost: false, jump: false, brake: ride.state.mode !== 'air' && ride.state.speed > 0.6 }); ride.state.finished = true;
      if ((coast -= real) <= 0) { engine.setPaused(true); }
    }
    const s = ride.state;
    if (mode === 'ride' && !asked) { flow.update(dt); if (s.finished && s.mode === 'ground') finish(true); }
    vehicles.show(s.id); vehicles.root.position.copy(ride.renderPos); vehicles.root.quaternion.copy(ride.renderQuat); sun.value = s.sun;
    if (s.mode === 'crash') vehicles.root.position.sub(lift.set(0, 0.5, 0).applyQuaternion(ride.renderQuat)).y += 0.42;      // tumbles about its middle, not its wheels
    const brake = pose.brake + ((s.braking ? 1 : 0) - pose.brake) * (1 - Math.exp(-dt * 9)); fell = s.mode === 'crash' ? Math.min(1, fell + dt * 1.3) : 0;
    for (const k in pose) if (k !== 'time') pose[k] = s[k] ?? 0; pose.time = clock.value; pose.jolt = jolt; pose.brake = brake; pose.wreck = fell * (2 - fell) * 0.9; jolt = 0; vehicles.update(dt, pose); replay.record(pose);
    return dt;
  };
  const air = () => engine.post.atmosphere, inkFor = (p) => { ink.width.value = Math.min(0.022, Math.max(0.0022, camera.position.distanceTo(p) * 0.00105 * Math.tan(camera.fov * Math.PI / 360) / 0.466)); };
  /** The fall, played back: the mountain stays live, the rider comes from the recording. */
  const playBack = (real) => {
    const dt = replay.update(real), a = air(); clock.value += dt * 0.5; inkFor(replay.hip); engine.focus.copy(replay.hip); sun.value += (1 - sun.value) * Math.min(1, real * 4);
    a.speed += (0.15 - a.speed) * Math.min(1, real * 5); a.save = a.wheel = 0; a.flash = 0; a.hit = replay.hit * 0.8;
    engine.view.update(camera); effects.updateReplay(dt, replay.ghost); scenery.update(dt, camera, engine.view); audio.update(real); hud.replay(replay);
  };
  const frame = (real) => {
    if (mode === 'replay') { playBack(real); return; }
    controls.update(real); const dt = simulate(real), s = ride.state, a = air(); inkFor(ride.renderPos);
    cameras.update(real); engine.focus.copy(vehicles.bailing ? vehicles.fallenAt : ride.renderPos); engine.focus.y += isWing(s.id) ? SPECS[s.id].camera.look + 0.5 : 0.6;
    a.speed += ((Math.min(1, Math.max(0, (s.speed - 12) / 26)) + (s.boosting ? 0.55 : 0)) - a.speed) * (1 - Math.exp(-real * 4)); a.save = s.saving * (1 - s.wheel); a.wheel = s.wheel; hit = Math.max(0, hit - real * (s.time < 0.1 && !wheel.open ? 0.3 : 1.25)); a.hit = hit; a.flash += ((s.boosting ? 1 : 0) - a.flash) * (1 - Math.exp(-dt * 8));
    engine.view.update(camera); effects.update(dt); scenery.update(dt, camera, engine.view); audio.update(real); hud.update(real, flow.state, s);
  };
  engine.onUpdate(frame);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (mode === 'replay') actions.rideOn(); actions.pause(); bank(); } }, { signal });
  addEventListener('pagehide', bank, { signal });

  if (resume) {
    const t = terrain.trails[resume.trail]; ride.place(t, resume.index, resume.ride, 4); flow.begin(); Object.assign(flow.state, resume.flow); banked = flow.state.distance; ride.state.boost = resume.boost;
    resume.taken.forEach((i) => scenery.take(scenery.beacons[i]));
  } else { ride.place(terrain.trails[1], 3, 'bike', 2.5); flow.begin(); }
  for (let i = 0; i < 4; i++) ride.update(1 / 60);
  hud.setLook(lookNow().label); hud.setAutoReplay(save.replays);
  vehicles.show(ride.state.id); vehicles.root.position.copy(ride.renderPos); vehicles.root.quaternion.copy(ride.renderQuat); vehicles.update(1, pose); engine.focus.copy(ride.renderPos); cameras.update(0);
  applyQuality(); hud.setMuted(save.muted); hud.setTilt(false); hud.setHand(save.left); watchFullscreen((on) => hud.setFullscreen(on), signal); engine.view.update(camera); scenery.update(1, camera, engine.view);
  report(0.94, 'Warming up the lenses', 'audio'); await pause();
  for (const k of Object.values(vehicles.rides)) k.root.visible = true;                     // compile every ride now, so no switch ever stutters
  await engine.start();
  for (const [id, k] of Object.entries(vehicles.rides)) k.root.visible = id === ride.state.id;
  hud.reveal();

  return {
    engine, scenery, vehicles, ride, flow, replay, wheel, vantage, effects, cameras, controls, audio, hud, actions, save, frame,
    get mode() { return mode; }, get quality() { return quality; },
    snapshot() {
      let trail = 0, index = 2, d = Infinity; const p = ride.pos;
      terrain.trails.forEach((t, a) => t.samples.forEach((q, i) => { const k = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (k < d && i < t.samples.length - 6) { d = k; trail = a; index = i; } }));
      return { trail, index, ride: ride.state.last, boost: ride.state.boost, flow: structuredClone(flow.state), taken: scenery.beacons.flatMap((b, i) => (b.taken ? [i] : [])) };
    },
    dispose() { bank(); life.abort(); controls.dispose(); wheel.dispose(); hud.dispose(); audio.dispose(); engine.dispose(); },
  };
}
