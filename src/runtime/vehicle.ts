import type { Object3D, Vehicle, VehicleKind, VehicleOptions, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor, JsonValue } from '@/model/level'
import { isVehicle, machineOf } from '@/model/machine'
import { runEach } from '@shared/collections'
import { messageOf } from '@shared/guards'
import { isMesh } from './actors'
import { samePedals, type Pedals } from './machines'

/**
 * The scene's vehicles: every dynamic body whose Details make it one (`actor.engine.vehicle`) on
 * the engine's own vehicle (`vehicle.car`, `motorcycle`, `tracked`: its engine, gearbox,
 * differentials, suspension and brakes), its wheels the body's children it names. The one the
 * vehicle mode plays is driven; the others stand on their wheels, parked.
 */
export type Car = {
  /** The pedals and the wheel; the engine hears them only when they change. */
  drive(pedals: Pedals): void
  dispose(): void
}

/** The machine's fields as `vehicle.<kind>` takes them, its kind and wheels aside. */
function vehicleOptions(fields: Record<string, JsonValue>): Partial<VehicleOptions> {
  const { kind: _kind, wheels: _wheels, ...machine } = fields
  // The engine checks each field itself, and refuses what its kind never reads.
  return machine as Partial<VehicleOptions> // checked by the engine as it makes the vehicle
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
  const named = Array.isArray(fields.wheels) ? fields.wheels.map(String) : []
  const wheels = named.flatMap(name => {
    const wheel = body.children.find(child => child.name === name)
    if (!wheel) warn(`${actor.name}: no child named "${name}" to be its wheel`)
    return wheel ? [wheel] : []
  })
  let made: Vehicle
  try {
    made = engine.vehicle[kind](body, { ...vehicleOptions(fields), wheels })
  } catch (error) {
    warn(`${actor.name}: the engine refused the vehicle (${messageOf(error)})`)
    return null
  }
  world.physics.add(made)
  let last: Pedals = { throttle: 0, brake: 0, steer: 0, handbrake: false }
  let gone = false
  return {
    drive(pedals) {
      // A vehicle given back with its actor hears nothing more.
      if (gone || samePedals(pedals, last)) return
      last = pedals
      made.drive(pedals)
    },
    /** Out of the physics, its wheels put back at rest by the engine: they are the level's actors,
     *  let go with the level, not with the vehicle. */
    dispose() {
      if (gone) return
      gone = true
      world.physics.remove(made)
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
