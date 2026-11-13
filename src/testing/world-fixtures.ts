import type { FrameWorld } from '@/runtime/afterFrame'

/**
 * A world that draws nothing, for the suites that build actors (`buildActor`, `createLevelSync`):
 * its frames never come, so what a dropped light read is freed by the timer or by a dispose.
 */
export const NO_WORLD: FrameWorld = { onFrame: () => () => undefined, invalidate: () => undefined }

type Hook = Parameters<FrameWorld['onFrame']>[0]

/** A world whose frames the test sends, each one drawn unless the test says it waited on the
 *  device (`heldOnAnswer`, `targetsAwaited`): what a dropped object read waits for a drawn one. */
export function framedWorld() {
  const hooks = new Set<Hook>()
  const world: FrameWorld = {
    onFrame: hook => {
      hooks.add(hook)
      return () => void hooks.delete(hook)
    },
    invalidate: () => undefined,
  }
  const frame = (frameVerdict = 'still') => {
    // `as`: only the verdict of the metrics is read.
    const info = { metrics: { frameVerdict } } as unknown as Parameters<Hook>[0]
    for (const hook of [...hooks]) hook(info)
  }
  return { world, frame }
}
