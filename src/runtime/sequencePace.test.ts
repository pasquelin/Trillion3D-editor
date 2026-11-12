import { describe, expect, it, vi } from 'vitest'
import { worldPace } from './sequencePace'

/** A world's clock and ears, as the pace reads them. */
function fakeWorld() {
  let told: () => void = () => undefined
  const clock = {
    paused: false,
    timeDilation: 1,
    onChange: (listener: () => void) => {
      told = listener
      return vi.fn()
    },
  }
  const listener = { volume: 1, paused: false, timeScale: 1 }
  let frame: () => void = () => undefined
  const onFrame = (listener: () => void) => {
    frame = listener
    return vi.fn()
  }
  // `as`: the pace reads only these members of the world.
  const world = { clock, listener, onFrame } as never
  return { world, clock, listener, change: () => told(), frame: () => frame() }
}

describe('the pace the world sets its sounds at', () => {
  it('counts the world’s seconds: real ones times the dilation, none while paused', () => {
    let real = 0
    const { world, clock, change } = fakeWorld()
    const pace = worldPace(world, () => real)
    pace.onChange(() => undefined)

    real = 2
    expect(pace.clock()).toBe(2)
    clock.timeDilation = 0.5
    change()
    real = 4
    expect(pace.clock()).toBe(3)
    clock.paused = true
    change()
    real = 10
    expect(pace.clock()).toBe(3)
  })

  it('plays a sound at the dilation and the listener’s pace, held while either holds the world', () => {
    const { world, clock, listener } = fakeWorld()
    const pace = worldPace(world, () => 0)
    clock.timeDilation = 0.5
    listener.timeScale = 2
    expect(pace.rate()).toBe(1)
    listener.paused = true
    expect(pace.rate()).toBe(0)
    listener.paused = false
    clock.paused = true
    expect(pace.rate()).toBe(0)
  })

  it('tells a change of the listener at the next frame, once', () => {
    const { world, listener, frame } = fakeWorld()
    const told = vi.fn()
    worldPace(world).onChange(told)
    frame()
    expect(told).not.toHaveBeenCalled()
    listener.volume = 0.5
    frame()
    frame()
    expect(told).toHaveBeenCalledTimes(1)
    listener.paused = true
    frame()
    expect(told).toHaveBeenCalledTimes(2)
  })

  it('is as loud as the listener', () => {
    const { world, listener } = fakeWorld()
    listener.volume = 0.25
    expect(worldPace(world).volume()).toBe(0.25)
  })
})
