import {
  ScatterFollowRelief,
  type ScatterAsset,
  type ScatterCategory,
  type ScatterLayer,
  type ScatterRules,
} from '@/model/world'
import { RELIEF_CHUNK_TEXELS } from './reliefMetrics'

export type { ScatterAsset, ScatterCategory, ScatterFollowRelief, ScatterLayer, ScatterRules }

export const SCATTER_FOLLOW_RELIEF: readonly ScatterFollowRelief[] = ScatterFollowRelief.options

/** Every field of a scatter layer but its category pair, as the factory below takes it. */
type ScatterLayerBase = Omit<ScatterLayer, 'category' | 'collision'>

export const DEFAULT_SCATTER_NAME = 'Scatter'

/** Square painted-mask grid, independent of the heightmap. 256² is 4×4 chunks at grain 64. */
export const SCATTER_MASK_TEXELS = 256

export const DEFAULT_SCATTER_SEED = 1

export const DEFAULT_SCATTER_RULES: ScatterRules = Object.freeze({
  density: 0.1,
  spacing: 2,
  minScale: 0.8,
  maxScale: 1.2,
  randomRotation: true,
  randomTilt: 0,
  slopeAlign: 0,
  altitudeMin: -1000,
  altitudeMax: 1000,
  slopeMin: 0,
  slopeMax: 90,
})

export const SCATTER_DENSITY = Object.freeze({ min: 0, max: 2, step: 0.01 })
/** `min` is the generator's own floor: below it a 256 m cell walks billions of cells. */
export const SCATTER_SPACING = Object.freeze({ min: 0.1, max: 50, step: 0.1 })
export const SCATTER_SCALE = Object.freeze({ min: 0.01, max: 20, step: 0.01 })
export const SCATTER_TILT = Object.freeze({ min: 0, max: 45, step: 1 })
export const SCATTER_SLOPE_ALIGN = Object.freeze({ min: 0, max: 100, step: 1 })
export const SCATTER_ALTITUDE = Object.freeze({ min: -10_000, max: 10_000, step: 0.1 })
export const SCATTER_SLOPE = Object.freeze({ min: 0, max: 90, step: 1 })

/** Matches `DEFAULT_RELIEF_ORIGIN` / `DEFAULT_RELIEF_SIZE` without importing `scene`. */
const DEFAULT_ORIGIN = Object.freeze({ x: 0, z: 0 })
const DEFAULT_SIZE = Object.freeze({ x: 20, z: 20 })

export function scatterLayer(
  patch: Partial<Omit<ScatterLayerBase, 'kind' | 'id'>> & {
    id: string
    category?: ScatterCategory
    collision?: boolean
  },
): ScatterLayer {
  const shared: ScatterLayerBase = {
    kind: 'scatter',
    id: patch.id,
    name: patch.name ?? DEFAULT_SCATTER_NAME,
    enabled: patch.enabled ?? true,
    locked: patch.locked ?? false,
    assets: patch.assets ?? [],
    seed: patch.seed ?? DEFAULT_SCATTER_SEED,
    rules: scatterRules(patch.rules),
    followRelief: patch.followRelief ?? 'brush',
    origin: patch.origin ?? DEFAULT_ORIGIN,
    size: patch.size ?? DEFAULT_SIZE,
    grain: patch.grain ?? RELIEF_CHUNK_TEXELS,
    ...(patch.mask ? { mask: patch.mask } : {}),
  }
  return patch.category === 'grass'
    ? { ...shared, category: 'grass', collision: false }
    : { ...shared, category: 'props', collision: patch.collision ?? false }
}

function scatterRules(patch: Partial<ScatterRules> | undefined): ScatterRules {
  const rules: ScatterRules = {
    density: patch?.density ?? DEFAULT_SCATTER_RULES.density,
    spacing: patch?.spacing ?? DEFAULT_SCATTER_RULES.spacing,
    minScale: patch?.minScale ?? DEFAULT_SCATTER_RULES.minScale,
    maxScale: patch?.maxScale ?? DEFAULT_SCATTER_RULES.maxScale,
    randomRotation: patch?.randomRotation ?? DEFAULT_SCATTER_RULES.randomRotation,
    randomTilt: patch?.randomTilt ?? DEFAULT_SCATTER_RULES.randomTilt,
    slopeAlign: patch?.slopeAlign ?? DEFAULT_SCATTER_RULES.slopeAlign,
    altitudeMin: patch?.altitudeMin ?? DEFAULT_SCATTER_RULES.altitudeMin,
    altitudeMax: patch?.altitudeMax ?? DEFAULT_SCATTER_RULES.altitudeMax,
    slopeMin: patch?.slopeMin ?? DEFAULT_SCATTER_RULES.slopeMin,
    slopeMax: patch?.slopeMax ?? DEFAULT_SCATTER_RULES.slopeMax,
  }
  if (patch?.waterDistance !== undefined) rules.waterDistance = patch.waterDistance
  if (patch?.roadDistance !== undefined) rules.roadDistance = patch.roadDistance
  return rules
}
