import { describe, expect, it } from 'vitest'
import { createIntents } from './intents'

describe('createIntents', () => {
  it('holds what a script asks for one frame, a walk in the shape a stick speaks', () => {
    const intents = createIntents()
    intents.walk('hero', 0.5, -1)
    intents.drive('car', 1, -0.5, true)
    expect(intents.walkOf('hero')).toEqual({ x: 0.5, y: -1 })
    expect(intents.driveOf('car')).toEqual({ throttle: 1, steer: -0.5, handBrake: true })
    intents.release()
    expect(intents.walkOf('hero')).toBeNull()
    expect(intents.driveOf('car')).toBeNull()
  })

  it('names, once, an ask no controller read', () => {
    const said: string[] = []
    const intents = createIntents(
      text => said.push(text),
      id => `Actor ${id}`,
    )
    intents.fly('rock', 1, 0, 0, 0)
    intents.release()
    intents.fly('rock', 1, 0, 0, 0)
    intents.release()
    intents.jump('hero')
    expect(intents.jumped('hero')).toBe(true)
    intents.release()
    expect(said).toEqual([expect.stringContaining('Actor rock.fly()')])
  })

  it('reads a value that is no number as nought', () => {
    const intents = createIntents()
    intents.fly('plane', Number.NaN, 1, 0, Number.POSITIVE_INFINITY)
    expect(intents.flyOf('plane')).toEqual({ pitch: 0, roll: 1, yaw: 0, throttle: 0 })
  })
})
