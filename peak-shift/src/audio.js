import { clamp, mix, smooth } from './noise.js';
import { SPECS } from './specs.js';

/* Every sound is synthesised here; there are no audio files. */
const TAU = Math.PI * 2;

const RATE = 44100;
function noiseBuffer(seconds, shape) {
  const b = new AudioBuffer({ numberOfChannels: 2, length: Math.floor(RATE * seconds), sampleRate: RATE });
  for (let c = 0; c < 2; c++) shape(b.getChannelData(c), RATE);
  return b;
}
let recorded = null;
/** Renders every noise texture once, during loading, so the first touch starts sound without a hitch. */
export function prepareAudio() { if (typeof AudioBuffer === 'undefined') return null; return (recorded ||= { white: noiseBuffer(2, white), pink: noiseBuffer(5, pink), crunch: noiseBuffer(3, crunch), clicks: noiseBuffer(2, clicks), flutter: noiseBuffer(3, flutter) }); }

const white = (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; };
const pink = (d) => {
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; a = 0.99765 * a + w * 0.099; b = 0.963 * b + w * 0.2965; c = 0.57 * c + w * 1.0527; d[i] = (a + b + c + w * 0.1848) * 0.22; }
  const fade = Math.min(4000, d.length >> 2);             // overlap the ends so the loop has no click
  for (let i = 0; i < fade; i++) { const k = i / fade; d[i] = d[i] * k + d[d.length - fade + i] * (1 - k); }
};
/** Thousands of tiny snow grains breaking: short decaying bursts at random moments. */
const crunch = (d, rate) => {
  const grains = Math.floor(d.length / rate * 340);
  for (let g = 0; g < grains; g++) {
    const at = Math.floor(Math.random() * d.length), len = Math.floor(rate * (0.002 + Math.random() * 0.011)), amp = Math.random() ** 3 * 0.95, tone = 0.25 + Math.random() * 0.6;
    let low = 0;
    for (let i = 0; i < len; i++) { low += ((Math.random() * 2 - 1) - low) * tone; d[(at + i) % d.length] += low * amp * (1 - i / len) ** 2; }
  }
};

/** One cycle of a single-cylinder four-stroke: every order is present, so it barks instead of humming. */
function engineWave(ctx, falloff, rough) {
  const n = 160, re = new Float32Array(n), im = new Float32Array(n);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 1; k < n; k++) {
    const order = k / 2, a = (k % 2 === 0 ? 1 : 0.55 * rough) / Math.max(order, 0.5) ** falloff, p = rnd() * TAU;
    re[k] = Math.cos(p) * a; im[k] = Math.sin(p) * a;
  }
  return ctx.createPeriodicWave(re, im);
}

/** A freehub: evenly spaced metallic clicks, 48 to a wheel turn. */
const clicks = (d, rate) => {
  const n = 96, gap = d.length / n;
  for (let c = 0; c < n; c++) { const at = Math.floor(c * gap), amp = 0.75 + Math.random() * 0.25; for (let i = 0; i < rate * 0.005; i++) d[(at + i) % d.length] += (Math.sin(i * TAU * 4300 / rate) + 0.6 * Math.sin(i * TAU * 7100 / rate) + (Math.random() - 0.5) * 0.7) * Math.exp(-i / (rate * 0.0009)) * amp; }
};
/** Ripstop snapping in the wind: soft-edged slaps at uneven moments. */
const flutter = (d, rate) => {
  for (let t = 0; t < d.length;) { const len = Math.floor(rate * (0.022 + Math.random() * 0.03)), amp = 0.35 + Math.random() * 0.65; let low = 0; for (let i = 0; i < len; i++) { low += ((Math.random() * 2 - 1) - low) * 0.22; d[(t + i) % d.length] += low * amp * Math.sin(i / len * Math.PI) ** 0.6 * 1.6; } t += Math.floor(rate * (0.045 + Math.random() * 0.055)); }
};

