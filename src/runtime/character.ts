import type { PlayerHandle, Vec3 } from '@game'
import type { Camera, CharacterControlInput, Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import {
  isOnFoot,
  SEATED_ARM_FIELDS,
  type Actor,
  type ActorOf,
  type CharacterFields,
  type Level,
  type PlayerMode,
} from '@/model/level'
import { isUnder } from './actors'
import { isMesh } from './meshes'
import type { WalkerReading } from './animation/modelAnimator'
import { messageOf } from '@shared/guards'
import { DEG } from '@shared/vec3'
import { distanceToBody } from './components'
import { createHeadMount } from './headMount'
import type { GameInput } from './input'
import type { Intents } from './intents'
import { trackActorFocus } from './cameraFocus'
import { applyLens, cineFor, isCine, lensOf } from './lens'
import { lookOf, avatarRig } from './avatarRig'
import type { Car } from './vehicle'
import { startOverNothing } from '@/model/playerGround'
import { subtreeIds } from '@/model/hierarchy'
import { fieldsWhere } from '@shared/collections'
import { PART_TAKES, withoutParts } from '@/model/avatarParts'
import { spawnedAvatarOf } from '@/model/avatar'
import { playerCameraOf, playerStartOf } from '@/model/playerStart'
import type { PlayedLevel } from './gameSettings'

/**
 * Who looks at the game. In vehicle and aircraft modes, the avatar the settings name, driven or
 * flown (`avatarRig.ts`). Else a Player Start makes a character (the engine's body that walks and
 * jumps) standing on it, seen as `settings.player.mode` says; without one the camera of the main
 * Camera actor shows the level, following it as scripts move it; without a camera, the editor's
 * view with orbit controls.
 */
export type PlayerRig = {
  readonly handle: PlayerHandle
  /** The object the player is, which the game actually runs now (a vehicle or flown avatar, the
   *  Player Start the character walks under); null with no body. Sounds pass it by. */
  readonly avatar: Object3D | null
  /** The character's feet, in the world; null without a character. */
  feet(): Vec3 | null
  readonly height: number
  /** Metres from a world point to the character's body, or to the camera without one. */
  distanceTo(point: Vec3): number
  /** Once a frame, before the scripts: a camera the rig stands itself steps the body here. */
  move?(dt: number): void
  /** Once a frame, after the scripts: the body's look follows it, a fall respawns. */
  step(dt: number): void
  /** Once a frame, after the animation: the jump it was told is forgotten. */
  posed?(): void
  /**
   * A sequence moves the avatar (true), or has let it go (false): while held, the body — a
   * character's capsule, a vehicle's — stands where the sequence puts the avatar, at rest, the
   * camera following it, and nothing else moves it; let go, it goes on from there.
   */
  hold?(held: boolean): void
  /**
   * The world's camera changed: a sequence's cut lent it another, or gave the game's back. The
   * engine's controller steps the world's camera, and stepped on a cut camera — put back at its
   * actor each frame — it would take that for a move of the body (docs/fr/ecarts-moteur.md): it
   * is stepped only while the game's own camera is on air, and goes on from where it stood.
   */
  viewed?(): void
  /**
   * A blend on air reads `camera` beneath its shot (`sharedView`), or none does (null). While it
   * reads the game's own camera, a character's rig steps the controller on it as if it were on
   * air, so the blend leaves from, and comes back to, a camera that follows the player; an orbit
   * rests (`orbitRig`).
   */
  underBlend?(camera: Camera | null): void
  /** What the body is doing, for the animation graph of a model hung under the Player Start. */
  readingOf(object: Object3D): WalkerReading | null
  /** The game stops: what the rig added to the world and the input goes. */
  dispose(): void
}

/** What a rig reads besides the level: the control map's actions and what scripts ask. */
export type RigControls = {
  /** The player's: at rest while a sequence player locks the controls (`lockableActions`). */
  input: Pick<GameInput, 'actions'>
  intents: Intents
  warn(text: string): void
  /** What the game log says without it being wrong: a fall past Kill Z. */
  info(text: string): void
  /** The scene's vehicles, the session's (`vehicle.ts`): the avatar the vehicle mode drives. */
  vehicles: { of(id: string): Car | null }
}

/** Starting a hair above the floor keeps the capsule from being born inside it. */
const LIFT = 0.02

const TOP_DOWN_PITCH = -60 * DEG
const TOP_DOWN_REACH = 12

/**
 * Where the camera stands at the start of play, in the Player Start's frame (x to its right, y up
 * from its feet, z behind it), when the start holds no camera actor: in third person four metres
 * behind and 1.6 m up (ADS's `SpringArm`), top down twelve metres back along a look 60° down from
 * that height; through the eyes, the eye. The editor's arm aid draws the same (`rigAids.ts`).
 */
export function defaultSeatOf(mode: PlayerMode): Vec3 | null {
  if (mode === 'thirdPerson') return [0, 1.6, 4]
  if (mode !== 'topDown') return null
  return [
    0,
    1.6 - Math.sin(TOP_DOWN_PITCH) * TOP_DOWN_REACH,
    Math.cos(TOP_DOWN_PITCH) * TOP_DOWN_REACH,
  ]
}

/**
 * The engine's arm camera (`world.controls.arm…`) that stands the camera where its seat says at
 * the start of play, the look level and the start's way, hanging at `pivot` (both in the start's
 * frame). Third person: the arm reaches back from the pivot as far as the seat stands behind it,
 * its end raised and shifted by the rest (the socket offset), and turns with
 * the look. Top down: the arm runs from the pivot to the seat, held at that tilt, the look turning
 * it about the vertical alone.
 */
export function armOfSeat(
  mode: PlayerMode,
  seat: Vec3,
  pivot: Vec3,
): { armLength: number; armOffset: Vec3; armPitch: number | null } {
  const [x, y, z] = [seat[0] - pivot[0], seat[1] - pivot[1], seat[2] - pivot[2]]
  if (mode === 'topDown')
    return { armLength: Math.hypot(y, z), armOffset: [x, 0, 0], armPitch: -Math.atan2(y, z) }
  return { armLength: Math.max(0, z), armOffset: [x, y, 0], armPitch: null }
}

/**
 * The character's fields a scene and its project set, written on the engine's controls, each only
 * where the controls hold a setting of that name and kind — the engine checks no name, so a field
 * it has not is never written, one it refuses said —; answers how to give back what was there.
 * What the rig writes itself (`RIG_OWN`) is skipped.
 */
function writeCharacter(
  controls: World['controls'],
  fields: CharacterFields,
  warn: (text: string) => void,
): () => void {
  const before: [string, unknown][] = []
  for (const [field, value] of Object.entries(fields)) {
    if (RIG_OWN.has(field) || !(field in controls)) continue
    const held: unknown = Reflect.get(controls, field)
    // A field held as null is the engine's default: the controls hold it already, the last
    // scene's rig having given back what it wrote.
    // A text or a point only for the arm's own fields (its channel, its target's offset): never
    // a controller's own text (`kind`).
    const armOwn = PART_TAKES.armCamera(field)
    const fits =
      (typeof value === 'number' && (typeof held === 'number' || held === null)) ||
      (typeof value === 'boolean' && typeof held === 'boolean') ||
      (armOwn && typeof value === 'string' && typeof held === 'string') ||
      (armOwn && Array.isArray(value) && Array.isArray(held))
    if (!fits) continue
    try {
      Reflect.set(controls, field, value)
      before.push([field, held])
    } catch (error) {
      warn(`${field}: ${messageOf(error)}`)
    }
  }
  return () => {
    for (const [field, held] of before.reverse()) Reflect.set(controls, field, held)
  }
}

/**
 * What an avatar's parts set: the character fields they hold, whether its arm tilts, and where the
 * arm's origin stands in the start's frame (null with no arm camera): the point it swings about.
 */
type Parts = { fields: CharacterFields; tilts: boolean; pivot: Vec3 | null }

/**
 * The parts of the avatar under a start (`under`, its subtree): the arm camera its camera `own`
 * hangs from, giving the arm's fields (`PART_TAKES`), and its capsule, giving the body's size.
 */
function partsOf(
  level: PlayedLevel,
  under: ReadonlySet<string>,
  own: Actor | undefined,
  /** Where an actor stands in the start's frame, as the view built it. */
  placeOf: (id: string) => Vec3 | null,
): Parts {
  const arm = own?.parentId ? level.actors.find(actor => actor.id === own.parentId) : undefined
  const capsule = level.actors.find(actor => actor.kind === 'bodyCapsule' && under.has(actor.id))
  const onArm = arm?.kind === 'armCamera'
  return {
    fields: {
      ...(capsule?.kind === 'bodyCapsule' &&
        fieldsWhere(capsule.character ?? {}, PART_TAKES.bodyCapsule)),
      ...(onArm && fieldsWhere(arm.character ?? {}, PART_TAKES.armCamera)),
    },
    tilts: !onArm || arm.character?.armInheritPitch !== false,
    pivot: onArm ? placeOf(arm.id) : null,
  }
}

/**
 * What the rig writes itself, whatever the character's fields say: the arm where it and its camera
 * stand (`SEATED_ARM_FIELDS`), and whether it tilts with the look — a held tilt (`armOfSeat`),
 * never the engine's level one, nor a camera seated at the eyes.
 */
const RIG_OWN = new Set([...SEATED_ARM_FIELDS, 'armInheritPitch', 'enabled', 'autoUpdate'])

export function createPlayerRig(
  engine: Engine,
  world: World,
  level: PlayedLevel,
  objectOf: (id: string) => Object3D | null,
  controls: RigControls,
): PlayerRig {
  const { mode, avatar } = level.settings.player
  const cameras = level.actors.filter(
    (actor): actor is ActorOf<'camera'> => actor.kind === 'camera',
  )
  const shot = cameras.find(camera => camera.main) ?? cameras[0]
  /** The world's own camera, the game's where no camera actor with a lens lends it its own. */
  const gameCamera = world.camera
  /**
   * A camera actor's optics on the game's camera, which a walker or a chase keeps perspective, and
   * its focus: with a lens, the game's camera is that lens's film camera, which the rig made next
   * moves as it would the world's (`world.camera`, its controls following it).
   */
  const lendLens = (actor: ActorOf<'camera'>, perspective = true) => {
    const camera = isCine(actor) ? cineFor(actor) : gameCamera
    if (world.camera !== camera) world.camera = camera
    const lens = lensOf(actor)
    applyLens(camera, perspective ? { ...lens, projection: 'perspective' } : lens)
    trackActorFocus(camera, actor, objectOf)
  }
  if (!isOnFoot(mode)) {
    const actor = level.actors.find(one => one.name === avatar)
    const body = actor ? objectOf(actor.id) : null
    if (actor && body && isMesh(body)) {
      // A chase camera keeps its perspective; the shot lends it its field, near, far and zoom —
      // once the avatar plays: one that cannot leaves the lens to the rig that plays instead.
      const lend = shot ? () => lendLens(shot) : undefined
      const rig = avatarRig(engine, world, level, { actor, body }, controls, lend)
      if (rig) return rig
    }
    if (!actor)
      controls.warn(`${mode} mode: the scene has no actor named "${avatar ?? ''}" to play`)
  }
  const start = playerStartOf(level)
  if (start) {
    if (startOverNothing(level))
      controls.warn(
        `Player Start "${start.name}" stands over nothing the physics holds: the character falls to the fall height (${level.settings.killZ} m) and starts again. Give the floor under it a body (Details > Physics > Simulation: Fixed).`,
      )
    // The body under the start, whose head a seated camera hangs from.
    const under = new Set(subtreeIds(level, start.id))
    // The player's own camera, under its start, else the scene's: its optics are the game's.
    const own = playerCameraOf(level, under)
    const lens = own ?? shot
    if (lens) lendLens(lens)
    const marker = objectOf(start.id)
    const seat = seatOf(engine, marker, own ? objectOf(own.id) : null)
    const body = level.actors.flatMap(actor => {
      const group = actor.kind === 'model' && under.has(actor.id) ? objectOf(actor.id) : null
      return group ? [group] : []
    })
    const parts = partsOf(level, under, own, id => seatOf(engine, marker, objectOf(id)))
    return characterRig(engine, world, level, marker, start, controls, { seat, body, parts })
  }
  world.controls.autoUpdate = true
  const followed = shot ? objectOf(shot.id) : null
  if (shot && followed) {
    // The camera actor IS the view here: its projection, optics and focus are the game's.
    lendLens(shot, false)
    return cameraRig(engine, world, followed)
  }
  return orbitRig(world, level)
}

/**
 * Where the camera actor stands in the Player Start's frame — x to its right, y up from its feet,
 * z behind it — as the scene placed it; null without one.
 */
function seatOf(engine: Engine, marker: Object3D | null, camera: Object3D | null): Vec3 | null {
  if (!marker || !camera) return null
  marker.updateWorldMatrix(true, true)
  const at = camera.getWorldPosition(engine.math.vector3())
  marker.worldToLocal(at)
  return [at.x, at.y, at.z]
}

/**
 * The camera through the eyes, where its camera actor sits on the body (`seat`, in the Player
 * Start's frame): the eye moved by the seat's offset from it, turned by the body's yaw alone — as
 * a camera placed on a character turns with it, never with the look's pitch, so looking down does
 * not swing it into the head. The engine's own arm offset turns with the pitch too
 * (docs/fr/ecarts-moteur.md).
 */
export function seatedEye(eye: Vec3, yaw: number, seat: Vec3, eyeHeight: number): Vec3 {
  const [x, y, z] = seat
  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  return [eye[0] + x * cos + z * sin, eye[1] + y - eyeHeight, eye[2] - x * sin + z * cos]
}

/** How far from the eye a seated camera is still the face's, carried by the head's motion. */
const HEAD_REACH = 0.5

/**
 * Whether a camera seen through the eyes sits before them (`seat`, in the Player Start's frame):
 * within the head's reach of the eye, it is the eye, hung from the head — a stride's sway, a nod.
 * One farther off stands on a boom, swinging about the eye: hung from the head, the head's least
 * turn would swing it the length of that boom.
 */
export const beforeTheEyes = ([x, y, z]: Vec3, eyeHeight: number): boolean =>
  Math.hypot(x, y - eyeHeight, z) <= HEAD_REACH

function characterRig(
  engine: Engine,
  world: World,
  level: PlayedLevel,
  marker: Object3D | null,
  start: ActorOf<'playerStart'>,
  { input, intents, info, warn }: RigControls,
  /** Where its camera actor sits on the body, null with none; the body whose head a camera
   *  seated through the eyes hangs from; and the avatar's parts (`partsOf`). */
  { seat: placed, body, parts }: { seat: Vec3 | null; body: readonly Object3D[]; parts: Parts },
): PlayerRig {
  const { camera } = world
  const controls = world.controls
  const player = level.settings.player
  const { mode } = player
  controls.kind = 'character'
  // The game mode's moves, and the body's size and the arm's ways from the avatar's own parts.
  const giveBack = writeCharacter(
    controls,
    { ...withoutParts(player.character), ...parts.fields },
    warn,
  )
  // Through the eyes the camera stands at its actor's place when it sits before them, else the
  // eye. Any other camera is on the engine's arm, reaching where its actor stands — a camera
  // placed back on a body seen through the eyes is still a boom's —, else where the mode's
  // default stands it.
  const eyes = mode === 'firstPerson' && placed && beforeTheEyes(placed, controls.eyeHeight)
  const seated = eyes ? { seat: placed, body } : null
  const outside = placed ?? defaultSeatOf(mode)
  // An arm told not to tilt with the look holds the tilt its camera stands at, as a top-down one.
  const boom = mode === 'topDown' || !parts.tilts ? 'topDown' : 'thirdPerson'
  const armBefore = {
    armLength: controls.armLength,
    armOffset: controls.armOffset,
    armPitch: controls.armPitch,
    armPivot: controls.armPivot,
  }
  // The arm hangs where its arm camera stands (`armPivot`, in the body's frame), turning about
  // where it is placed; with none, or through the eyes, from the eye.
  const hung = seated ? null : parts.pivot
  controls.armPivot = hung
  const pivot: Vec3 = hung ?? [0, controls.eyeHeight, 0]
  const arm = !seated && outside ? armOfSeat(boom, outside, pivot) : null
  Object.assign(controls, arm ?? { armLength: 0, armOffset: [0, 0, 0], armPitch: null })
  // The engine steps the body, the head and the arm in its frame, before the game's; a camera
  // seated off the eye is the rig's to step (`move`): the engine takes a camera it did not put
  // for a teleport. Neither steps it while a cut camera is on air (`viewed`); the rig steps it under
  // a blend that reads it (`move`, `underBlend`).
  const autoBefore = controls.autoUpdate
  const engineSteps = seated === null
  controls.autoUpdate = engineSteps
  /** Whether the game's own camera is on air: no cut camera of a sequence lent the view. */
  const onAir = () => world.camera === camera
  /** Whether a blend on air reads the game's camera (`underBlend`): stepped as if it were on air. */
  let blended = false
  /** Whether the controller steps the game's camera: on air, or read by a blend. */
  const stepped = () => onAir() || blended

  const scratch = engine.math.vector3()
  marker?.updateWorldMatrix(true, false)
  const origin = marker ? marker.getWorldPosition(scratch) : null
  const home: Vec3 = origin ? [origin.x, origin.y, origin.z] : [...start.transform.position]
  const homeYaw = start.transform.rotation[1] * DEG

  // The eye the engine stepped, kept while the camera stands at the seat, hung from the head.
  const eye = engine.math.vector3()
  const mount = seated ? createHeadMount(engine, seated.body) : null
  const stand = () => {
    if (!seated || !mount) return
    const [x, y, z] = mount(
      seatedEye(
        [eye.x, eye.y, eye.z],
        lookOf(camera.quaternion).yaw,
        seated.seat,
        controls.eyeHeight,
      ),
    )
    camera.position.set(x, y, z)
    camera.updateMatrixWorld()
  }

  // The controls read where the last update drew the feet: a teleport shows at the next one. One
  // record, written again at each: a sequence that holds the avatar moves it every frame.
  const moved = { waiting: false, to: engine.math.vector3(), from: engine.math.vector3() }
  const feet = (): Vec3 => {
    const { x, y, z } = controls.feet
    const { to, from } = moved
    if (moved.waiting && from.x === x && from.y === y && from.z === z) return [to.x, to.y, to.z]
    moved.waiting = false
    return [x, y, z]
  }
  /** A teleport asked again, to where it was asked: it lands at the next update. */
  const landAgain = () => setFeet(moved.to.x, moved.to.y, moved.to.z)
  // The camera moved by the game takes the body's eye there, at rest (`characterControls`).
  const setFeet = (x: number, y: number, z: number) => {
    // Where the controls drew the feet last, a teleport still waiting or not: the next update
    // moves them off it, and only then do they answer for the body again.
    const { x: fx, y: fy, z: fz } = controls.feet
    camera.position.set(x, y + controls.eyeHeight, z)
    camera.updateMatrixWorld()
    eye.copy(camera.position)
    stand()
    moved.waiting = true
    moved.from.set(fx, fy, fz)
    moved.to.set(x, y, z)
  }
  const respawn = () => {
    const [x, y, z] = home
    // A turn of the camera by the game turns the head.
    camera.rotation.set(0, homeYaw, 0)
    setFeet(x, y + LIFT, z)
    facing = homeYaw
  }

  let facing = homeYaw
  const turnSpeed = (player.turnSpeed ?? 0) * DEG
  const face = (dt: number) => {
    if (turnSpeed <= 0) return
    const yaw = lookOf(camera.quaternion).yaw
    const heading = mode === 'firstPerson' ? yaw : headingOf(given, yaw, facing)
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

  // The engine's character walks what the game hands it in place of its keys: the control map's
  // `move` and `jump` — a keyboard, a gamepad, a rebinding — or a script's `walk` and `jump`.
  const given: CharacterControlInput = {}
  controls.input = given
  // A script walks the avatar it is on, spawned at the start (`avatar.ts`), or the start itself.
  const pilot = spawnedAvatarOf(level, start.id)?.id ?? start.id
  const steer = () => {
    const walk = intents.walkOf(pilot) ?? input.actions.axis2('move')
    given.right = walk.x
    given.forward = -walk.y
    given.jump = input.actions.button('jump') || intents.jumped(pilot)
  }

  // The engine says when the body leaves the ground on a jump: a platform rising under it, or a
  // ledge walked off, is no jump. Told to the animation once, then forgotten.
  let jumped = false
  controls.onJump = () => (jumped = true)

  /**
   * The controller stepped `dt` on the game's camera — the eye, for one seated through the eyes,
   * then the camera at the seat again. A blend on air reading it is taken off the time of the step —
   * the engine's controller steps the camera the world shows (docs/fr/ecarts-moteur.md) — and put
   * back after, where the view's blend poses it. Put back on air, the game's camera takes the pose
   * the controller wrote last: a teleport asked meanwhile is asked again to land.
   */
  const stepOwn = (dt: number) => {
    stepping = dt
    onWorld(world, camera, stepOnWorld)
  }
  /** The seconds the step takes, kept for it: the step is made once, as it runs every frame. */
  let stepping = 0
  function stepOnWorld(lent: boolean) {
    if (lent && !seated && moved.waiting) landAgain()
    if (seated) camera.position.copy(eye)
    controls.update(stepping)
    if (seated) {
      eye.copy(camera.position)
      stand()
    }
  }

  /** Whether a sequence moves the avatar (`hold`): it writes the Player Start, the body follows. */
  let held = false
  /** Whether the next step takes the body to the Player Start: while held, and once after it. */
  let following = false
  // The body where the sequence put the Player Start, facing its way, at rest, walked by nothing:
  // the camera follows it as it follows the body. Moved through the camera, which the controller
  // would draw at the eye until its next update: stepped at once, it stands on its arm
  // (docs/fr/ecarts-moteur.md) — under a cut, once the game's camera is on air again or a blend
  // reads it (`viewed`, `underBlend`). A camera seated through the eyes stands at its seat already.
  const follow = () => {
    if (!marker) return
    marker.updateWorldMatrix(true, false)
    const { x, y, z } = marker.getWorldPosition(scratch)
    facing = lookOf(marker.quaternion).yaw
    given.right = given.forward = 0
    given.jump = false
    setFeet(x, y, z)
    if (!seated && stepped()) stepOwn(0)
  }

  respawn()
  placeBody()

  return {
    avatar: marker,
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
      // On air, the engine steps a camera off the eyes itself.
      if (stepped() && (seated || !onAir())) stepOwn(dt)
    },
    step(dt) {
      // The step after the sequence lets go is its last frame's: the body is taken there too.
      if (following) {
        following = held
        follow()
        return
      }
      if (feet()[1] < level.settings.killZ) {
        info(
          `The player fell below the fall height (${level.settings.killZ} m): back at "${start.name}"`,
        )
        respawn()
      }
      face(dt)
      placeBody()
      steer()
    },
    posed() {
      jumped = false
    },
    // Paused or playing, the body follows the Player Start from the hold to its end:
    // let go, nothing is left to jump.
    hold(on) {
      held = on
      if (on) following = true
    },
    viewed() {
      const back = onAir()
      controls.autoUpdate = engineSteps && back
      // Back, the controller wrote into the game's camera the pose it left: a teleport asked
      // meanwhile, of the game's camera, is asked again to land.
      if (back && moved.waiting) landAgain()
    },
    underBlend(read) {
      blended = read === camera
    },
    readingOf(object) {
      if (!marker || !isUnder(object, marker)) return null
      // Frozen under a cut camera, the controller keeps the velocity and footing it left: the
      // body stands at rest, on the ground, until the game's camera is back or a blend reads it.
      if (!stepped())
        return {
          speed: 0,
          forward: 0,
          strafe: 0,
          grounded: true,
          verticalSpeed: 0,
          jumped: false,
          facing,
        }
      const { x: vx, y: vy, z: vz } = controls.velocity
      const cos = Math.cos(facing)
      const sin = Math.sin(facing)
      return {
        speed: Math.hypot(vx, vz),
        forward: -(vz * cos + vx * sin),
        strafe: vx * cos - vz * sin,
        grounded: controls.onGround,
        verticalSpeed: vy,
        jumped,
        facing,
      }
    },
    dispose() {
      if (controls.input === given) controls.input = null
      controls.onJump = null
      controls.autoUpdate = autoBefore
      Object.assign(controls, armBefore)
      giveBack()
    },
  }
}

function cameraRig(engine: Engine, world: World, followed: Object3D): PlayerRig {
  const { camera } = world
  world.controls.kind = 'none'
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
  const { camera } = world
  world.controls.kind = 'orbit'
  camera.position.set(...position)
  world.controls.target.set(...target)
  camera.lookAt(...target)
  world.controls.update()
  return {
    ...viewRig(world, () => undefined),
    // A cut camera on air is the controller's too, which would turn it about the target each
    // frame (docs/fr/ecarts-moteur.md): the orbit steps only the game's own camera. Nor under a
    // blend that reads it, unlike a character (`stepOwn`): handed another camera, the engine's
    // orbit is made again, its canvas listeners with it — twice a frame for the whole blend, a
    // drag in progress lost —, and it turns only while dragged: the blend leaves from, and comes
    // back to, the camera where the player left it.
    viewed: () => void (world.controls.autoUpdate = world.camera === camera),
  }
}

/**
 * `step` run with `camera` on the world, the camera on air put back after: the engine's controller
 * steps the camera the world shows (docs/fr/ecarts-moteur.md). `lent`: another was on air.
 */
function onWorld(world: World, camera: Camera, step: (lent: boolean) => void): void {
  const air = world.camera
  const lent = air !== camera
  if (lent) world.camera = camera
  try {
    step(lent)
  } finally {
    if (lent) world.camera = air
  }
}

/** A game with no character: the player is the camera, which a script may still move. */
function viewRig(world: World, step: () => void): PlayerRig {
  const { camera } = world
  const at = (): Vec3 => [camera.position.x, camera.position.y, camera.position.z]
  return {
    avatar: null,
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
    step,
    readingOf: () => null,
    dispose: () => undefined,
  }
}

/** A wish shorter than this is no wish: the body keeps its way. */
const STILL = 0.05

/**
 * The way a body seen from outside turns to (radians from −Z towards −X): the way it is asked to
 * walk — the stick or a script's walk, turned by the head's `yaw` as the engine turns it
 * (`readGivenInput`) —, never the way it goes: a person faces where they mean to go, whatever their
 * speed, not a car nor a ball. Pushed into a wall, the engine slides it along: it keeps facing the
 * wall, and a jump from there takes the ledge ahead. Asked nothing — carried, pushed, slid —, it
 * keeps its way.
 */
export function headingOf(given: CharacterControlInput, yaw: number, facing: number): number {
  const right = given.right ?? 0
  const forward = given.forward ?? 0
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  const wishX = right * cos - forward * sin + (given.wishX ?? 0)
  const wishZ = -right * sin - forward * cos + (given.wishZ ?? 0)
  return Math.hypot(wishX, wishZ) > STILL ? Math.atan2(-wishX, -wishZ) : facing
}
