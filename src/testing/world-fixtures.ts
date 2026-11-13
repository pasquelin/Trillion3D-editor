import type { LightWorld } from '@/runtime/lightFiles'

/**
 * A world that draws nothing, for the suites that build actors (`buildActor`, `createLevelSync`):
 * its frames never come, so what a dropped light read is freed by the timer or by a dispose.
 */
export const NO_WORLD: LightWorld = { onFrame: () => () => undefined, invalidate: () => undefined }

type Hook = Parameters<LightWorld['onFrame']>[0]

/** A world whose frames the test sends, each one drawn: what a dropped object read waits for one. */
export function framedWorld() {
  const hooks = new Set<Hook>()
  const world: LightWorld = {
    onFrame: hook => {
      hooks.add(hook)
      return () => void hooks.delete(hook)
    },
    invalidate: () => undefined,
  }
  // `as`: only the verdict of the metrics is read.
  const drawn = { metrics: { frameVerdict: 'still' } } as unknown as Parameters<Hook>[0]
  return { world, frame: () => [...hooks].forEach(hook => hook(drawn)) }
}