/** The whole sound graph, for a live or an offline context. */
export function createSoundscape(ctx) {
  const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  const filter = (type, f, q, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (to) b.connect(to); return b; };
  const sources = [];
  const play = (node) => { node.start(); sources.push(node); return node; };
  /* every loop remembers its own rate, so slow motion can pull the whole world down in pitch together */
  const loops = []; let pitch = 1, pulse = 0;
  const spin = (l, rate, time = 0.05) => { l.rate = rate; ramp(l.node.playbackRate, rate * pitch, time); };
  const loop = (buffer, to, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = rate; s.connect(to); play(s); const l = { node: s, rate }; loops.push(l); return l; };
  const ramp = (param, value, time = 0.05) => param.setTargetAtTime(value, ctx.currentTime, time);

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -14; limiter.knee.value = 10; limiter.ratio.value = 8; limiter.attack.value = 0.004; limiter.release.value = 0.18;
  const master = gain(0.85, ctx.destination); limiter.connect(master);
  const duck = gain(1, limiter), hush = filter('lowpass', 20000, 0.5, duck), world = gain(0, hush), effects = gain(0.9, limiter);
  const buffers = prepareAudio();

  /* dirt bike: a mellow and a hard-edged wave, cross-faded by load, through an exhaust-shaped filter chain */
  const engineOut = gain(0, world), body = filter('peaking', 150, 1.1, engineOut); body.gain.value = 7;
  const rasp = filter('peaking', 620, 1.4, body); rasp.gain.value = 4;
  const muffler = filter('lowpass', 700, 0.6, rasp), drive = ctx.createWaveShaper();
  drive.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 2.2) / Math.tanh(2.2)); drive.connect(muffler);
  const soft = gain(0.5, drive), hard = gain(0, drive);
  const voice = (wave, to, detune) => { const o = ctx.createOscillator(); o.setPeriodicWave(wave); o.frequency.value = 7; o.detune.value = detune; o.connect(to); return play(o); };
  const mellow = engineWave(ctx, 1.25, 1.1), bright = engineWave(ctx, 0.62, 0.8);
  const voices = [voice(mellow, soft, 0), voice(bright, hard, -4), voice(bright, hard, 5)];
  const breath = gain(0, engineOut), breathBand = filter('bandpass', 900, 0.8, breath); loop(buffers.pink, breathBand);

  /* freehub, bearings, canopy, boost */
  const hubGain = gain(0, world), hubTone = filter('highpass', 1800, 0.7, hubGain), hub = loop(buffers.clicks, hubTone);
  const humGain = gain(0, world), humTone = filter('bandpass', 420, 6, humGain), humAir = filter('bandpass', 1900, 2.5, humGain), hum = ctx.createOscillator(); hum.type = 'triangle'; hum.frequency.value = 200; hum.connect(humTone); play(hum); const grind = gain(0.5, humAir); loop(buffers.pink, grind, 1.3);
  const canopyGain = gain(0, world), canopyTone = filter('bandpass', 620, 0.6, canopyGain), canopy = loop(buffers.flutter, canopyTone);
  const boostGain = gain(0, world), boostTone = filter('bandpass', 900, 1.1, boostGain); loop(buffers.white, boostTone);
  const scrapeGain = gain(0, world), scrapeTone = filter('bandpass', 3600, 3.2, scrapeGain); loop(buffers.white, scrapeTone, 1.1);

  /* ground */
  const crunchGain = gain(0, world), crunchTone = filter('lowpass', 3200, 0.5, crunchGain), crunchSource = loop(buffers.crunch, crunchTone);
  const rollGain = gain(0, world), rollTone = filter('lowpass', 260, 0.7, rollGain); loop(buffers.pink, rollTone, 0.8);
  const slipGain = gain(0, world), slipTone = filter('bandpass', 1400, 0.7, slipGain); loop(buffers.white, slipTone, 0.9);

  /* wind: two drifting bands, so it gusts instead of hissing */
  const windGain = gain(0, world), windLow = filter('bandpass', 320, 0.8, windGain), howlGain = gain(0, world), howl = filter('bandpass', 720, 7, howlGain);
  loop(buffers.pink, windLow, 0.7); loop(buffers.pink, howl, 1.1);

  const burst = (buffer, to, at, length, peak, attack = 0.003) => {
    const s = ctx.createBufferSource(), g = gain(0, to); s.buffer = buffer; s.connect(g);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + attack); g.gain.exponentialRampToValueAtTime(0.0005, at + length);
    s.start(at, Math.random() * (buffer.duration - 0.2), length + 0.05); s.onended = () => { s.disconnect(); g.disconnect(); to !== world && to !== effects && to.disconnect(); };
  };
  const bell = (f, at, length, peak) => {
    for (const [ratio, level, life] of [[1, 1, 1], [2.01, 0.42, 0.6], [3.9, 0.16, 0.28]]) {
      const o = ctx.createOscillator(), g = gain(0, effects); o.frequency.value = f * ratio; o.connect(g);
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak * level, at + 0.006); g.gain.exponentialRampToValueAtTime(0.0004, at + length * life);
      o.start(at); o.stop(at + length * life + 0.05); o.onended = () => { o.disconnect(); g.disconnect(); };
    }
  };

  let gust = Math.random() * 50;
  /** A low heartbeat, outside the muffled world. */
  const thump = (later, level) => { const t = ctx.currentTime + later, o = ctx.createOscillator(), g = gain(0, effects); o.frequency.setValueAtTime(92, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12); o.connect(g); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.20); o.start(t); o.stop(t + 0.24); o.onended = () => { o.disconnect(); g.disconnect(); }; };
  const sweep = (from, to, length, level, type = 'sine') => { const t = ctx.currentTime, o = ctx.createOscillator(), g = gain(0, effects); o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + length); o.connect(g); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0005, t + length); o.start(t); o.stop(t + length + 0.05); o.onended = () => { o.disconnect(); g.disconnect(); }; };
  const api = {
    master, world,
    /** Suspension bottoming or landing. force 0..1 */
    thud(force) {
      const t = ctx.currentTime, o = ctx.createOscillator(), g = gain(0, world);
      o.frequency.setValueAtTime(mix(120, 165, force), t); o.frequency.exponentialRampToValueAtTime(44, t + 0.13); o.connect(g);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.25 + force * 0.65, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.24);
      o.start(t); o.stop(t + 0.28); o.onended = () => { o.disconnect(); g.disconnect(); };
      burst(buffers.pink, filter('lowpass', 420 + force * 700, 0.7, world), t, 0.16, 0.25 + force * 0.5);
    },
    /** Bodywork against timber, rock or steel. */
    hit(force) {
      const t = ctx.currentTime; api.thud(force);
      burst(buffers.white, filter('bandpass', 1100 + Math.random() * 700, 2.2, world), t, 0.12 + force * 0.16, 0.15 + force * 0.4);
    },
    /** Time bends down; time snaps back. */
    slow() { sweep(620, 70, 0.50, 0.26); burst(buffers.pink, filter('bandpass', 520, 0.9, effects), ctx.currentTime, 0.5, 0.5, 0.03); },
    saved() { sweep(140, 900, 0.30, 0.16); burst(buffers.pink, filter('highpass', 900, 0.7, effects), ctx.currentTime, 0.30, 0.45, 0.08); [[659.3, 0.04], [987.8, 0.12], [1318.5, 0.20]].forEach(([f, d]) => bell(f, ctx.currentTime + d, 1.1, 0.16)); },
    /** The world drops out for a moment, leaving only the blow. */
    wreck(hard) {
      const t = ctx.currentTime; duck.gain.cancelScheduledValues(t); duck.gain.setValueAtTime(0.10, t); duck.gain.setTargetAtTime(1, t + 0.28, 0.28);
      sweep(112, 30, 0.55, 0.62 + hard * 0.25); burst(buffers.white, filter('lowpass', 1700 + hard * 1500, 0.7, effects), t, 0.16, 0.65 + hard * 0.3, 0.002); burst(buffers.crunch, filter('lowpass', 4200, 0.6, effects), t + 0.05, 0.60, 0.9, 0.02);
      for (let i = 0; i < 4; i++) burst(buffers.white, filter('bandpass', 1400 + Math.random() * 2600, 9, effects), t + 0.10 + i * 0.11 + Math.random() * 0.05, 0.10, 0.42 * (1 - i * 0.18), 0.002);
    },
    /** The breath knocked out: a short voice, shaped by two throat resonances, falling as the air goes. */
    ouch(hard) {
      const t = ctx.currentTime + 0.06, long = 0.24 + hard * 0.16, o = ctx.createOscillator(), out = gain(0, effects), base = 172 + Math.random() * 26; o.type = 'sawtooth'; o.frequency.setValueAtTime(base * 1.25, t); o.frequency.exponentialRampToValueAtTime(base * 0.52, t + long);
      const parts = [[620, 340, 7, 1], [1180, 760, 9, 0.55], [2500, 2300, 9, 0.16]].map(([a, b, q, level]) => { const f = filter('bandpass', a, q, gain(level, out)); f.frequency.setValueAtTime(a, t); f.frequency.exponentialRampToValueAtTime(b, t + long); o.connect(f); return f; });
      out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(0.85 + hard * 0.5, t + 0.018); out.gain.exponentialRampToValueAtTime(0.0005, t + long); o.start(t); o.stop(t + long + 0.05); o.onended = () => { o.disconnect(); out.disconnect(); parts.forEach((f) => f.disconnect()); }; burst(buffers.pink, filter('bandpass', 900, 0.8, effects), t, long * 0.9, 0.35, 0.02);
    },
    /** Gear wheel: time sinks, each slot clicks, the choice snaps in. */
    wheel(open) { if (open) sweep(340, 48, 0.42, 0.30); else sweep(70, 420, 0.16, 0.14); burst(buffers.pink, filter('bandpass', open ? 380 : 1500, 0.8, effects), ctx.currentTime, 0.34, 0.42, 0.02); },
    notch() { const t = ctx.currentTime; burst(buffers.white, filter('bandpass', 2600, 7, effects), t, 0.035, 0.5, 0.001); bell(980, t, 0.06, 0.05); },
    surge() { sweep(90, 240, 0.35, 0.30, 'triangle'); burst(buffers.white, filter('bandpass', 1300, 0.8, effects), ctx.currentTime, 0.45, 0.50, 0.02); },
    chime(final = false) {
      const t = ctx.currentTime + 0.01;
      (final ? [[523.3, 0], [659.3, 0.13], [784, 0.26], [1046.5, 0.42], [1318.5, 0.42]] : [[784, 0], [1174.7, 0.11]]).forEach(([f, d]) => bell(f, t + d, final ? 1.9 : 1.1, 0.20));
    },
    tick() { bell(1568, ctx.currentTime + 0.002, 0.12, 0.07); },
    fadeWorld(level, time = 0.12) { ramp(world.gain, level, time); },
    /** A rush of air: jumps, the wing opening, ride changes. */
    whoosh(force, low = false) {
      const t = ctx.currentTime, f = filter('bandpass', low ? 260 : 700, 0.9, world); f.frequency.setValueAtTime(low ? 220 : 500, t); f.frequency.exponentialRampToValueAtTime(low ? 900 : 2400, t + 0.22); burst(buffers.pink, f, t, low ? 0.6 : 0.34, 0.5 + force * 0.7, low ? 0.05 : 0.03);
      if (low) burst(buffers.flutter, filter('lowpass', 900, 0.7, world), t + 0.05, 0.7, 0.9, 0.02);
    },
    shift() { const t = ctx.currentTime; burst(buffers.white, filter('bandpass', 3200, 5, effects), t, 0.06, 0.5); burst(buffers.white, filter('bandpass', 1900, 6, effects), t + 0.07, 0.08, 0.5); api.whoosh(0.2); },
    /** Two or three rising notes; the pitch climbs with the multiplier. */
    trick(multiplier, big) { const t = ctx.currentTime + 0.01, base = 440 * 2 ** (Math.min(multiplier, 10) / 12); bell(base, t, 0.7, 0.15); bell(base * 1.335, t + 0.08, 0.8, 0.15); if (big) bell(base * 2, t + 0.16, 1.3, 0.16); },
    /** s: ride, rpm, drive, speed, snow, ice, dirt, rock, wood, slip, carve, braking, ground, air, glide, flare, boosting */
    update(dt, s) {
      const pace = clamp(s.speed / 26), touch = s.ground, moto = s.engine ? 1 : 0, rev = clamp((s.rpm - 1400) / 7000), load = s.drive, f0 = s.rpm / 120;
      pitch += (s.pitch - pitch) * (1 - Math.exp(-dt * 16)); for (const l of loops) ramp(l.node.playbackRate, l.rate * pitch, 0.03); ramp(hush.frequency, (1 - 0.62 * (s.wheel || 0)) * 20000 * (0.05 + 0.95 * clamp((pitch - 0.45) / 0.55) ** 2), 0.05);
      if (s.saving > 0.5) { pulse -= dt; if (pulse <= 0) { pulse = 0.52; thump(0, 0.55); thump(0.15, 0.36); } } else pulse = 0;
      voices.forEach((o) => ramp(o.frequency, f0 * pitch, 0.02)); ramp(engineOut.gain, moto * (0.17 + rev * 0.13 + load * 0.12), 0.05);
      ramp(soft.gain, mix(0.55, 0.30, load)); ramp(hard.gain, 0.10 + load * 0.24 + rev * 0.14); ramp(muffler.frequency, 620 + rev * 2400 + load * 1900, 0.05); ramp(rasp.frequency, 560 + rev * 900); ramp(breath.gain, load * (0.15 + rev * 0.4)); ramp(breathBand.frequency, 500 + rev * 1600);

      const coast = s.freehub ? (1 - load) * smooth(1.5, 5, s.speed) : 0; ramp(hubGain.gain, coast * (0.055 + pace * 0.05) * (s.air ? 0.8 : 1), 0.04); spin(hub, clamp(s.speed / 2.32 * 48 / 48, 0.3, 9), 0.06);
      const small = s.small ? 1 : 0; ramp(humGain.gain, small * smooth(2, 9, s.speed) * (0.10 + touch * 0.16) * (1 - s.snow * 0.5)); ramp(hum.frequency, (120 + s.speed * 17) * pitch); ramp(humTone.frequency, 240 + s.speed * 22); ramp(humAir.frequency, 1100 + s.speed * 70);

      const press = clamp(s.carve), slide = clamp(s.slip / 7), stop = s.braking ? 0.5 : 0, loose = s.snow + s.dirt * 0.8;
      ramp(crunchGain.gain, touch * loose * smooth(0.5, 5, s.speed) * (0.30 + pace * 0.35 + press * 0.55 + stop * 0.5)); spin(crunchSource, 0.55 + pace * 0.9 + press * 0.35, 0.08); ramp(crunchTone.frequency, (1500 + pace * 3000 + press * 1800) * (1 - s.dirt * 0.45));
      ramp(rollGain.gain, touch * smooth(1, 20, s.speed) * (0.45 + s.rock * 0.6 + s.wood * 0.9)); ramp(rollTone.frequency, 130 + pace * 260 + (s.rock + s.wood) * 260);
      ramp(slipGain.gain, touch * clamp(slide + press * 0.55 + stop) * (s.snow * 0.17 + s.dirt * 0.17 + s.rock * 0.22), 0.04); ramp(slipTone.frequency, 900 * s.snow + 620 * (s.dirt + s.rock) + 500 + s.slip * 70);
      ramp(scrapeGain.gain, touch * s.ice * smooth(1, 6, s.speed) * (0.05 + slide * 0.20 + press * 0.16 + stop * 0.2), 0.04); ramp(scrapeTone.frequency, 2600 + pace * 1900 + press * 900);
      ramp(canopyGain.gain, s.glide * (0.16 + pace * 0.34 + s.flare * 0.25 + press * 0.1), 0.1); spin(canopy, 0.7 + pace * 0.9 + s.flare * 0.2, 0.15);
      ramp(boostGain.gain, s.boosting ? 0.22 : 0, 0.06); ramp(boostTone.frequency, 700 + pace * 1700, 0.1);

      gust += dt; const g = 0.5 + 0.28 * Math.sin(gust * 0.37) + 0.22 * Math.sin(gust * 0.93 + 1.7), rush = pace ** 1.5 * (0.50 + s.air * 0.28);
      ramp(windGain.gain, 0.08 + g * 0.11 + rush, 0.2); ramp(windLow.frequency, 240 + g * 150 + pace * 620 + s.air * 120, 0.25); ramp(howlGain.gain, 0.04 + g * g * 0.12 + s.air * pace * 0.10, 0.4); ramp(howl.frequency, 520 + g * 420 + pace * 260, 0.5);
    },
    dispose() { sources.forEach((n) => { try { n.stop(); } catch { /* already ended */ } n.disconnect(); }); master.disconnect(); },
  };
  return api;
}

