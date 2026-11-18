import { fieldsWhere, withoutKey } from '@shared/collections'
import { isPlainRecord } from '@shared/guards'
import { DEG } from '@shared/vec3'
import { DEFAULT_PLAYER_MODE, focusesAtDistance, type CharacterFields, type Vec3 } from './level'
import { isPartField, PART_TAKES, partTakes, withoutParts } from './avatarParts'
import { quatOf, rotated } from './transforms'

/**
 * Scenes and projects written before the player's settings became the engine's character fields
 * (`player.character`, `engine.schema` objects=character), and scenes whose vehicle or aeroplane was
 * the player's rather than the actor's own: brought to them as they are read — raw JSON, before
 * the schema drops what it no longer names.
 */

type Raw = Record<string, unknown>

/** The record `raw` holds at `key`, else an empty one: a raw file holds what it holds. */
const recordAt = (raw: Raw, key: string): Raw => (isPlainRecord(raw[key]) ? raw[key] : {})

// The numbers below are what scenes played when they were written, kept as they were whatever the
// templates and the engine's defaults become: an old scene keeps playing as it did.

/** Each field the player held of its own, as the engine's character field it is, in its units. */
const LEGACY_FIELDS: Record<string, { field: string; scale?: number }> = {
  walkSpeed: { field: 'walkSpeed' },
  jumpSpeed: { field: 'jumpSpeed' },
  jumps: { field: 'jumpMaxCount' },
  eyeHeight: { field: 'eyeHeight' },
  capsuleHeight: { field: 'capsuleHeight' },
  capsuleRadius: { field: 'capsuleRadius' },
  stepHeight: { field: 'stepHeight' },
  airControl: { field: 'airControl' },
  // Degrees then, the engine's radians now.
  maxSlope: { field: 'maxSlope', scale: DEG },
  minPitch: { field: 'minPitch', scale: DEG },
  maxPitch: { field: 'maxPitch', scale: DEG },
}

/**
 * A player (a scene's `settings.player`, a project's `game.player`, a patch of either) with the
 * fields it held of its own moved into `character`; a field given null stays null there, the
 * patch's « back to the default ». What it holds already in `character` wins.
 */
export function upgradedPlayer(player: unknown): unknown {
  if (!isPlainRecord(player)) return player
  const character: Raw = {}
  const rest: Raw = {}
  for (const [key, value] of Object.entries(player)) {
    const legacy = LEGACY_FIELDS[key]
    if (!legacy) rest[key] = value
    else if (value === null) character[legacy.field] = null
    else if (typeof value === 'number') character[legacy.field] = value * (legacy.scale ?? 1)
  }
  const own = recordAt(player, 'character')
  const merged = { ...character, ...own }
  return Object.keys(merged).length > 0 ? { ...rest, character: merged } : rest
}

/** How every scene moved before game modes, the project's since (`gameMode.ts`). */
export const LEGACY_MOVES: CharacterFields = { walkSpeed: 6, jumpSpeed: 4.2, jumpMaxCount: 1 }

/** The Player Start a scene begins at, as `playerStartOf` reads it, on the raw actors. */
function startOf(actors: Raw[], label: unknown): Raw | undefined {
  const starts = actors.filter(actor => actor.kind === 'playerStart')
  const labelled = label ? starts.find(start => start.label === label) : undefined
  return labelled ?? starts[0]
}

/** One of a raw actor's transform's triples (`position`, `rotation`, `scale`), else `none`. */
function tripleOf(actor: Raw, key: string, none: number): [number, number, number] {
  const triple = isPlainRecord(actor.transform) ? actor.transform[key] : undefined
  const at = (axis: number) =>
    Array.isArray(triple) && triple.length === 3 ? Number(triple[axis]) || none : none
  return [at(0), at(1), at(2)]
}

