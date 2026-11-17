import { withoutKey } from '@shared/collections'
import type { Actor, ActorOf } from './level'

/**
 * What a dynamic body is played as: no machine, one of the engine's kinds of vehicle
 * (`engine.vehicle`, the kinds `engine.schema` vehicleKinds lists: `vehicle.car`, `motorcycle`,
 * `tracked`…), or an aeroplane of the editor's flight model (`aircraft`). The vehicle and aircraft
 * modes play the one the scene's avatar is.
 */
export const NO_MACHINE = 'none'
export const AIRCRAFT = 'aircraft'

/** Whether a machine is one of the engine's vehicles. */
export const isVehicle = (machine: string): boolean =>
  machine !== NO_MACHINE && machine !== AIRCRAFT

/** Every machine a body may be: none, the engine's kinds of vehicle, an aeroplane. */
export const machinesOf = (vehicleKinds: readonly string[]): string[] => [
  NO_MACHINE,
  ...vehicleKinds,
  AIRCRAFT,
]

/** The machine an actor is: an aeroplane, its vehicle's kind, or none. */
export function machineOf(actor: Actor): string {
  if (actor.kind !== 'mesh') return NO_MACHINE
  if (actor.aircraft) return AIRCRAFT
  const kind = actor.engine?.vehicle?.kind
  return typeof kind === 'string' && isVehicle(kind) ? kind : NO_MACHINE
}

/**
 * `actor` made `machine`: an aeroplane keeps the flight model it had; a vehicle its wheels and the
 * fields its new kind reads (`ignoredBy`: those the engine refuses on that kind, `vehicleKinds`).
 * Only a dynamic body is carried on wheels or flown.
 */
export function machined(
  actor: Actor,
  machine: string,
  ignoredBy: (kind: string) => Readonly<Record<string, string>>,
): ActorOf<'mesh'> {
  if (actor.kind !== 'mesh' || actor.physics !== 'dynamic')
    throw new Error(`${actor.name} is no dynamic body: set its Physics to dynamic first`)
  const { aircraft, engine, ...rest } = actor
  const others = withoutKey(engine ?? {}, 'vehicle')
  const kept = Object.keys(others).length > 0 ? { engine: others } : {}
  if (machine === NO_MACHINE) return { ...rest, ...kept }
  if (machine === AIRCRAFT) return { ...rest, ...kept, aircraft: aircraft ?? {} }
  const ignored = ignoredBy(machine)
  const fields = Object.entries(engine?.vehicle ?? {}).filter(([field]) => !(field in ignored))
  const vehicle = { wheels: [], ...Object.fromEntries(fields), kind: machine }
  return { ...rest, engine: { ...others, vehicle } }
}
