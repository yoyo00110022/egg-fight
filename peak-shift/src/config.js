import { Vector3 } from 'three';

const SUN_ELEVATION = 27 * Math.PI / 180;
const SUN_AZIMUTH = 38 * Math.PI / 180;

/** Unit vector pointing from the world towards the sun. */
export const SUN_DIR = new Vector3(
  Math.cos(SUN_ELEVATION) * Math.cos(SUN_AZIMUTH),
  Math.sin(SUN_ELEVATION),
  Math.cos(SUN_ELEVATION) * Math.sin(SUN_AZIMUTH),
).normalize();

export const WORLD = {
  size: 1440,        // playable square in metres, centred on the origin
  cells: 720,        // height samples per side (2 m apart)
  chunkCells: 40,    // cells per chunk side (80 m)
  outerSize: 3840,   // surrounding peaks
  outerCell: 20,
  seed: 9127,
};

export const FOG = {
  density: 0.00062,  // extinction per metre at baseHeight
  falloff: 0.0062,   // how fast the air clears with altitude
  baseHeight: 20,
};

const coarse = matchMedia('(pointer: coarse)').matches;
const lowEnd = (navigator.deviceMemory || 8) <= 3 || (navigator.hardwareConcurrency || 8) <= 4;

/** Fixed when the world is built, from what the device can hold. */
export const QUALITY = {
  terrainTexture: lowEnd ? 256 : 512,
  anisotropy: lowEnd ? 2 : 8,
};

/** Switchable at any time from the pause menu. */
export const PRESETS = {
  ultra: { maxPixelRatio: 2, minPixelRatio: 1, msaa: 4, shadowMap: 2048, bloomScale: 1, treeRange: 78, midRange: 230, farRange: 520, endRange: 1400, rockRange: 64, particles: 1, shaftSteps: 28, lens: 1 },
  balanced: { maxPixelRatio: 1.5, minPixelRatio: 0.75, msaa: 2, shadowMap: 1024, bloomScale: 0.5, treeRange: 42, midRange: 135, farRange: 330, endRange: 1100, rockRange: 36, particles: 0.6, shaftSteps: 14, lens: 0.5 },
};
/** Finishing looks, laid over the finished picture. x: colour strength, y: warm (+) or cold (-), z: contrast, w: lifted shadows. */
export const LOOKS = {
  alpine: { label: 'Alpine', grade: [0, 0, 0, 0] },
  golden: { label: 'Golden hour', grade: [0.10, 0.85, 0.15, 0.30] },
  arctic: { label: 'Blue hour', grade: [-0.06, -0.85, 0.20, 0.35] },
  comic: { label: 'Comic pop', grade: [0.42, 0.08, 0.55, 0] },
};
export const DEFAULT_PRESET = coarse || lowEnd ? 'balanced' : 'ultra';