/** `point`, in the Player Start's frame, in the frame of the first of `chain` — its parents up
 *  to the start, nearest first —: through each one's place, turn (degrees, XYZ) and size. */
function inFrameOf(chain: Raw[], point: Vec3): Vec3 {
  return chain.reduceRight((at, parent) => {
    const position = tripleOf(parent, 'position', 0)
    const [x, y, z, w] = quatOf(tripleOf(parent, 'rotation', 0))
    const scale = tripleOf(parent, 'scale', 1)
    // Turned back: by the turn's inverse, its conjugate.
    const back = rotated(
      [at[0] - position[0], at[1] - position[1], at[2] - position[2]],
      [-x, -y, -z, w],
    )
    return [back[0] / scale[0], back[1] / scale[1], back[2] / scale[2]]
  }, point)
}

/** `id`'s parents up to `start`, nearest first; null when `start` is not one of them. */
function chainTo(actors: Raw[], id: unknown, start: unknown): Raw[] | null {
  const byId = new Map(actors.map(actor => [actor.id, actor]))
  const chain: Raw[] = []
  for (let at = byId.get(byId.get(id)?.parentId); at; at = byId.get(at.parentId)) {
    if (at.id === start) return chain
    if (chain.includes(at)) return null
    chain.push(at)
  }
  return null
}

const IDENTITY = { rotation: [0, 0, 0], scale: [1, 1, 1] }

/**
 * Where the arm camera `arm` of a scene's Player Start swung, top down: `height` over its parent's
 * origin, in its parent's frame — the eye the numbers said, over the start's feet.
 */
type Eye = { arm: unknown; height: number }

/** A scene brought to version 3, and the eye its start's arm swung about at its tilt, top down. */
type OnFoot = { level: Raw; eye?: Eye }

/**
 * A scene on foot whose follow camera was numbers (`player.camera`: an arm `distance` back from a
 * pivot `height` above the feet, tilted by `pitch` top down, trailing by `lag`, kept off walls by
 * `collision`): the camera now stands where the Player Start's camera actor sits, so that actor
 * is put where the arm put the camera — made, with its arm camera, under a start that held none —
 * and the lag and the collision are the character's arm fields. A vehicle's or an aircraft's
 * chase camera keeps its numbers. Read in the mode the scene plays: its own, else its project's
 * (`projectMode`), else first person. Top down, answers too the eye the start's arm swung about
 * at its tilt (`eye`), which its camera's height does not say (`partsOf`).
 */
