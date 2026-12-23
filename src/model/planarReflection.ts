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

/** What a Planar Reflection of the scene may set: every field absent keeps the engine's own value. */
export type PlanarReflectionNumbers = typeof numbers
export type PlanarReflectionField = keyof PlanarReflectionNumbers

/** The engine's own values, as it resolves a reflection that sets nothing. */
export const PLANAR_REFLECTION_DEFAULTS: PlanarReflectionNumbers = numbers

/** The ranges the engine holds the fields to. */
export const PLANAR_REFLECTION_RANGES = heldRanges(numbers, given =>
  resolvePlanarReflection({ id: 'ranges', ...given }),
)

/** Metres: how far the mirror reaches from its centre along its X and its Z, at a scale of 1. */
export const PLANAR_REFLECTION_REACH = PLANAR_REFLECTION_EXTENT
