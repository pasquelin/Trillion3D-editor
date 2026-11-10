import type { PlayerHandle, Vec3 } from '@game'
import type { Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { isOnFoot, type ActorOf, type Level, type PlayCamera } from '@/model/level'
import { isMesh, isUnder } from './actors'
import type { WalkerReading } from './animation/modelAnimator'
import { createArmProbe, follow } from './armProbe'
import { createCharacterKeys } from './characterKeys'
import { DEG } from '@shared/vec3'
import { distanceToBody } from './components'
import type { GameInput } from './input'
import type { Intents } from './intents'
import { applyLens, cameraFor, lensOf } from './lens'
import { pawnRig } from './pawnRig'
import { startOverNothing } from '@/model/playerGround'
import { playerStartOf } from '@/model/playerStart'
import type { PlayedLevel } from './gameSettings'

/**
 * Who looks at the game. In vehicle and aircraft modes, the pawn the settings name, driven or
 * flown (`pawnRig.ts`). Else a Player Start makes a character (the engine's body that walks and
 * jumps) standing on it, seen as `settings.player.mode` says; without one the camera of the main
 * Camera actor shows the level, following it as scripts move it; without a camera, the editor's
 * view with orbit controls.
 */
export type PlayerRig = {
  readonly handle: PlayerHandle
  /** The character's feet, in the world; null without a character. */
  feet(): Vec3 | null
  readonly height: number
  /** Metres from a world point to the character's body, or to the camera without one. */
  distanceTo(point: Vec3): number
  /** Before the scripts: a body seen from outside walks here (first person walks on its own). */
  move(dt: number): void
  /** Once a frame, after the scripts: the body's look and the camera follow it, a fall respawns. */
  step(dt: number): void
  /** What the body is doing, for the animation graph of a model hung under the Player Start. */
  readingOf(object: Object3D): WalkerReading | null
  /** The game stops: what the rig added to the world and the input goes. */
  dispose(): void
}

/** What a rig reads besides the level: the control map's actions and what scripts ask. */
export type RigControls = {
  input: GameInput
  intents: Intents
  warn(text: string): void
  /** What the game log says without it being wrong: a fall past Kill Z. */
  info(text: string): void
}

/** Starting a hair above the floor keeps the capsule from being born inside it. */
const LIFT = 0.02

/** ADS's SpringArm defaults (`componentDefaults.ts`): four metres back from a pivot 1.6 m up. */
export const THIRD_PERSON: PlayCamera = { distance: 4, height: 1.6 }

/** Degrees the top-down camera looks down when the level sets no pitch. */
export const TOP_DOWN_PITCH = -60

export function createPlayerRig(
  engine: Engine,
  world: World,
  level: PlayedLevel,
  objectOf: (id: string) => Object3D | null,
  controls: RigControls,
): PlayerRig {
  const { mode, pawn } = level.settings.player
  const cameras = level.actors.filter(
    (actor): actor is ActorOf<'camera'> => actor.kind === 'camera',
  )
  const shot = cameras.find(camera => camera.main) ?? cameras[0]
  if (!isOnFoot(mode)) {
    const actor = level.actors.find(one => one.name === pawn)
    const body = actor ? objectOf(actor.id) : null
    const rig =
      actor && body && isMesh(body)
        ? pawnRig(engine, world, level, { actor, body }, controls, shot?.fov ?? null)
        : null
    // A chase camera keeps its perspective; the shot lends it its near, far and zoom.
    if (rig && shot) applyLens(world.camera, { ...lensOf(shot), projection: 'perspective' })
    if (rig) return rig
    if (!actor) controls.warn(`${mode} mode: the scene has no actor named "${pawn ?? ''}" to play`)
  }
  const start = playerStartOf(level)
  if (start) {
    if (startOverNothing(level))
      controls.warn(
        `Player Start "${start.name}" stands over nothing the physics holds: the character falls to the fall height (${level.settings.killZ} m) and starts again. Give the floor under it a body (Details > Physics > Simulation: Fixed).`,
      )
    return characterRig(engine, world, level, objectOf(start.id), start, controls)
  }
  world.controls.autoUpdate = true
  const followed = shot ? objectOf(shot.id) : null
  if (shot && followed) {
    // The camera actor IS the view here: its projection and optics are the game's.
    world.camera = cameraFor(engine, world.camera, lensOf(shot))
    return cameraRig(engine, world, followed, shot.fov)
  }
  return orbitRig(world, level)
}

/** A quaternion turning −Z, the way a camera looks. */
function lookOf(q: { x: number; y: number; z: number; w: number }): Vec3 {
  const { x, y, z, w } = q
  return [-2 * (x * z + w * y), -2 * (y * z - w * x), -(1 - 2 * (x * x + y * y))]
}

function characterRig(
  engine: Engine,
  world: World,
  level: PlayedLevel,
  marker: Object3D | null,
  start: ActorOf<'playerStart'>,
  { input, intents, info }: RigControls,
): PlayerRig {
  const { camera } = world
  const controls = world.controls
  const player = level.settings.player
  const { mode } = player
  const outside = mode === 'thirdPerson' || mode === 'topDown'
  controls.kind = 'character'
  // Seen from outside, the rig steps the body itself: the camera it draws through is not the eye.
  controls.autoUpdate = !outside
  controls.walkSpeed = player.walkSpeed
  controls.jumpSpeed = player.jumpSpeed
  controls.jumpMaxCount = player.jumps
  if (player.eyeHeight !== undefined) controls.eyeHeight = player.eyeHeight
  if (player.capsuleHeight !== undefined) controls.capsuleHeight = player.capsuleHeight
  if (player.capsuleRadius !== undefined) controls.capsuleRadius = player.capsuleRadius
  if (player.stepHeight !== undefined) controls.stepHeight = player.stepHeight
  if (player.maxSlope !== undefined) controls.maxSlope = player.maxSlope * DEG
  if (player.airControl !== undefined) controls.airControl = player.airControl

  const scratch = engine.math.vector3()
  marker?.updateWorldMatrix(true, false)
  const origin = marker ? marker.getWorldPosition(scratch) : null
  const home: Vec3 = origin ? [origin.x, origin.y, origin.z] : [...start.transform.position]
  const homeYaw = start.transform.rotation[1] * DEG

  // The eye the controls step: the camera itself in first person, a pose kept aside otherwise.
  const eye = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 }
  const keepEye = () => {
    eye.x = camera.position.x
    eye.y = camera.position.y
    eye.z = camera.position.z
    eye.qx = camera.quaternion.x
    eye.qy = camera.quaternion.y
    eye.qz = camera.quaternion.z
    eye.qw = camera.quaternion.w
  }
  const restoreEye = () => {
    camera.position.set(eye.x, eye.y, eye.z)
    camera.quaternion.set(eye.qx, eye.qy, eye.qz, eye.qw)
    camera.updateMatrixWorld()
  }

  // Moving the eye moves (teleports) the body, at rest.
  const setFeet = (x: number, y: number, z: number) => {
    if (outside) {
      eye.x = x
      eye.y = y + controls.eyeHeight
      eye.z = z
      restoreEye()
      return
    }
    camera.position.set(x, y + controls.eyeHeight, z)
    camera.updateMatrixWorld()
  }
  const respawn = () => {
    const [x, y, z] = home
    camera.rotation.set(0, homeYaw, 0)
    camera.updateMatrixWorld()
    keepEye()
    setFeet(x, y + LIFT, z)
    facing = homeYaw
  }
  const feet = (): Vec3 =>
    outside
      ? [eye.x, eye.y - controls.eyeHeight, eye.z]
      : [camera.position.x, camera.position.y - controls.eyeHeight, camera.position.z]

  let facing = homeYaw
  const turnSpeed = (player.turnSpeed ?? 0) * DEG
  const lookYaw = () => {
    const [fx, , fz] = lookOf({ x: eye.qx, y: eye.qy, z: eye.qz, w: eye.qw })
    return Math.atan2(-fx, -fz)
  }
  const face = (dt: number) => {
    if (turnSpeed <= 0) return
    const { x: vx, z: vz } = controls.velocity
    const heading =
      mode === 'firstPerson' ? lookYaw() : Math.hypot(vx, vz) > 0.05 ? Math.atan2(-vx, -vz) : facing
    const short = Math.atan2(Math.sin(heading - facing), Math.cos(heading - facing))
    const step = turnSpeed * dt
    facing += Math.max(-step, Math.min(step, short))
  }

  // The Player Start's children are the body's look: they stand on its feet, turned its way.
  const placeBody = () => {
    if (!marker) return
    const [x, y, z] = feet()
    scratch.set(x, y, z)
    marker.parent?.updateWorldMatrix(true, false)
    marker.parent?.worldToLocal(scratch)
    marker.position.copy(scratch)
    marker.rotation.set(0, facing, 0)
    marker.updateMatrixWorld(true)
  }

  // Third person and top down: the camera on an arm off the body (ADS `SpringArm`, `playView`).
  const arm = {
    ...(mode === 'thirdPerson' ? THIRD_PERSON : { distance: 0, height: 0 }),
    ...player.camera,
  }
  const pivot = { x: 0, y: 0, z: 0, ready: false }
  const probe =
    mode === 'thirdPerson' && arm.collision !== false ? createArmProbe(engine, world, marker) : null
  const view = (dt: number) => {
    const [x, y, z] = feet()
    const smoothing = follow(arm.lag ?? 0, dt)
    if (!pivot.ready) Object.assign(pivot, { x, y: y + arm.height, z, ready: true })
    pivot.x += (x - pivot.x) * smoothing
    pivot.y += (y + arm.height - pivot.y) * smoothing
    pivot.z += (z - pivot.z) * smoothing
    if (mode === 'topDown') {
      const pitch = (arm.pitch ?? TOP_DOWN_PITCH) * DEG
      const [s, c] = [Math.sin(pitch / 2), Math.cos(pitch / 2)]
      camera.quaternion.set(s, 0, 0, c)
    } else camera.quaternion.set(eye.qx, eye.qy, eye.qz, eye.qw)
    const [fx, fy, fz] = lookOf(camera.quaternion)
    const reach = probe ? probe.reach(arm.distance, dt) : arm.distance
    camera.position.set(pivot.x - fx * reach, pivot.y - fy * reach, pivot.z - fz * reach)
    camera.updateMatrixWorld()
    probe?.ask([pivot.x, pivot.y, pivot.z], [-fx, -fy, -fz], arm.distance)
  }

  // The engine's character hears the keys the control map's `move` and `jump` say, a script's
  // `walk` and `jump` replacing or adding to them (`characterKeys.ts`).
  const keys = createCharacterKeys(input, typeof window === 'undefined' ? null : window)
  const steer = () => {
    const walk = intents.walkOf(start.id) ?? input.actions.axis2('move')
    keys.hold(walk, input.actions.button('jump') || intents.jumped(start.id))
  }

  respawn()
  placeBody()

  return {
    handle: {
      exists: true,
      getPosition: feet,
      setPosition: setFeet,
      respawn,
    },
    feet,
    get height() {
      return controls.capsuleHeight
    },
    distanceTo: point => distanceToBody(point, feet(), controls.capsuleHeight),
    move(dt) {
      if (!outside) return
      restoreEye()
      controls.update(dt)
      keepEye()
    },
    step(dt) {
      if (feet()[1] < level.settings.killZ) {
        info(
          `The player fell below the fall height (${level.settings.killZ} m): back at "${start.name}"`,
        )
        respawn()
      }
      if (!outside) keepEye()
      face(dt)
      placeBody()
      if (outside) view(dt)
      steer()
    },
    readingOf(object) {
      if (!marker || !isUnder(object, marker)) return null
      const { x: vx, y: vy, z: vz } = controls.velocity
      const cos = Math.cos(facing)
      const sin = Math.sin(facing)
      return {
        speed: Math.hypot(vx, vz),
        forward: -(vz * cos + vx * sin),
        strafe: vx * cos - vz * sin,
        grounded: controls.onGround,
        verticalSpeed: vy,
        facing,
      }
    },
    dispose: () => keys.dispose(),
  }
}