function seatedCamera(level: Raw, player: Raw, projectMode: string | undefined): OnFoot {
  const arm = player.camera
  const mode = player.mode ?? projectMode ?? DEFAULT_PLAYER_MODE
  if (!isPlainRecord(arm) || mode === 'vehicle' || mode === 'aircraft') return { level }
  // Through the eyes, the numbers were never read: the camera actor stays where it was put.
  if (mode === 'firstPerson') {
    const settings = { ...recordAt(level, 'settings'), player: withoutKey(player, 'camera') }
    return { level: { ...level, settings } }
  }
  const actors = Array.isArray(level.actors) ? level.actors.filter(isPlainRecord) : []
  const start = startOf(actors, player.start)
  const kept = withoutKey(player, 'camera')
  const character: Raw = { ...recordAt(player, 'character') }
  if (typeof arm.lag === 'number') character.armLagSpeed ??= arm.lag > 0 ? 1 / arm.lag : 0
  if (typeof arm.collision === 'boolean') character.armCollision ??= arm.collision
  const settled: Raw = Object.keys(character).length > 0 ? { ...kept, character } : kept
  const withPlayer = { ...level, settings: { ...recordAt(level, 'settings'), player: settled } }
  if (!start) return { level: withPlayer }

  const distance = Number(arm.distance) || 0
  const height = Number(arm.height) || 0
  const tilted = mode === 'topDown'
  const tilt = typeof arm.pitch === 'number' ? arm.pitch : tilted ? -60 : 0
  const pitch = tilt * DEG
  // Behind the pivot along the look, the start's −Z ahead: up as the look tilts down.
  const seat: [number, number, number] = [
    0,
    height - Math.sin(pitch) * distance,
    Math.cos(pitch) * distance,
  ]
  const own = actors
    .filter(actor => actor.kind === 'camera')
    .map(camera => ({ camera, chain: chainTo(actors, camera.id, start.id) }))
    .find(one => one.chain !== null)
  if (own) {
    // Its parents between it and the start stand it where they stand, turned and sized.
    const chain = own.chain ?? []
    const local = inFrameOf(chain, seat)
    const { camera } = own
    const transform = isPlainRecord(camera.transform) ? camera.transform : IDENTITY
    const moved = { ...camera, transform: { ...transform, position: local } }
    const seated = actors.map(actor => (actor === camera ? moved : actor))
    // Top down the arm swung about the pivot at its tilt, the camera far above it: the pivot in
    // the frame of what holds the camera's arm, which its parents between it and the start move.
    const [holder, ...above] = chain
    const eye =
      tilted && holder ? { arm: holder.id, height: inFrameOf(above, [0, height, 0])[1] } : undefined
    return { level: { ...withPlayer, actors: seated }, eye }
  }
  const base = { visible: true, tags: [], components: [] }
  // Top down the arm held the camera at its tilt: it stands at the pivot, turned by that tilt,
  // the camera at its end, and Play holds it there (`armOfSeat`) — a turned arm is never raised
  // (`partsOf`). Any other stands at the feet, raised to the camera at the seat.
  const armCamera = {
    ...base,
    id: `${String(start.id)}-arm`,
    name: 'ArmCamera',
    kind: 'group',
    parentId: start.id,
    transform: tilted
      ? { position: [0, height, 0], rotation: [tilt, 0, 0], scale: [1, 1, 1] }
      : { position: [0, 0, 0], ...IDENTITY },
  }
  const camera = {
    ...base,
    id: `${String(start.id)}-camera`,
    name: 'Camera',
    kind: 'camera',
    parentId: armCamera.id,
    fov: 50,
    main: false,
    transform: { position: tilted ? [0, 0, distance] : seat, ...IDENTITY },
  }
  // Made turned, never raised: no eye to say.
  return { level: { ...withPlayer, actors: [...actors, armCamera, camera] } }
}

/** Jolt's own damping, which a driven or flown body kept until it took the engine's default. */
const JOLT_DAMPING = { linear: 0.05, angular: 0.05 }
/** Jolt's five forward gears, which a car drove with before it took the engine's six. */
const JOLT_GEARS = [2.66, 1.78, 1.3, 1, 0.74]
/** A lock of nothing, which the engine's angle refuses: a radius no turn reaches. */
const STRAIGHT = 1e6

const numberIn = (record: Raw, key: string): number | undefined =>
  typeof record[key] === 'number' ? record[key] : undefined

/**
 * The car a scene's `player.vehicle` described, as the engine's vehicle fields of its body: its
 * wheels' sizes were on the body's scale, its lock in degrees; it drove Jolt's gearbox.
 */
function carOf(vehicle: Raw, avatar: Raw): Raw {
  const transform = isPlainRecord(avatar.transform) ? avatar.transform : IDENTITY
  const scale = Array.isArray(transform.scale) ? transform.scale.map(Number) : [1, 1, 1]
  const radius = numberIn(vehicle, 'wheelRadius')
  const width = numberIn(vehicle, 'wheelWidth')
  const lock = numberIn(vehicle, 'maxSteerAngle')
  const travel = numberIn(vehicle, 'suspensionLength')
  const torque = numberIn(vehicle, 'maxTorque')
  return {
    kind: 'car',
    wheels: Array.isArray(vehicle.wheels) ? vehicle.wheels : [],
    ...(radius !== undefined && { wheelRadius: radius * Math.abs(scale[1] ?? 1) }),
    ...(width !== undefined && { wheelWidth: width * Math.abs(scale[0] ?? 1) }),
    ...(lock !== undefined &&
      (lock > 0 ? { maxSteerAngle: lock * DEG } : { turnRadius: STRAIGHT })),
    ...(travel !== undefined && { suspensionTravel: travel }),
    ...(torque !== undefined && { maxTorque: torque }),
    ...(typeof vehicle.drive === 'string' && { drive: vehicle.drive }),
    gears: JOLT_GEARS,
  }
}