/** Live audio. The context starts on the first touch or key, as browsers require. */
export function createAudio({ ride, muted, signal }) {
  const Context = window.AudioContext || window.webkitAudioContext;
  let ctx = null, sound = null, quiet = muted, level = 1, active = true, calm = 0, lastNormal = 0;
  const wake = () => {
    if (!Context || document.hidden || !active) return;
    if (!ctx) {
      try { ctx = new Context({ latencyHint: 'interactive' }); } catch { return; }
      sound = createSoundscape(ctx); sound.master.gain.value = quiet ? 0 : 0.85; sound.fadeWorld(level, 0.4);
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  };
  // iOS counts the end of a touch as the gesture, other browsers the start
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click']) document.addEventListener(type, wake, { signal, capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend().catch(() => {}); else wake(); }, { signal });
  const live = () => sound && ctx.state === 'running';
  ride.on((type, d) => {
    if (!live()) return;
    if (type === 'land') { if (d.impact > 1.2) sound.thud(clamp(d.impact / 13)); } else if (type === 'crash') { sound.wreck(d.hard); sound.ouch(d.hard); } else if (type === 'tumble') sound.thud(clamp(d.force / 9)); else if (type === 'danger') sound.slow(); else if (type === 'save') sound.saved(); else if (type === 'boost') sound.surge();
    else if (type === 'jump') sound.whoosh(d.power * 0.35); else if (type === 'deploy') sound.whoosh(1, true); else if (type === 'switch') sound.shift(); else if (type === 'bump') sound.hit(clamp(d.force / 14)); else if (type === 'brush') sound.whoosh(0.5);
  });
  return {
    get muted() { return quiet; }, get state() { return ctx ? ctx.state : 'waiting'; },
    setMuted(on) { quiet = on; if (sound) sound.master.gain.setTargetAtTime(on ? 0 : 0.85, ctx.currentTime, 0.03); },
    /** 1 while riding, lower behind a menu. */
    setLevel(v) { level = v; if (sound) sound.fadeWorld(v); },
    chime(final) { if (live()) sound.chime(final); }, wheel(open) { if (live()) sound.wheel(open); }, notch() { if (live()) sound.notch(); },
    /** The blow once more, for the replay. */
    again(hard) { if (live()) { sound.wreck(hard); sound.ouch(hard * 0.7); } }, trick(multiplier, big) { if (live()) sound.trick(multiplier, big); }, tick() { if (live()) sound.tick(); },
    update(dt) {
      if (!live() || dt <= 0) return;
      const { state } = ride, s = state.surface; calm -= dt;
      const jolt = (state.squash - lastNormal) / dt; lastNormal = state.squash; if (calm <= 0 && state.mode === 'ground' && jolt > 1.0 && state.speed > 4) { calm = 0.16; sound.thud(clamp((jolt - 0.8) / 4)); }
      sound.update(dt, {
        engine: !!SPECS[state.id].engine, freehub: !!SPECS[state.id].freehub, small: !!SPECS[state.id].small, rpm: state.rpm, drive: state.mode === 'ground' ? Math.max(state.drive, state.boosting ? 1 : 0) : 0, speed: state.speed, snow: s.powder + s.packed, ice: s.ice, dirt: s.dirt + s.moss, rock: s.slate, wood: s.wood || 0, slip: state.slip, carve: state.mode === 'glide' ? Math.abs(state.sway) : state.carve,
        braking: state.braking, ground: state.mode === 'ground' ? 1 : 0, air: state.mode === 'air' || state.mode === 'glide' ? 1 : 0, glide: state.mode === 'glide' ? state.open : 0, flare: state.flare, boosting: state.boosting, saving: state.saving, wheel: state.wheel, pitch: 0.48 + 0.52 * clamp((state.time - 0.25) / 0.75) - state.wheel * 0.20,
      });
    },
    dispose() { active = false; if (sound) sound.dispose(); if (ctx) ctx.close().catch(() => {}); ctx = sound = null; },
  };
}