function cameraRig(engine: Engine, world: World, followed: Object3D, fov: number): PlayerRig {
  const { camera } = world
  world.controls.kind = 'none'
  camera.fov = fov
  const position = engine.math.vector3()
  const turn = engine.math.quaternion()
  const follow = () => {
    followed.updateWorldMatrix(true, false)
    camera.position.copy(followed.getWorldPosition(position))
    camera.quaternion.copy(followed.getWorldQuaternion(turn))
    camera.updateMatrixWorld()
  }
  follow()
  return viewRig(world, follow)
}

function orbitRig(world: World, level: Level): PlayerRig {
  const { position, target } = level.editorCamera ?? { position: [6, 5, 8], target: [0, 0.5, 0] }
  world.controls.kind = 'orbit'
  world.camera.position.set(...position)
  world.controls.target.set(...target)
  world.camera.lookAt(...target)
  world.controls.update()
  return viewRig(world, () => undefined)
}

/** A game with no character: the player is the camera, which a script may still move. */
function viewRig(world: World, step: () => void): PlayerRig {
  const { camera } = world
  const at = (): Vec3 => [camera.position.x, camera.position.y, camera.position.z]
  return {
    handle: {
      exists: false,
      getPosition: at,
      setPosition: (x, y, z) => void camera.position.set(x, y, z),
      respawn: () => undefined,
    },
    feet: () => null,
    height: 0,
    distanceTo: point =>
      Math.hypot(
        point[0] - camera.position.x,
        point[1] - camera.position.y,
        point[2] - camera.position.z,
      ),
    move: () => undefined,
    step,
    readingOf: () => null,
    dispose: () => undefined,
  }
}
