import type { WheelState } from '@game'
import type {
  Object3D,
  Vehicle,
  VehicleKind,
  VehicleOptions,
  VehicleSpec,
  VehicleWheelState,
  World,
} from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor, JsonValue } from '@/model/level'
import { isVehicle, machineOf } from '@/model/machine'
import { runEach } from '@shared/collections'
import { isPlainRecord, messageOf } from '@shared/guards'
import { isMesh } from './meshes'
import { samePedals, type Pedals } from './machines'

/**
 * The scene's vehicles: every dynamic body whose Details make it one (`actor.engine.vehicle`) on
 * the engine's own vehicle (`vehicle.car`, `motorcycle`, `tracked`: its engine, gearbox,
 * differentials, suspension, brakes, tyre marks and sound), its wheels the body's children it
 * names. The one the vehicle mode plays is driven; the others stand on their wheels, parked. A
 * field changed while the game plays is handed to the vehicle by `vehicle.set`, which it reads at
 * its next step, its engine, gear and wheels' spin kept — the engine makes it again itself for what
 * shapes its running gear (a wheel's size, travel or axis of travel, a track's sprocket); only its
 * kind and its wheels, which no `set` takes, make it again here.
 */
export type Car = {
  /** The pedals and the wheel; the engine hears them only when they change. */
  drive(pedals: Pedals): void
  /** The actor's vehicle fields now: what changed handed to the vehicle, in place. */
  tune(fields: Readonly<Record<string, JsonValue>> | undefined): void
  /** Each wheel's state after the last step, in the order of its wheels. */
  wheels(): WheelState[]
  dispose(): void
}

/** The fields the engine takes as the family's member and as meshes: no `set` takes them. */
const MADE_WITH: readonly string[] = ['kind', 'wheels']

/** The machine's fields as `vehicle.<kind>` and `vehicle.set` take them, its kind and wheels
 *  aside. */
function machineFields(fields: Readonly<Record<string, JsonValue>>): Partial<VehicleSpec> {
  const { kind: _kind, wheels: _wheels, ...machine } = fields
  // The engine checks each field itself, and refuses what its kind never reads.
  return machine as Partial<VehicleSpec> // checked by the engine as it makes or sets the vehicle
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * A field's value `after` as `set` is handed it over the one the vehicle holds, `before`. The
 * engine sets a record of fields (the marks, the sound) over the one it holds, a field left out
 * keeping its value: each field `before` held and `after` dropped, put back to its default, is
 * handed as `undefined`, which the engine reads as its default. Any other value as it is.
 */
function setOver(before: unknown, after: unknown): unknown {
  if (!isPlainRecord(before) || !isPlainRecord(after)) return after
  const dropped = Object.keys(before).filter(field => !Object.hasOwn(after, field))
  return { ...after, ...Object.fromEntries(dropped.map(field => [field, undefined])) }
}

/**
 * What `set` is handed to go from the fields `before` to `after`: each field that changed, one
 * taken away its kind's own machine's (`VEHICLE_SPECS`) — the marks and the sound, which no
 * machine sets, none —, a record with the fields it dropped (`setOver`). Empty where nothing of
 * the machine changed.
 */
export function changedFields(
  before: Readonly<Record<string, JsonValue>>,
  after: Readonly<Record<string, JsonValue>>,
  machine: Readonly<Partial<VehicleSpec>>,
): Partial<VehicleSpec> {
  const changed: Record<string, unknown> = {}
  const start: Readonly<Record<string, unknown>> = machine
  for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (MADE_WITH.includes(name) || same(before[name], after[name])) continue
    changed[name] = Object.hasOwn(after, name) ? setOver(before[name], after[name]) : start[name]
  }
  return changed as Partial<VehicleSpec> // each the actor's or its kind's own, checked by `set`
}

/** A wheel's state as a script reads it: plain numbers, its points as triples. */
function wheelReading(state: VehicleWheelState): WheelState {
  const { contactPoint: p, contactNormal: n } = state
  return {
    onGround: state.onGround,
    compression: state.compression,
    longitudinalSlip: state.longitudinalSlip,
    lateralSlip: state.lateralSlip,
    angularVelocity: state.angularVelocity,
    contactPoint: [p.x, p.y, p.z],
    contactNormal: [n.x, n.y, n.z],
    load: state.load,
    slideAlong: state.slideAlong,
    slideAcross: state.slideAcross,
    groundMaterial: state.groundMaterial,
  }
}

