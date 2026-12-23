import { resolveCubeCapture } from '#engine/packages/sdk-core/src/scene/cubeCapture/contracts.ts'
import { heldRanges } from './heldRanges'

const { id: _id, matrix: _matrix, ...fields } = resolveCubeCapture({ id: 'defaults' })

export type CubeCaptureField = keyof typeof fields

/** The engine's own values, as it resolves a capture that sets nothing. */
export const CUBE_CAPTURE_DEFAULTS = fields

const { influenceRadius, boxTransitionDistance, brightness } = fields

/** The ranges the engine holds the numbers to. */
export const CUBE_CAPTURE_RANGES = heldRanges(
  { influenceRadius, boxTransitionDistance, brightness },
  given => resolveCubeCapture({ id: 'ranges', ...given }),
)