/** ADS's `Vehicle` defaults, which a scene driving an avatar it gave no tuning drove with. */
const LEGACY_CAR: Raw = {
  wheels: [],
  wheelRadius: 0.35,
  wheelWidth: 0.25,
  suspensionLength: 0.4,
  maxSteerAngle: 30,
  maxTorque: 500,
  drive: 'all',
}

/**
 * A scene of version 3, whose vehicle (`player.vehicle`) and aeroplane (`player.aircraft`) were
 * the player's: they are the avatar's own now, a vehicle among its engine fields and an aeroplane
 * its `aircraft` — an avatar driven or flown with none given the defaults it played with —, and a
 * body driven or flown keeps the damping the game gave it. A project plays on foot: a scene
 * driving or flying names its own mode and avatar.
 */
function machinesOnAvatar(level: Raw): Raw {
  const settings = recordAt(level, 'settings')
  const player = recordAt(settings, 'player')
  const { vehicle, aircraft, ...rest } = player
  const next = { ...level, version: 4, settings: { ...settings, player: rest } }
  const actors = Array.isArray(level.actors) ? level.actors : []
  const { mode } = player
  const avatar = actors.find(
    (actor): actor is Raw =>
      isPlainRecord(actor) && actor.kind === 'mesh' && actor.name === player.avatar,
  )
  const played = mode === 'vehicle' || mode === 'aircraft'
  if (!avatar || (!played && vehicle === undefined && aircraft === undefined)) return next
  const engine = recordAt(avatar, 'engine')
  const physics = recordAt(engine, 'physics')
  const flown = isPlainRecord(aircraft) || mode === 'aircraft'
  const car = isPlainRecord(vehicle) ? vehicle : mode === 'vehicle' ? LEGACY_CAR : null
  const moved: Raw = {
    ...avatar,
    ...(flown &&
      !isPlainRecord(avatar.aircraft) && { aircraft: isPlainRecord(aircraft) ? aircraft : {} }),
    engine: {
      ...engine,
      ...(car && !isPlainRecord(engine.vehicle) && { vehicle: carOf(car, avatar) }),
      ...(played &&
        physics.damping === undefined && { physics: { ...physics, damping: JOLT_DAMPING } }),
    },
  }
  return { ...next, actors: actors.map(actor => (actor === avatar ? moved : actor)) }
}

/**
 * A raw scene of an earlier version as this one reads it, before the schema checks it, playing
 * its project's mode where it names none (`projectMode`; a reader that cannot see the project
 * gives none, and the scene plays first person, as a game mode saying nothing does); and the
 * arm's and the body's fields its game mode held that no part of its avatar took (`partsOfScene`),
 * dropped.
 */
export function upgradedScene(
  level: unknown,
  projectMode?: string,
): { level: unknown; dropped: string[] } {
  if (!isPlainRecord(level)) return { level, dropped: [] }
  const { level: onFoot, eye } =
    level.version === 1 || level.version === 2 ? characterOf(level, projectMode) : { level }
  const driven = onFoot.version === 3 ? machinesOnAvatar(onFoot) : onFoot
  const parted = driven.version === 4 ? partsOfScene(driven, eye) : { level: driven, dropped: [] }
  return parted.level.version === 5 ? { ...parted, level: armsOf(parted.level, 6) } : parted
}

