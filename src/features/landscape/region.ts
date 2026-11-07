import { create } from 'zustand'

/**
 * The region selection: a weight per sample of one terrain, painted with the Région tool, that
 * every other brush is multiplied by (inverted with « Masque négatif », on by default) — and the
 * patch of relief Copier takes from it, with the gizmo it is pasted by. They belong to the editing
 * session, not to the level.
 */

export type Region = { terrainId: string; width: number; height: number; weights: Float32Array }

/** A copied patch of relief: world heights and how much of each the region held. */
export type Clip = {
  width: number
  height: number
  /** Metres between two samples where it was taken. */
  step: { x: number; z: number }
  heights: Float32Array
  weights: Float32Array
  /** World x and z of its middle where it was taken. */
  centre: { x: number; z: number }
  /** Its lowest world height among the samples the region held. */
  low: number
}

/**
 * The copy / paste gizmo: where the copied relief lands, turned about the vertical and stretched,
 * its lowest point at `y`. The editor's handles move, turn and
 * scale it in the viewport; Paste lays it there.
 */
export type PasteGizmo = {
  x: number
  z: number
  /** The world height the copy's lowest point lands at: moved up, the paste comes out higher. */
  y: number
  /** Degrees about the vertical, the editor's rotation Y. */
  yaw: number
  /** The copy's footprint stretched along its own X and Z; a negative one mirrors it. */
  scale: { x: number; z: number }
  /** Its heights stretched above its lowest point, the gizmo's Height scale. */
  heightScale: number
}

type RegionState = {
  region: Region | null
  clip: Clip | null
  /** Where the clip will be pasted; set where it was taken, at its copy. */
  gizmo: PasteGizmo | null
  /** Bumped whenever the region's weights change in place, so the panel and the tint follow. */
  version: number
}

export const useRegionStore = create<RegionState>(() => ({
  region: null,
  clip: null,
  gizmo: null,
  version: 0,
}))

/** The gizmo a fresh copy starts with: on the region it was taken from, unturned, unstretched. */
export const gizmoOn = (clip: Clip): PasteGizmo => ({
  x: clip.centre.x,
  z: clip.centre.z,
  y: clip.low,
  yaw: 0,
  scale: { x: 1, z: 1 },
  heightScale: 1,
})

/**
 * The region of `terrainId` painted at this many samples, or null. One left at another size by a
 * resample or an import is dropped: read on the new grid, its weights would land sheared.
 */
export function heldRegion(terrainId: string, width: number, height: number): Region | null {
  const held = useRegionStore.getState().region
  if (held?.terrainId !== terrainId) return null
  if (held.width === width && held.height === height) return held
  clearRegion()
  return null
}

/** The region of `terrainId` at its samples' size, made empty when there was none or another. */
export function regionFor(terrainId: string, width: number, height: number): Region {
  const held = heldRegion(terrainId, width, height)
  if (held) return held
  const made = { terrainId, width, height, weights: new Float32Array(width * height) }
  useRegionStore.setState({ region: made })
  return made
}

/**
 * The region carried by a grow or shrink of whole components: each weight stays on its sample of
 * the world; those cut off go.
 */
export function shiftRegion(
  terrainId: string,
  by: { x: number; z: number },
  from: { width: number; height: number },
  to: { width: number; height: number },
): void {
  const held = heldRegion(terrainId, from.width, from.height)
  if (!held) return
  const weights = new Float32Array(to.width * to.height)
  for (let sz = 0; sz < held.height; sz++) {
    const z = sz + by.z
    if (z < 0 || z >= to.height) continue
    for (let sx = 0; sx < held.width; sx++) {
      const x = sx + by.x
      if (x >= 0 && x < to.width)
        weights[z * to.width + x] = held.weights[sz * held.width + sx] ?? 0
    }
  }
  const region = { terrainId, width: to.width, height: to.height, weights }
  useRegionStore.setState(state => ({ region, version: state.version + 1 }))
}

/** The region's weight at a sample of `terrainId`, inverted for a negative mask; null if none. */
export function regionReader(
  terrainId: string,
  width: number,
  height: number,
  negative = false,
): ((sx: number, sz: number) => number) | null {
  const region = heldRegion(terrainId, width, height)
  if (!region) return null
  const { weights } = region
  return negative
    ? (sx, sz) => 1 - (weights[sz * width + sx] ?? 0)
    : (sx, sz) => weights[sz * width + sx] ?? 0
}

/** Whether any sample of the region is selected. */
export function regionHolds(region: Region | null): boolean {
  return region !== null && region.weights.some(weight => weight > 0)
}

export function clearRegion(): void {
  useRegionStore.setState(state => ({ region: null, version: state.version + 1 }))
}

/** Says the weights changed in place. */
export function touchRegion(): void {
  useRegionStore.setState(state => ({ version: state.version + 1 }))
}
