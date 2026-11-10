import type { World } from 'trillion3d'

/**
 * A world's frames waited for: a particle effect stepped on them to the moment it is shot at, a
 * preview drawn once more. What a view draws is waited for by the engine itself
 * (`world.awaitPages`, which every capture waits for).
 */

/** How long one run of frames is waited for: a world that stopped drawing gives up sooner. */
const FRAMES_TIMEOUT_MS = 4000

/**
 * Draws `world`'s frames until `done` says so of one (handed its delta), then resolves; false
 * after `timeoutMs` with no answer, as a world that stopped drawing gives.
 */
export function framesUntil(
  world: Pick<World, 'onFrame' | 'invalidate'>,
  done: (delta: number) => boolean,
  timeoutMs = FRAMES_TIMEOUT_MS,
): Promise<boolean> {
  return new Promise(resolve => {
    const timer = setTimeout(() => {
      off()
      resolve(false)
    }, timeoutMs)
    const off = world.onFrame(frame => {
      if (!done(frame.delta)) return world.invalidate()
      clearTimeout(timer)
      off()
      resolve(true)
    })
    world.invalidate()
  })
}

/** Resolves once `world` has drawn `count` frames, or false after a while. */
export function framesDrawn(
  world: Pick<World, 'onFrame' | 'invalidate'>,
  count: number,
): Promise<boolean> {
  let drawn = 0
  return framesUntil(world, () => ++drawn >= count)
}