/**
 * An arm camera of a scene before version 6, or of an avatar before version 3, as the engine's arm
 * reads it: its lag was on at any speed over 0, which the engine's `armLag` says now (off by
 * default, at a speed of 10 where none is said), and `inheritPitch: false` is the engine's
 * `armInheritPitch`. Any other actor as it is.
 */
function upgradedArm(actor: unknown): unknown {
  if (!isPlainRecord(actor) || actor.kind !== 'armCamera') return actor
  const { inheritPitch, character, ...rest } = actor
  const fields = lagSwitched(isPlainRecord(character) ? character : {})
  if (inheritPitch === false) fields.armInheritPitch = false
  return Object.keys(fields).length > 0 ? { ...rest, character: fields } : rest
}

/**
 * An arm's fields written before the engine's `armLag`, its lag on at any speed over 0, as the
 * engine reads them now: on where a speed over 0 is set; off, said so, at a speed of 0, dropped —
 * a game mode's lag never wins over an arm's own « none » (`settleParts`). A game mode's arm
 * fields too, which only ever held them so.
 */
export function lagSwitched<V>(fields: Readonly<Record<string, V>>): Record<string, V | boolean> {
  const speed = fields.armLagSpeed
  if (typeof speed !== 'number' || fields.armLag !== undefined) return { ...fields }
  return speed > 0
    ? { ...fields, armLag: true }
    : { ...withoutKey(fields, 'armLagSpeed'), armLag: false }
}

/** A scene's or an avatar's actors with their arm cameras upgraded (`upgradedArm`), at `version`. */
export const armsOf = (file: Raw, version: number): Raw => ({
  ...file,
  version,
  actors: Array.isArray(file.actors) ? file.actors.map(upgradedArm) : file.actors,
})

/** `upgradedScene`'s scene alone, read where the project is not seen. */
export const upgradedLevel = (level: unknown): unknown => upgradedScene(level).level

/** A camera's lens and focus fields as it held them of its own, before they were its `cine`'s. */
const LOOSE_LENS = [
  'focalLength',
  'sensorWidth',
  'sensorHeight',
  'aperture',
  'bladeCount',
  'focusMethod',
  'focusDistance',
]

/** Metres a focusing camera kept in focus where it named none, before the engine's 1000. */
const LOOSE_FOCUS_DISTANCE = 10

/**
 * A camera that held its lens and focus fields of its own — a scene, a sequence's spawnable or a
 * patch written before they were the engine's film camera's —, with them in its `cine`, by the
 * same names: a field given null taken off there, the method `none` the default it was
 * (`doNotOverride`), a focus those fields gave with no distance at the one it had. A focus its
 * `cine` already had keeps the engine's distance. Any other actor as it is.
 */
export function upgradedCamera(actor: unknown): unknown {
  if (!isPlainRecord(actor) || actor.kind !== 'camera') return actor
  if (!LOOSE_LENS.some(field => Object.hasOwn(actor, field))) return actor
  const held = recordAt(actor, 'cine')
  const cine: Raw = { ...held }
  const rest: Raw = {}
  for (const [field, value] of Object.entries(actor))
    if (!LOOSE_LENS.includes(field)) rest[field] = value
    else if (value === null || value === 'none') delete cine[field]
    else cine[field] = value
  const looseFocus = Object.hasOwn(actor, 'focusMethod') && !Object.hasOwn(held, 'focusMethod')
  if (looseFocus && focusesAtDistance(cine.focusMethod) && cine.focusDistance === undefined)
    cine.focusDistance = LOOSE_FOCUS_DISTANCE
  return { ...rest, cine }
}

/** The engine's fields renamed since a project or a scene saved them, new name by old. */
const RENAMED_ENGINE_FIELDS: ReadonlyMap<string, string> = new Map([
  ['contactShadowBendMaxLights', 'contactShadowMaxLights'],
  ['contactShadowBendSurfaceThickness', 'contactShadowSurfaceThickness'],
])