function makeVehicle(
  engine: Engine,
  world: World,
  actor: Actor,
  body: Object3D,
  warn: (text: string) => void,
): Car | null {
  const fields = actor.engine?.vehicle
  const kind = machineOf(actor)
  if (!fields || !isVehicle(kind)) return null
  // A kind the engine makes, by its own members.
  const isKind = (one: string): one is VehicleKind => one in engine.vehicle
  if (!isKind(kind)) {
    warn(`${actor.name}: the engine makes no vehicle of kind "${kind}"`)
    return null
  }
  if (actor.kind !== 'mesh' || actor.physics !== 'dynamic' || !isMesh(body)) {
    warn(`${actor.name} is a vehicle: set its Physics to dynamic`)
    return null
  }
  /** The engine's vehicle of `held`'s kind and wheels, or why the engine refused it. */
  const made = (held: Readonly<Record<string, JsonValue>>, as: VehicleKind): Vehicle | null => {
    const named = Array.isArray(held.wheels) ? held.wheels.map(String) : []
    const wheels = named.flatMap(name => {
      const wheel = body.children.find(child => child.name === name)
      if (!wheel) warn(`${actor.name}: no child named "${name}" to be its wheel`)
      return wheel ? [wheel] : []
    })
    const options: VehicleOptions = { ...machineFields(held), wheels }
    try {
      return engine.vehicle[as](body, options)
    } catch (error) {
      warn(`${actor.name}: the engine refused the vehicle (${messageOf(error)})`)
      return null
    }
  }
  let vehicle = made(fields, kind)
  if (!vehicle) return null
  world.physics.add(vehicle)
  /** The fields the vehicle runs on now, and its kind. */
  let applied: Readonly<Record<string, JsonValue>> = fields
  let running: VehicleKind = kind
  let last: Pedals = { throttle: 0, brake: 0, steer: 0, handbrake: false }
  let gone = false
  /** Made again on `held`, the pedals it heard kept; the one it was stays if the engine refuses. */
  const remake = (held: Readonly<Record<string, JsonValue>>, as: VehicleKind) => {
    const next = made(held, as)
    if (!next || !vehicle) return
    world.physics.remove(vehicle)
    vehicle = next
    world.physics.add(vehicle)
    applied = held
    running = as
    vehicle.drive(last)
  }
  return {
    drive(pedals) {
      // A vehicle given back with its actor hears nothing more.
      if (gone || samePedals(pedals, last)) return
      last = pedals
      vehicle?.drive(pedals)
    },
    tune(held) {
      if (gone || !vehicle || !held || held === applied) return
      // Made another machine, or none, while the game plays: that waits for the next run.
      const as = held.kind
      if (typeof as !== 'string' || !isKind(as)) return
      if (as !== running || !same(held.wheels, applied.wheels)) return remake(held, as)
      const options = changedFields(applied, held, engine.VEHICLE_SPECS[running])
      try {
        if (Object.keys(options).length > 0) vehicle.set(options)
        applied = held
      } catch (error) {
        warn(`${actor.name}: the engine refused the change (${messageOf(error)})`)
      }
    },
    wheels: () => (vehicle ? vehicle.wheelStates.map(wheelReading) : []),
    /** Out of the physics, its wheels put back at rest by the engine: they are the level's actors,
     *  let go with the level, not with the vehicle. */
    dispose() {
      if (gone) return
      gone = true
      if (vehicle) world.physics.remove(vehicle)
    },
  }
}

/** Every vehicle of the scene, once its bodies are made; given back with the session. */
export function makeVehicles(
  engine: Engine,
  world: World,
  actors: readonly Actor[],
  objectOf: (id: string) => Object3D | null,
  warn: (text: string) => void,
) {
  const made = new Map<string, Car>()
  for (const actor of actors) {
    const body = actor.engine?.vehicle ? objectOf(actor.id) : null
    const car = body && makeVehicle(engine, world, actor, body, warn)
    if (car) made.set(actor.id, car)
  }
  return {
    of: (id: string): Car | null => made.get(id) ?? null,
    /** The scene's actors as edited while the game plays: each vehicle standing tuned to its
     *  actor's fields now. An actor that became a vehicle since, or stopped being one, waits for
     *  the next run. */
    tune(actors: readonly Actor[]) {
      for (const actor of actors) made.get(actor.id)?.tune(actor.engine?.vehicle)
    },
    /** The vehicle of an actor a script destroyed: out of the physics with it. */
    remove(id: string) {
      made.get(id)?.dispose()
      made.delete(id)
    },
    /** Every vehicle out of the physics, though one refuses: the first refusal is thrown once all
     *  went. */
    dispose() {
      const cars = [...made.values()]
      made.clear()
      runEach(cars, car => car.dispose())
    },
  }
}
