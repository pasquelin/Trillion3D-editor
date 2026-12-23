import {
  PLANAR_REFLECTION_EXTENT,
  resolvePlanarReflection,
} from '#engine/packages/sdk-core/src/scene/planarReflection/contracts.ts'
import { heldRanges } from './heldRanges'

const {
  id: _id,
  matrix: _matrix,
  hidden: _hidden,
  ...numbers
} = resolvePlanarReflection({ id: 'defaults' })

export type PlanarReflectionField = keyof typeof numbers

/** The engine's own values, as it resolves a reflection that sets nothing. */
export const PLANAR_REFLECTION_DEFAULTS = numbers

/** The ranges the engine holds the fields to. */
export const PLANAR_REFLECTION_RANGES = heldRanges(numbers, given =>
  resolvePlanarReflection({ id: 'ranges', ...given }),
)

/** Metres: how far the mirror reaches from its centre along its X and its Z, at a scale of 1. */
export const PLANAR_REFLECTION_REACH = PLANAR_REFLECTION_EXTENT
