import type { Vec3 } from '@game'
import type { Mesh, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor, AircraftSettings, Level, PlayCamera, VehicleSettings } from '@/model/level'
import { clamp } from '@shared/numeric'
import { createAircraft, type Aircraft } from './aircraft'
import { createArmProbe, follow } from './armProbe'
import { bodyOptionsOf } from './bodies'
import type { PlayerRig, RigControls } from './character'
import { createCar, type Car } from './vehicle'
import { DEG } from '@shared/vec3'
import { pedalsOf } from './machines'

/**
 * Vehicle and aircraft modes: the player is the level's pawn (`settings.player.pawn`), a dynamic
 * body the control map's `vehicle` or `flight` context drives — or a script, through `drive` and
 * `fly` — and the camera follows it on ADS's spring arm.
 */

/** Jolt's own damping, which ADS's bodies keep; the engine's default is 0.01 and 0. */
const JOLT_DAMPING = { linear: 0.05, angular: 0.05 }

/** ADS's `SpringArm.rotationLag`: the car's arm turns after its nose over 0.05 s. */
const ROTATION_LAG = 0.05

/** A welded camera with no length: the pawn's own nose, 4 m back, as ADS's third person. */
export const DEFAULT_ARM: PlayCamera = { distance: 4, height: 1.7 }

/** Metres of a pawn tested against triggers, from its centre down and up. */
const PAWN_HEIGHT = 1

/** The turn's yaw and pitch, as ADS's `lookOf` reads a node's forward. */
export function lookOf(q: { x: number; y: number; z: number; w: number }): {
  yaw: number
  pitch: number
} {
  const { x, y, z, w } = q
  const fx = -2 * (x * z + w * y)
  const fy = -2 * (y * z - w * x)
  const fz = -(1 - 2 * (x * x + y * y))
  return { yaw: Math.atan2(-fx, -fz), pitch: Math.asin(clamp(fy, -1, 1)) }
}

export const aheadOf = ({ yaw, pitch }: { yaw: number; pitch: number }): Vec3 => [
  -Math.sin(yaw) * Math.cos(pitch),
  Math.sin(pitch),
  -Math.cos(yaw) * Math.cos(pitch),
]

const shortestTurn = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from))

type Machine = { kind: 'vehicle'; car: Car } | { kind: 'aircraft'; plane: Aircraft }

export function pawnRig(
  engine: Engine,
  world: World,
  level: Level,
  pawn: { actor: Actor; body: Mesh },
  controls: RigControls,
  fov: number | null,
): PlayerRig | null {
  const { actor, body } = pawn
  const { input, intents, warn } = controls
  const player = level.settings.player
  const options = actor.kind === 'mesh' ? bodyOptionsOf(actor) : null
  if (!options || options.type !== 'dynamic') {
    warn(`${actor.name} is the pawn of ${player.mode} mode: set its Physics to dynamic`)
    return null
  }
  body.physics = { damping: JOLT_DAMPING, ...options }

  const machine: Machine | null =
    player.mode === 'vehicle'
      ? wrapCar(createCar(engine, world, body, player.vehicle ?? VEHICLE, warn))
      : {
          kind: 'aircraft',
          plane: createAircraft(body, player.aircraft ?? AIRCRAFT),
        }
  if (!machine) return null

  const { camera } = world
  world.controls.kind = 'none'
  if (fov !== null) camera.fov = fov
  const home = { position: body.position.clone(), quaternion: body.quaternion.clone() }
  const arm = chaseArm(engine, world, body, { ...DEFAULT_ARM, ...player.camera })

  const where = (): Vec3 => {
    const p = body.getWorldPosition()
    return [p.x, p.y, p.z]
  }
  // A body put somewhere stands still there: neither carried on nor turning.
  const still = () => {
    body.physics?.velocity.set(0, 0, 0)
    body.physics?.angularVelocity.set(0, 0, 0)
  }
  const place = (x: number, y: number, z: number) => {
    body.position.set(x, y, z)
    still()
  }
  const respawn = () => {
    body.position.copy(home.position)
    body.quaternion.copy(home.quaternion)
    still()
    if (machine.kind === 'aircraft') machine.plane.reset()
    arm.reset()
  }

  const pilot = (dt: number) => {
    const id = actor.id
    const actions = input.actions
    if (machine.kind === 'vehicle') {
      const own = intents.driveOf(id)
      const asked = own ? own.throttle : actions.axis('accelerate') - actions.axis('brake')
      const steer = own ? own.steer : actions.axis('steer')
      const handBrake = own ? own.handBrake : actions.button('handBrake')
      machine.car.drive(pedalsOf(asked, steer, handBrake))
      return
    }
    const own = intents.flyOf(id)
    const stick = own ?? {
      pitch: actions.axis('pitch'),
      roll: actions.axis('roll'),
      yaw: actions.axis('yaw'),
      throttle: actions.axis('throttle'),
    }
    machine.plane.fly(stick, stick.throttle, dt)
  }

  return {
    handle: { exists: true, getPosition: where, setPosition: place, respawn },
    feet: () => {
      const [x, y, z] = where()
      return [x, y - PAWN_HEIGHT / 2, z]
    },
    height: PAWN_HEIGHT,
    distanceTo: point => {
      const [x, y, z] = where()
      return Math.hypot(point[0] - x, point[1] - y, point[2] - z)
    },
    move: () => undefined,
    step(dt) {
      if (where()[1] < level.settings.killZ) respawn()
      pilot(dt)
      arm.place(dt)
    },
    readingOf: () => null,
    dispose() {
      // A plane holds nothing in the world: its forces are handed frame by frame.
      if (machine.kind === 'vehicle') machine.car.dispose()
    },
  }
}

