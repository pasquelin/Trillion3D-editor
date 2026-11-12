import { afterEach, describe, expect, it } from 'vitest'
import { readFrames, watchFrames } from './frameReadout'

type Frame = { metrics: { gpuAllocatedBytes?: number | null; frameHeld?: boolean } }

/** A world whose frames the test draws by hand. */
function fakeWorld() {
  let hook: ((frame: Frame) => void) | null = null
  return {
    // `as`: only `onFrame` of the world is read, and only `metrics` of its frame.
    world: {
      onFrame(next: (frame: Frame) => void) {
        hook = next
        return () => {
          hook = null
        }
      },
    } as unknown as Parameters<typeof watchFrames>[0],
    draw: (times: number, gpuAllocatedBytes?: number | null, frameHeld = false) => {
      for (let at = 0; at < times; at++) hook?.({ metrics: { gpuAllocatedBytes, frameHeld } })
    },
  }
}

const stops: (() => void)[] = []
const watching = () => {
  const fake = fakeWorld()
  stops.push(watchFrames(fake.world))
  return fake
}

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

describe('the readout of the frames', () => {
  it('says images a second, over the time since the last read', () => {
    watching().draw(30, 100)

    expect(readFrames(0.5).fps).toBe(60)
  })

  it('counts no held frame: it shows the last image again', () => {
    watching().draw(30, 100, true)

    expect(readFrames(0.5).fps).toBeNull()
  })

  it('says nothing is drawn rather than a rate of the past', () => {
    watching().draw(30, 100)
    readFrames(0.5)

    expect(readFrames(0.5).fps).toBeNull()
  })

  it('takes the busiest world, and the one device’s memory once however many worlds tell it', () => {
    watching().draw(30, 150)
    watching().draw(10, 140)

    // The device's latest measure, by the world that drew last: not 290.
    expect(readFrames(0.5)).toEqual({ fps: 60, gpuBytes: 140 })
  })

  it('keeps the memory of a world that draws nothing now', () => {
    watching().draw(1, 100)
    readFrames(0.5)

    expect(readFrames(0.5).gpuBytes).toBe(100)
  })

  it('says unmeasured rather than zero', () => {
    watching().draw(1, null)

    expect(readFrames(0.5).gpuBytes).toBeNull()
  })

  it('forgets a world once it stops', () => {
    const { world, draw } = fakeWorld()
    const stop = watchFrames(world)
    draw(1, 100)

    stop()

    expect(readFrames(0.5)).toEqual({ fps: null, gpuBytes: null })
  })
})