/**
 * The engine values a project or a scene saved (`engine.values`), each field the engine renamed
 * under its new name: the engine refuses the old one, and its value would be lost. One saved
 * under the new name wins.
 */
export function upgradedEngineValues(values: unknown): unknown {
  if (!isPlainRecord(values)) return values
  return Object.fromEntries(
    Object.entries(values).flatMap(([field, value]) => {
      const renamed = RENAMED_ENGINE_FIELDS.get(field)
      if (!renamed) return [[field, value]]
      return values[renamed] === undefined ? [[renamed, value]] : []
    }),
  )
}

// The arm's group as files of before its part was an actor named it (SpringArm), and as the
// editor names the one it lays now (`seatedCamera`, the templates).
const ARM_CAMERA_NAME = /^(spring ?arm|arm ?camera)$/i
const CAPSULE_NAME = /^capsule$/i

const positionOf = (actor: Raw): [number, number, number] => tripleOf(actor, 'position', 0)

/** Whether a raw transform neither turns nor sizes: its frame is its parent's, moved. */
function unturned(actor: Raw): boolean {
  const [rx, ry, rz] = tripleOf(actor, 'rotation', 0)
  const [sx, sy, sz] = tripleOf(actor, 'scale', 1)
  return rx === 0 && ry === 0 && rz === 0 && sx === 1 && sy === 1 && sz === 1
}

const withPosition = (actor: Raw, position: [number, number, number]): Raw => {
  const transform = isPlainRecord(actor.transform) ? actor.transform : IDENTITY
  return { ...actor, transform: { ...transform, position } }
}

/** Whether a raw actor stands under a Player Start, at any depth: what a scene's start held. */
function heldByStart(actors: readonly Raw[]): (actor: Raw) => boolean {
  const byId = new Map(actors.map(actor => [actor.id, actor]))
  return actor => {
    const seen = new Set<Raw>()
    for (let at = byId.get(actor.parentId); at && !seen.has(at); at = byId.get(at.parentId)) {
      if (at.kind === 'playerStart') return true
      seen.add(at)
    }
    return false
  }
}

/**
 * Raw actors of an avatar, or of a scene, laid before an avatar's parts were actors of their own: a
 * group named SpringArm or ArmCamera (`ARM_CAMERA_NAME`) holding a camera becomes an arm camera
 * whose socket is where the camera stood — the arm raised, when it neither turns nor sizes, so
 * that its origin, where it swings, stands at the eye as the engine swings it: at its camera's height when it looks level, at the
 * height `eye` says when it is that arm, which held a tilt (top down), its camera then far above
 * the eye; its length
 * the camera's distance back, its offset the rest —, the camera at its socket at 0 and anything
 * else under it kept where it stood; a group named Capsule holding the body's look (a model, a
 * shape) becomes the avatar's capsule. Each takes the character fields of `fields` that are its own
 * (`PART_TAKES`): what a game mode set for the body that played. Only the groups `held` holds are
 * an avatar's — an avatar file's every one, a scene's those under a Player Start —: a prop named so
 * stays a group. Every actor stays where it stood in the world.
 */
