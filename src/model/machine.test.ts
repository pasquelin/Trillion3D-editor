import { describe, expect, it } from 'vitest'
import { createActor } from './factory'
import type { ActorOf } from './level'
import { machined, machineOf } from './machine'

/** What each kind never reads, as `engine.schema` vehicleKinds says it. */
const IGNORED: Record<string, Record<string, string>> = {
  car: { trackTurn: 'it has no tracks' },
  motorcycle: { drive: 'its rear wheel drives', antiRoll: 'no shared axle' },
}
const ignoredBy = (kind: string) => IGNORED[kind] ?? {}

function body(): ActorOf<'mesh'> {
  const made = createActor('mesh')
  if (made.kind !== 'mesh') throw new Error('a mesh')
  return { ...made, physics: 'dynamic' }
}

describe('a machine', () => {
  it('makes a dynamic body a vehicle with no wheels yet, its other engine fields kept', () => {
    const car = machined({ ...body(), engine: { physics: { gravityScale: 2 } } }, 'car', ignoredBy)
    expect(machineOf(car)).toBe('car')
    expect(car.engine).toEqual({
      physics: { gravityScale: 2 },
      vehicle: { kind: 'car', wheels: [] },
    })
  })

  it('keeps the wheels and what the new kind reads, never what it refuses', () => {
    const car = {
      ...body(),
      engine: {
        vehicle: { kind: 'car', wheels: ['Front'], drive: 'all', antiRoll: 1, gears: [3] },
      },
    }
    const bike = machined(car, 'motorcycle', ignoredBy)
    expect(bike.engine?.vehicle).toEqual({ kind: 'motorcycle', wheels: ['Front'], gears: [3] })
  })

  it('flies an aeroplane, and lets go of what it was', () => {
    const car = machined(body(), 'car', ignoredBy)
    const plane = machined({ ...car, aircraft: undefined }, 'aircraft', ignoredBy)
    expect(machineOf(plane)).toBe('aircraft')
    expect(plane.engine).toBeUndefined()
    const none = machined({ ...plane, aircraft: { maxThrust: 9000 } }, 'none', ignoredBy)
    expect(machineOf(none)).toBe('none')
    expect(none.aircraft).toBeUndefined()
  })

  it('refuses a body the simulation does not move', () => {
    expect(() => machined({ ...body(), physics: 'static' }, 'car', ignoredBy)).toThrow(/dynamic/)
  })
})