const wrapCar = (car: Car | null): Machine | null => (car ? { kind: 'vehicle', car } : null)

/** ADS's `Vehicle` and `Aircraft` component defaults, for a level that names a pawn but no tuning. */
const VEHICLE: VehicleSettings = {
  wheels: [],
  wheelRadius: 0.35,
  wheelWidth: 0.25,
  suspensionLength: 0.4,
  maxSteerAngle: 30,
  maxTorque: 500,
  drive: 'all',
}

const AIRCRAFT: AircraftSettings = {
  maxThrust: 12_000,
  wingArea: 16,
  stallAngle: 15,
  agility: 1,
  drag: 0.04,
}

/**
 * ADS's spring arm with `orientation: subject`: the pivot `height` above the pawn, the camera
 * `distance` back along the pawn's nose (its yaw and pitch; a fixed `pitch` overrides the latter),
 * trailing it by `lag` seconds and turning after it by ADS's rotation lag, aimed at the pivot.
 * With no lag it is ADS's third-person chase, welded behind.
 */
function chaseArm(engine: Engine, world: World, subject: Mesh, arm: PlayCamera) {
  const { camera } = world
  const probe = createArmProbe(engine, world, subject)
  const lag = arm.lag ?? 0
  const turnLag = lag > 0 ? ROTATION_LAG : 0
  let kept: { yaw: number; pitch: number; at: Vec3 } | null = null

  return {
    reset: () => void (kept = null),
    place(dt: number) {
      const p = subject.getWorldPosition()
      const nose = lookOf(subject.getWorldQuaternion())
      const pitch = arm.pitch !== undefined ? arm.pitch * DEG : nose.pitch
      const pivot: Vec3 = [p.x, p.y + arm.height, p.z]
      const over = kept ? dt : 0
      const look = kept ?? { yaw: nose.yaw, pitch, at: pivot }
      const turn = follow(turnLag, over)
      look.yaw += shortestTurn(look.yaw, nose.yaw) * turn
      look.pitch += (pitch - look.pitch) * turn
      const ahead = aheadOf(look)
      const wanted: Vec3 = [
        pivot[0] - ahead[0] * arm.distance,
        pivot[1] - ahead[1] * arm.distance,
        pivot[2] - ahead[2] * arm.distance,
      ]
      const glide = kept ? follow(lag, over) : 1
      look.at = [
        look.at[0] + (wanted[0] - look.at[0]) * glide,
        look.at[1] + (wanted[1] - look.at[1]) * glide,
        look.at[2] + (wanted[2] - look.at[2]) * glide,
      ]
      kept = look
      const back: Vec3 = [look.at[0] - pivot[0], look.at[1] - pivot[1], look.at[2] - pivot[2]]
      const length = Math.hypot(...back)
      const share = arm.collision && length > 0 ? probe.reach(length, dt) / length : 1
      if (arm.collision && length > 0)
        probe.ask(pivot, [back[0] / length, back[1] / length, back[2] / length], length)
      camera.position.set(
        pivot[0] + back[0] * share,
        pivot[1] + back[1] * share,
        pivot[2] + back[2] * share,
      )
      camera.lookAt(...pivot)
      camera.updateMatrixWorld()
    },
  }
}
