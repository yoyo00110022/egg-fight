/* How each ride behaves. Units are metres, seconds and radians. ORDER is the order round the gear wheel, clockwise from the top. */
export const ORDER = ['ski', 'snowboard', 'sled', 'snowbike', 'moto', 'bike', 'scooter', 'board', 'speed', 'chute'];

export const SPECS = {
  ski: {
    label: 'Skis', title: 'Twin-tip skis', note: 'Fast and loose, loves powder', wheelbase: 1.1, radius: 0.1, tracks: 'edge', width: 0.30, snow: true, dry: 0.75, spray: 1.3,
    travel: 0.09, spring: 200, damp: 20, power: 1.9, top: 8, roll: 0.05, drag: 0.0031, brake: 8,
    grip: 1.0, ice: 1.35, soft: 1.5, turn: 2.35, bite: 6, lean: 0.95, jump: 4.5, pump: 1.3,
    flip: 7.4, spin: 7.8, style: { kind: 'spread', name: 'Spread eagle', rate: 290 }, boost: 8,
    limit: { tilt: 1.12, impact: 20, yaw: 0.9 }, camera: { far: 4.5, high: 1.6, look: 1.0, pov: [0, 1.56, 0.10], deck: [0.52, 0.42, -0.95] },
  },
  snowboard: {
    label: 'Snowboard', title: 'Freestyle snowboard', note: 'Deep carves, easy spins', wheelbase: 0.9, radius: 0.1, tracks: 'edge', width: 0.24, snow: true, dry: 0.85, spray: 1.5,
    travel: 0.07, spring: 220, damp: 21, power: 1.5, top: 7, roll: 0.06, drag: 0.0034, brake: 7.5,
    grip: 1.05, ice: 1.4, soft: 1.55, turn: 2.35, bite: 5, lean: 1.10, jump: 4.6, pump: 1.3,
    flip: 7.6, spin: 8.0, style: { kind: 'grab', name: 'Method grab', rate: 310 }, boost: 7.8,
    limit: { tilt: 1.12, impact: 19, yaw: 0.9 }, camera: { far: 4.3, high: 1.5, look: 0.9, pov: [0, 1.38, 0.05], deck: [0.50, 0.34, -0.85] },
  },
  sled: {
    label: 'Snow tube', title: 'Snow tube', note: 'Slides, spins and bounces', wheelbase: 0.8, radius: 0.1, tracks: 'edge', width: 0.56, snow: true, dry: 0.95, spray: 1.7, bounce: 0.34,
    travel: 0.12, spring: 120, damp: 9, power: 1.4, top: 6, roll: 0.05, drag: 0.0036, brake: 4.5,
    grip: 0.74, ice: 0.8, soft: 1.45, turn: 2.2, bite: 3.4, lean: 0.42, jump: 4.0, pump: 1.2,
    flip: 6.6, spin: 9.0, style: { kind: 'super', name: 'Superman', rate: 340 }, boost: 8.5,
    limit: { tilt: 1.25, impact: 27, yaw: 1.05 }, camera: { far: 4.2, high: 1.5, look: 0.7, pov: [0, 1.02, -0.05], deck: [0.78, 0.55, -0.90] },
  },
  snowbike: {
    label: 'Snowbike', title: 'Tracked snowbike', note: 'Engine and track, climbs anything', wheelbase: 1.5, radius: 0.12, tracks: 'edge', width: 0.34, engine: true, snow: true, dry: 0.25, spray: 1.5,
    travel: 0.24, spring: 92, damp: 11.5, power: 9, top: 19, roll: 0.42, drag: 0.0042, brake: 9,
    grip: 1.12, ice: 1.25, soft: 1.65, turn: 1.95, bite: 6, lean: 0.78, jump: 2.8, pump: 1.1,
    flip: 5.6, spin: 3.7, style: { kind: 'whip', name: 'Whip', rate: 250 }, boost: 10,
    limit: { tilt: 1.10, impact: 25, yaw: 0.85 }, camera: { far: 5.6, high: 1.8, look: 1.15, pov: [0, 1.72, 0.06], deck: [0.52, 0.72, -0.92] },
  },
  moto: {
    label: 'Motocross', title: 'Motocross bike', note: 'Big power, big whips', wheelbase: 1.48, radius: 0.345, tracks: 'tyre', width: 0.085, engine: true, spray: 1,
    travel: 0.28, spring: 88, damp: 10.5, power: 9.5, top: 21, roll: 0.34, drag: 0.0040, brake: 9,
    grip: 1.12, ice: 0.9, soft: 1.25, turn: 2.1, bite: 7, lean: 0.80, jump: 2.9, pump: 1.1,
    flip: 5.8, spin: 3.9, style: { kind: 'whip', name: 'Whip', rate: 240 }, boost: 10,
    limit: { tilt: 1.08, impact: 24, yaw: 0.85 }, camera: { far: 5.4, high: 1.8, look: 1.15, pov: [0, 1.72, 0.06], deck: [0.50, 0.72, -0.85] },
  },
  bike: {
    label: 'MTB', title: 'Mountain bike', note: 'Grippy and balanced', wheelbase: 1.2, radius: 0.37, tracks: 'tyre', width: 0.055, freehub: true, spray: 1,
    travel: 0.17, spring: 130, damp: 13, power: 2.8, top: 10, roll: 0.20, drag: 0.0046, brake: 7.5,
    grip: 1.0, ice: 1.0, soft: 1.0, turn: 2.9, bite: 9, lean: 0.95, jump: 4.5, pump: 1.35,
    flip: 7.2, spin: 5.4, style: { kind: 'table', name: 'Tabletop', rate: 260 }, boost: 7.5,
    limit: { tilt: 1.12, impact: 19, yaw: 0.95 }, camera: { far: 4.5, high: 1.55, look: 1.05, pov: [0, 1.66, 0.10], deck: [0.45, 0.66, -0.72] },
  },
  scooter: {
    label: 'Scooter', title: 'Dirt scooter', note: 'Quickest spins and tailwhips', wheelbase: 0.80, radius: 0.112, tracks: 'tyre', width: 0.05, small: true, spray: 1,
    travel: 0.05, spring: 260, damp: 22, power: 2.2, top: 8, roll: 0.30, drag: 0.0052, brake: 6.5,
    grip: 0.95, ice: 0.9, soft: 0.75, turn: 3.5, bite: 11, lean: 0.75, jump: 4.9, pump: 1.15,
    flip: 8.6, spin: 8.2, style: { kind: 'tailwhip', name: 'Tailwhip', rate: 430 }, boost: 7,
    limit: { tilt: 1.05, impact: 16, yaw: 0.8 }, camera: { far: 3.9, high: 1.5, look: 1.05, pov: [0, 1.70, 0.04], deck: [0.38, 0.42, -0.62] },
  },
  board: {
    label: 'Skateboard', title: 'Off-road skateboard', note: 'Four fat wheels, holds on ice', wheelbase: 0.80, radius: 0.10, tracks: 'edge', width: 0.16, small: true, spray: 1.35,
    travel: 0.06, spring: 240, damp: 21, power: 1.2, top: 6, roll: 0.10, drag: 0.0040, brake: 6,
    grip: 1.05, ice: 1.5, soft: 1.15, turn: 2.5, bite: 5, lean: 1.05, jump: 4.6, pump: 1.3,
    flip: 7.6, spin: 7.6, style: { kind: 'grab', name: 'Indy grab', rate: 300 }, boost: 7.5,
    limit: { tilt: 1.12, impact: 18, yaw: 0.9 }, camera: { far: 4.3, high: 1.5, look: 0.95, pov: [0, 1.50, 0.05], deck: [0.48, 0.42, -0.70] },
  },
  speed: {
    label: 'Speed glider', title: 'Speed glider', note: 'Small wing, dives hard', wing: true, wheelbase: 0.5, radius: 0.1, tracks: null, width: 0, snow: true,
    trim: 19, glide: 4.9, dive: 13, slow: 8, stall: 9, bank: 1.08, settle: 3.6, boost: 0, spray: 1,
    camera: { far: 8.6, high: 2.7, look: 1.9, pov: [0, 1.66, 0.12], deck: [0.62, 0.72, -0.80] },
  },
  chute: {
    label: 'Paraglider', title: 'Paraglider', note: 'Floats, rides ridge lift', wing: true, wheelbase: 0.5, radius: 0.1, tracks: null, width: 0,
    trim: 12, glide: 7.2, dive: 9, slow: 6, stall: 7, bank: 0.80, settle: 2.6, boost: 0, spray: 1,
    camera: { far: 11.5, high: 3.4, look: 2.7, pov: [0, 1.62, 0.12], deck: [0.75, 1.0, -0.75] },
  },
};
export const isWing = (id) => !!SPECS[id].wing;

/** grip: friction. drag: extra rolling drag. name: shown nowhere, kept for sound and spray. */
export const GROUND = {
  powder: { grip: 0.66, drag: 0.55 }, packed: { grip: 0.78, drag: 0.06 }, ice: { grip: 0.17, drag: 0.0 },
  slate: { grip: 0.95, drag: 0.10 }, dirt: { grip: 0.94, drag: 0.10 }, moss: { grip: 0.76, drag: 0.38 }, wood: { grip: 0.9, drag: 0.0 },
};
