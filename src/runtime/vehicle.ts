import type { Mesh, Vehicle, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { VehicleSettings } from '@/model/level'
import { messageOf } from '@shared/guards'
import { carSpecOf, samePedals, wheelbaseOf, type Pedals } from './machines'

/**
 * The car of vehicle mode: the pawn's dynamic body on the engine's own vehicle (`vehicle.car`:
 * its engine, gearbox, differentials, suspension and anti-roll bars), as ADS puts its `Vehicle`
 * on Jolt's constraint. The wheels are the pawn's child meshes the settings name, their radius and
 * width the settings' on the body's scale; the engine draws them steering, turning and riding.
 */
export type Car = {
  /** The pedals and the wheel; the engine hears them only when they change. */
  drive(pedals: Pedals): void
  dispose(): void
}

export function createCar(
  engine: Engine,
  world: World,
  body: Mesh,
  settings: VehicleSettings,
  warn: (text: string) => void,
): Car | null {
  const wheels = settings.wheels.flatMap(name => {
    const wheel = body.children.find(child => child.name === name)
    if (!wheel) warn(`${body.name}: no child named "${name}" to be its wheel`)
    return wheel ? [wheel] : []
  })
  const wheelbase = wheelbaseOf(wheels.map(wheel => wheel.position.z * body.scale.z))
  let car: Vehicle
  try {
    car = engine.vehicle.car(body, {
      wheels,
      ...carSpecOf(settings, wheelbase, body.scale),
    })
  } catch (error) {
    warn(`${body.name}: the engine refused the vehicle (${messageOf(error)})`)
    return null
  }
  world.physics.add(car)
  let last: Pedals = { throttle: 0, brake: 0, steer: 0, handbrake: false }
  return {
    drive(pedals) {
      if (samePedals(pedals, last)) return
      last = pedals
      car.drive(pedals)
    },
    dispose() {
      world.physics.remove(car)
      for (const wheel of wheels) wheel.destroy()
    },
  }
}
