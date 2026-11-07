import { RELIEF_CHUNK_TEXELS } from '@shared/domain/reliefMetrics'

/**
 * Landscape components: a terrain cut into equal square pieces, each `grain` quads a side — the
 * chunk the runtime builds one mesh for and the sculpt edits are stored by. The count per side
 * and the metres per quad give the rest: New landscape derives its overall resolution instead of
 * asking for it.
 */

/** Quads per component side: powers of two, where the usual 63, 127… leave out the seam. */
export const COMPONENT_SIZES: readonly number[] = [16, 32, 64, 128, 256]

/** The heightmap's own limit, samples per side (`terrain.create`). */
export const MOST_SAMPLES = 2049

export type ComponentGrid = {
  /** Quads per component side. */
  grain: number
  /** Components along X and along Z. */
  components: { x: number; z: number }
  /** Metres between two samples. */
  quad: number
}

type ComponentLayout = {
  samples: { x: number; z: number }
  size: { x: number; z: number }
  count: number
}

/** What `terrain.create` makes of `DEFAULT_COMPONENTS`: 64 × 64 m, 129 samples a side. */
export const DEFAULT_COMPONENTS: ComponentGrid = {
  grain: RELIEF_CHUNK_TEXELS,
  components: { x: 2, z: 2 },
  quad: 0.5,
}

/** The heights, metres, a flat terrain `terrain.create` makes is laid between when told none. */
export const FLAT_ELEVATION = { min: 0, max: 10 }

export function componentLayout({ grain, components, quad }: ComponentGrid): ComponentLayout {
  return {
    samples: { x: components.x * grain + 1, z: components.z * grain + 1 },
    size: { x: components.x * grain * quad, z: components.z * grain * quad },
    count: components.x * components.z,
  }
}

/** How many components a side holds before the heightmap passes its 2049 samples. */
export const mostComponents = (grain: number): number => Math.floor((MOST_SAMPLES - 1) / grain)

/**
 * Why `samples` a side are no whole number of `grain`-quad components, as `componentLayout`
 * always gives (k × grain + 1); null when they are. The nearest that are is offered.
 */
export function componentRefusal(samples: number, grain: number): string | null {
  const quads = samples - 1
  if (quads % grain === 0) return null
  const near = Math.min(Math.max(Math.round(quads / grain), 1), mostComponents(grain)) * grain + 1
  return `At ${grain} quads a component, ${samples} samples a side are no whole number of components (k × ${grain} + 1 samples): give ${near}, or components`
}
