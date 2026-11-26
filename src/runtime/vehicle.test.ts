import { describe, expect, it, vi } from 'vitest'
import type { Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { meshActor } from '@/model/factory'
import type { Actor, JsonValue } from '@/model/level'
import { changedFields, makeVehicles } from './vehicle'

/**
 * A vehicle tuned while the game plays: what changed of its actor's fields is handed to the
 * engine's `vehicle.set`, which takes it at its next step, the vehicle kept; only its kind and
 * its wheels, which no `set` takes, make it again.
 */

/** The machine a car starts as, as far as these tests read it. */
const CAR = { grip: 1, steerGrip: 0.8, turnRadius: 5.5, maxSteerAngle: null }

/** A stand-in for the engine's vehicle family: each vehicle made, and what each was set. */
function fakeEngine() {
  const made: { options: Record<string, unknown>; set: ReturnType<typeof vi.fn> }[] = []
  const make = (_body: Object3D, options: Record<string, unknown>) => {
    const set = vi.fn()
    made.push({ options, set })
    return { set, drive: vi.fn(), wheelStates: [] }
  }
  const vehicle = { car: make, motorcycle: make, tracked: make }
  // `as`: only what `makeVehicles` reads of the engine.
  const engine = { vehicle, VEHICLE_SPECS: { car: CAR, motorcycle: CAR, tracked: CAR } }
  return { engine: engine as unknown as Engine, made }
}

function fakeWorld() {
  const physics = { add: vi.fn(), remove: vi.fn() }
  // `as`: only the physics' add and remove are read.
  return { world: { physics } as unknown as World, physics }
}

const car = (fields: Record<string, JsonValue>): Actor => ({
  ...meshActor('box', 'Car'),
  id: 'car',
  physics: 'dynamic',
  engine: { vehicle: { kind: 'car', wheels: [], ...fields } },
})
/** The car's body: a mesh with no child, which a vehicle with no wheels needs. */
const body = { isMesh: true, children: [] } as unknown as Object3D // a mesh as `isMesh` tells one

function play(actor: Actor) {
  const { engine, made } = fakeEngine()
  const { world, physics } = fakeWorld()
  const warn = vi.fn()
  const vehicles = makeVehicles(engine, world, [actor], () => body, warn)
  return { vehicles, made, physics, warn }
}

const vehicleOf = (actor: Actor) => actor.engine?.vehicle ?? {}

describe('what a change of a vehicle’s fields hands the engine', () => {
  it('is each field that changed, one taken away its kind’s own', () => {
    expect(
      changedFields({ kind: 'car', grip: 0.7, turnRadius: 7 }, { kind: 'car', grip: 0.5 }, CAR),
    ).toEqual({ grip: 0.5, turnRadius: 5.5 })
  })

  it('is nothing when nothing of the machine changed, its kind and wheels aside', () => {
    expect(changedFields({ kind: 'car', grip: 1 }, { kind: 'car', grip: 1 }, CAR)).toEqual({})
    expect(changedFields({ wheels: ['a'] }, { wheels: ['b'] }, CAR)).toEqual({})
  })

  it('hands a field of fields whole, and none of a machine that sets none', () => {
    const marks = { slideStart: 2 }
    expect(changedFields({}, { marks }, CAR)).toEqual({ marks })
    expect(changedFields({ marks }, {}, CAR)).toEqual({ marks: undefined })
  })

  // The engine sets a field of fields over the one it holds: one left out would keep its value.
  // Strict, as only it tells a field handed as `undefined` from one left out.
  it('hands a field of fields with each one it dropped, put back to its default', () => {
    const marks = { slideStart: 2, enabled: false }
    expect(changedFields({ marks }, { marks: { enabled: false } }, CAR)).toStrictEqual({
      marks: { enabled: false, slideStart: undefined },
    })
    expect(changedFields({ sound: { volume: 0.5 } }, { sound: {} }, CAR)).toStrictEqual({
      sound: { volume: undefined },
    })
  })
})

describe('a vehicle tuned while the game plays', () => {
  it('takes a field changed in place, never made again', () => {
    const actor = car({ grip: 1 })
    const { vehicles, made, physics } = play(actor)
    vehicles.tune([car({ grip: 0.6, steerGrip: 0.5 })])

    expect(made).toHaveLength(1)
    expect(made[0]?.set).toHaveBeenCalledWith({ grip: 0.6, steerGrip: 0.5 })
    expect(physics.remove).not.toHaveBeenCalled()
  })

  it('hears nothing when its fields are the same', () => {
    const actor = car({ grip: 1 })
    const { vehicles, made } = play(actor)
    vehicles.tune([car({ grip: 1 })])
    vehicles.tune([actor])

    expect(made[0]?.set).not.toHaveBeenCalled()
  })

  it('is made again for another kind, the one it was out of the physics', () => {
    const { vehicles, made, physics } = play(car({ grip: 1 }))
    const bike = car({ grip: 1 })
    vehicles.tune([{ ...bike, engine: { vehicle: { ...vehicleOf(bike), kind: 'motorcycle' } } }])

    expect(made).toHaveLength(2)
    expect(physics.remove).toHaveBeenCalledTimes(1)
    expect(physics.add).toHaveBeenCalledTimes(2)
  })

  it('says what the engine refused, and keeps running as it was', () => {
    const { vehicles, made, warn } = play(car({}))
    made[0]?.set.mockImplementation(() => {
      throw new RangeError('a grip of 0 and up')
    })
    vehicles.tune([car({ grip: -1 })])

    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/refused the change.*grip of 0/))
  })

  it('leaves an actor that is no vehicle of the run alone', () => {
    const { vehicles, made } = play(car({}))
    vehicles.tune([{ ...car({ grip: 0.2 }), id: 'other' }])

    expect(made[0]?.set).not.toHaveBeenCalled()
  })
})