export function partsOf(
  actors: readonly unknown[],
  fields: Raw,
  held: (group: Raw) => boolean = () => true,
  eye?: Eye,
): unknown[] {
  const records = actors.filter(isPlainRecord)
  const armFields = fieldsWhere(fields, PART_TAKES.armCamera)
  const capsuleFields = fieldsWhere(fields, PART_TAKES.bodyCapsule)
  const childrenOf = (id: unknown) => records.filter(actor => actor.parentId === id)
  const moved = new Map<Raw, Raw>()
  for (const group of records) {
    if (group.kind !== 'group' || typeof group.name !== 'string' || !held(group)) continue
    const children = childrenOf(group.id)
    const looks = children.some(child => child.kind === 'model' || child.kind === 'mesh')
    if (CAPSULE_NAME.test(group.name) && looks) {
      moved.set(group, { ...group, kind: 'bodyCapsule', character: capsuleFields })
      continue
    }
    const camera = children.find(child => child.kind === 'camera')
    if (!ARM_CAMERA_NAME.test(group.name) || !camera) continue
    const [x, y, z] = positionOf(camera)
    const [gx, gy, gz] = positionOf(group)
    // In the group's parent frame, which an unturned group shares: to the eye the start's arm
    // swung about, any other to its camera.
    const swung = eye !== undefined && eye.arm === group.id ? eye.height - gy : y
    const raise = unturned(group) ? swung : 0
    const offset: [number, number, number] = [x, y - raise, Math.min(0, z)]
    const socket: [number, number, number] = [x, y - raise, Math.max(0, z) + Math.min(0, z)]
    const character = { armLength: Math.max(0, z), armOffset: offset, ...armFields }
    moved.set(group, {
      ...withPosition(group, [gx, gy + raise, gz]),
      kind: 'armCamera',
      character,
    })
    for (const child of children) {
      const [cx, cy, cz] = positionOf(child)
      moved.set(
        child,
        withPosition(child, [cx - socket[0], cy - raise - socket[1], cz - socket[2]]),
      )
    }
  }
  return actors.map(actor => (isPlainRecord(actor) ? (moved.get(actor) ?? actor) : actor))
}

/**
 * A scene of version 4: its avatar's parts as actors (`partsOf`, its start's arm swinging at `eye`
 * when it held a tilt), the arm and capsule fields of its own game mode moved onto them, and taken away
 * from it in any case — a game mode holds them no more; a scene playing an avatar file keeps the
 * avatar's own. Those no part takes — no arm camera or no capsule under its start, or no start —
 * are answered as dropped.
 */
function partsOfScene(level: Raw, eye: Eye | undefined): { level: Raw; dropped: string[] } {
  const settings = recordAt(level, 'settings')
  const player = recordAt(settings, 'player')
  const character = recordAt(player, 'character')
  const own = fieldsWhere(character, isPartField)
  const kept = withoutParts(character)
  const parted = Array.isArray(level.actors)
    ? partsOf(level.actors, own, heldByStart(level.actors.filter(isPlainRecord)), eye)
    : null
  // A scene of version 4 holds no part of its own: those here are the ones just made.
  const made = new Set((parted ?? []).flatMap(actor => (isPlainRecord(actor) ? [actor.kind] : [])))
  const { character: _old, ...rest } = player
  const next = Object.keys(kept).length > 0 ? { ...rest, character: kept } : rest
  return {
    level: {
      ...level,
      version: 5,
      actors: parted ?? level.actors,
      settings: { ...settings, player: next },
    },
    dropped: Object.keys(own).filter(field => !partTakes(made, field)),
  }
}

/** A scene of version 1 or 2: its player's moves, body and look as the character's fields. */
function characterOf(level: Raw, projectMode: string | undefined): OnFoot {
  const settings = recordAt(level, 'settings')
  const said = recordAt(settings, 'player')
  // A scene of version 1 holds outright what it played, whatever its project plays now.
  const first = level.version === 1
  const read = upgradedPlayer(first ? { mode: 'firstPerson', ...said } : said)
  const own = isPlainRecord(read) && isPlainRecord(read.character) ? read.character : {}
  const player =
    first && isPlainRecord(read) ? { ...read, character: { ...LEGACY_MOVES, ...own } } : read
  const upgraded = {
    ...level,
    version: 3,
    settings: {
      ...settings,
      ...(first && settings.gui === undefined ? { gui: [] } : {}),
      player,
    },
  }
  return isPlainRecord(player) ? seatedCamera(upgraded, player, projectMode) : { level: upgraded }
}
