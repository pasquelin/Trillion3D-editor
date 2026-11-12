import type { LightWorld } from '@/runtime/lightFiles'

/**
 * A world that draws nothing, for the suites that build actors (`buildActor`, `createLevelSync`):
 * its frames never come, so what a dropped light read is freed by the timer or by a dispose.
 */
export const NO_WORLD: LightWorld = { onFrame: () => () => undefined, invalidate: () => undefined }
