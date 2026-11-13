import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testEngine as engine } from '@/testing/engine-fixtures'
import type { FrameWorld } from './afterFrame'
import { disposeWorldLights, keep, registerLight, releaseObject } from './lightFiles'

type Hook = Parameters<FrameWorld['onFrame']>[0]
type Frame = Parameters<Hook>[0]

/** A world whose frames the test sends, with the verdict it says. */
function steered() {
  const hooks = new Set<Hook>()
  const world: FrameWorld = {
    onFrame: hook => {
      hooks.add(hook)
      return () => void hooks.delete(hook)
    },
    invalidate: () => undefined,
  }
  const frame = (frameVerdict: string) => {
    // as: only the verdict of the metrics is read
    const info = { metrics: { frameVerdict } } as unknown as Frame
    for (const hook of [...hooks]) hook(info)
  }
  return { world, frame }
}

describe('what a dropped light read', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** A light of `world` holding one thing to free. */
  function lamp(world: FrameWorld) {
    const light = engine.light.point()
    registerLight(light, world, Promise.resolve(), Promise.resolve())
    const freed = vi.fn()
    keep(light, [{ dispose: freed }])
    return { light, freed }
  }

  it('is freed on a frame that draws nothing new, however many such frames come', () => {
    const { world, frame } = steered()
    const { light, freed } = lamp(world)

    releaseObject(light, world)
    frame('heldOnAnswer')
    frame('targetsAwaited')
    expect(freed).not.toHaveBeenCalled()
    frame('still')

    expect(freed).toHaveBeenCalledTimes(1)
  })

  it('is freed a second after the drop at the latest, whatever the frames say', () => {
    const { world, frame } = steered()
    const { light, freed } = lamp(world)

    releaseObject(light, world)
    vi.advanceTimersByTime(600)
    frame('heldOnAnswer')
    vi.advanceTimersByTime(500)

    expect(freed).toHaveBeenCalledTimes(1)
  })

  it('is freed at once when its world is disposed', () => {
    const { world } = steered()
    const { freed } = lamp(world)

    disposeWorldLights(world)

    expect(freed).toHaveBeenCalledTimes(1)
  })

  // The first that threw kept the whole list: the next frame freed the same ones again — a shared
  // material file's build let go twice —, and those after it were never freed.
  it('is freed once though another refuses to go, the refusal thrown after', () => {
    const { world, frame } = steered()
    const refusing = lamp(world)
    const other = lamp(world)
    refusing.freed.mockImplementationOnce(() => {
      throw new Error('texture refused')
    })
    releaseObject(refusing.light, world)
    releaseObject(other.light, world)

    expect(() => frame('still')).toThrow('texture refused')
    expect(other.freed).toHaveBeenCalledTimes(1)
    frame('still')
    vi.advanceTimersByTime(1000)
    expect(refusing.freed).toHaveBeenCalledTimes(1)
    expect(other.freed).toHaveBeenCalledTimes(1)
  })

  it('is freed with its world though another light of it refuses to go', () => {
    const { world } = steered()
    const refusing = lamp(world)
    const other = lamp(world)
    refusing.freed.mockImplementationOnce(() => {
      throw new Error('texture refused')
    })

    expect(() => disposeWorldLights(world)).toThrow('texture refused')
    expect(other.freed).toHaveBeenCalledTimes(1)
  })
})
