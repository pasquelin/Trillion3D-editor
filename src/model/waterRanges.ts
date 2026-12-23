import type { HeldRange } from './heldRanges'

/** From none to all. */
const SHARE = { min: 0, max: 1 }
/** The size of a side, in metres. */
const SIDE = { min: 0.01, max: 100_000 }

/**
 * The range of each number of a Water, by its field: what the scene's schema refuses past, and where
 * the row of the Details panel stops. A new number is held by a line here.
 */
export const WATER_RANGES = {
  width: SIDE,
  length: SIDE,
  depth: SIDE,
  visibility: { min: 0.05, max: 1000 },
  cloudiness: SHARE,
  roughness: SHARE,
  waveHeight: { min: 0, max: 50 },
  waveLength: { min: 0.2, max: 1000 },
  waveSteepness: SHARE,
  waveSpread: SHARE,
  reflectivity: SHARE,
  refractionIndex: { min: 1, max: 3 },
  forwardScattering: { min: -0.95, max: 0.95 },
  cover: SHARE,
  density: { min: 1, max: 100_000 },
  linearDrag: { min: 0, max: 1000 },
  angularDrag: { min: 0, max: 1000 },
  yield: { min: 0, max: 1_000_000 },
  suction: { min: 0, max: 1_000_000 },
  overlapPriority: { min: -1000, max: 1000 },
} satisfies Record<string, Required<HeldRange>>
