import type { Vec3 } from '@game'
import type { Mesh, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import {
  AIRCRAFT_DEFAULTS,
  CHASE_DEFAULTS,
  type Actor,
  type ActorOf,
  type Level,
  type PlayCamera,
} from '@/model/level'
import { clamp } from '@shared/numeric'
import { createAircraft, type Aircraft } from './aircraft'
import { createArmProbe, follow } from './armProbe'
import type { PlayerRig, RigControls } from './character'
import type { Car } from './vehicle'
import { DEG } from '@shared/vec3'
import { pedalsOf } from './machines'

/** The pedals of a car let go: no throttle, no brake, the wheel straight. */
const AT_REST = pedalsOf(0, 0, false)

/**
 * Vehicle and aircraft modes: the player is the level's avatar (`settings.player.avatar`), a vehicle or
 * an aeroplane of its own Details the control map's `vehicle` or `flight` context drives — or a
 * script, through `drive` and `fly` — and the camera follows it on ADS's arm camera.
 */

/** ADS's `SpringArm` `rotationLag`: the car's arm turns after its nose over 0.05 s. */
const ROTATION_LAG = 0.05

/** Metres of an avatar tested against triggers, from its centre down and up. */
const AVATAR_HEIGHT = 1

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

export function avatarRig(
  engine: Engine,
  world: World,
  level: Level,
  avatar: { actor: Actor; body: Mesh },
  controls: RigControls,
  /** Lends the world the shot's lens, once the avatar plays: before its arm, which reads the camera. */
  lend?: () => void,
): PlayerRig | null {
  const { actor, body } = avatar
  const { input, intents, warn } = controls
  const player = level.settings.player
  if (actor.kind !== 'mesh' || actor.physics !== 'dynamic') {
    warn(`${actor.name} is the avatar of ${player.mode} mode: set its Physics to dynamic`)
    return null
  }
  const machine = avatarMachine(
    actor,
    body,
    player.mode === 'vehicle',
    controls.vehicles.of(actor.id),
  )
  if (!machine) {
    warn(
      `${actor.name} is the avatar of ${player.mode} mode: make it ${player.mode === 'vehicle' ? 'a vehicle' : 'an aeroplane'} in its Details (Physics > Machine)`,
    )
    return null
  }

  lend?.()
  world.controls.kind = 'none'
  const home = { position: body.position.clone(), quaternion: body.quaternion.clone() }
  const arm = chaseArm(engine, world, body, { ...CHASE_DEFAULTS, ...player.camera })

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

  /** Whether a sequence moves the avatar: its body stands where the sequence writes it. */
  let held = false

  return {
    avatar: body,
    handle: { exists: true, getPosition: where, setPosition: place, respawn },
    feet: () => {
      const [x, y, z] = where()
      return [x, y - AVATAR_HEIGHT / 2, z]
    },
    height: AVATAR_HEIGHT,
    distanceTo: point => {
      const [x, y, z] = where()
      return Math.hypot(point[0] - x, point[1] - y, point[2] - z)
    },
    step(dt) {
      // Held, the body is the sequence's, its track writing it where the sequence puts the avatar:
      // what a frame of the physics gave it is taken back, nothing drives it — an aeroplane's
      // forces are handed frame by frame —, and no fall takes it back to its start.
      if (held) still()
      else {
        if (where()[1] < level.settings.killZ) respawn()
        pilot(dt)
      }
      arm.place(dt)
    },
    // The body cannot be made kinematic for a while without being made again, its vehicle with it
    // (docs/fr/ecarts-moteur.md): it is held still each frame, and let go at rest where the
    // sequence left it.
    hold(on) {
      held = on
      still()
      // The engine keeps the pedals it was given last: a car held lets go of them.
      if (on && machine.kind === 'vehicle') machine.car.drive(AT_REST)
    },
    readingOf: () => null,
    // The vehicles are the session's, and a plane holds nothing in the world: its forces are
    // handed frame by frame.
    dispose: () => undefined,
  }
}

/** The machine the avatar is, as the mode plays it: its vehicle, or its aeroplane's flight model. */
function avatarMachine(
  actor: ActorOf<'mesh'>,
  body: Mesh,
  driven: boolean,
  car: Car | null,
): Machine | null {
  if (driven) return car ? { kind: 'vehicle', car } : null
  const frame = actor.aircraft
  return frame
    ? { kind: 'aircraft', plane: createAircraft(body, { ...AIRCRAFT_DEFAULTS, ...frame }) }
    : null
}

/**
 * ADS's arm camera with `orientation: subject`: the pivot `height` above the avatar, the camera
 * `distance` back along the avatar's nose (its yaw and pitch; a fixed `pitch` overrides the latter),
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
