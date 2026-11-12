import type { Object3D, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor } from '@/model/level'
import { AT_THE_LISTENER, blankPose, SHORT_OF_SOUND, type Pose, type Vec3 } from './attenuation'
import { followPose, poseInto, type PoseScratch } from './gameSounds'
import type { AmbientEntry, Hearing, VolumeEntry } from './soundWorld'

/**
 * What a world's sounds ask of the engine's world: where the listener stands, what it asks of the
 * sounds (pace, level, traces), the line of sight for the occlusion, the Audio Volumes' boxes.
 * Shared by a game's sounds and the editor viewport's.
 */

/** An actor and the engine node it stands as. */
type Placed = { actor: Actor; object: Object3D }

/** The Ambient Sounds among `placed`, as the sound world plays them. */
export const ambientEntries = (placed: readonly Placed[]): AmbientEntry[] =>
  placed.flatMap(({ actor, object }) =>
    actor.kind === 'ambientSound' ? [{ actor, object, pose: followPose(object) }] : [],
  )

/** The Audio Volumes among `placed`, as the sound world reads them. */
export const volumeEntries = (engine: Engine, placed: readonly Placed[]): VolumeEntry[] =>
  placed.flatMap(({ actor, object }) =>
    actor.kind === 'audioVolume'
      ? [
          {
            actor,
            contains: volumeContains(engine, object, actor.extent),
            // A volume a script destroyed refuses to be read: it holds nothing, the frame goes on.
            refresh: () => {
              try {
                object.updateWorldMatrix(true, false)
              } catch {
                // Destroyed.
              }
            },
          },
        ]
      : [],
  )

/**
 * Whether `point` stands inside an Audio Volume's box, read in its object's own frame — its
 * turn and its scale included — once its matrix is fresh (`refresh`, once a frame).
 */
function volumeContains(engine: Engine, object: Object3D, extent: Vec3) {
  // One vector for every ask: made at the first, rewritten after.
  let scratch: ReturnType<Engine['math']['vector3']> | null = null
  return (point: Vec3): boolean => {
    try {
      scratch ??= engine.math.vector3(...point)
      scratch.set(...point)
      const local = object.worldToLocal(scratch)
      return (
        Math.abs(local.x) <= extent[0] &&
        Math.abs(local.y) <= extent[1] &&
        Math.abs(local.z) <= extent[2]
      )
    } catch {
      return false
    }
  }
}

/** Whether `node` is `ancestor` or hangs under it: a destroyed node refuses to be read, which
 *  ends the walk, and a detached one does not reach it. */
export function hangsUnder(node: Object3D, ancestor: Object3D): boolean {
  try {
    for (let up: Object3D | null = node; up; up = up.parent) if (up === ancestor) return true
  } catch {
    // Destroyed: nothing above it counts.
  }
  return false
}

/** The nearest node from `node` upward (itself included) among `roots`, none if none is. */
function rootAmong(node: Object3D, roots: ReadonlySet<Object3D>): Object3D | null {
  try {
    for (let up: Object3D | null = node; up; up = up.parent) if (roots.has(up)) return up
  } catch {
    // Destroyed: nothing above it counts.
  }
  return null
}

/** The node the world is heard from: the listener's while it stands in the scene, else the
 *  world's camera, as the engine does (a detached or destroyed node falls back). */
function earsNodeOf(world: World): Object3D {
  const { node } = world.listener
  return node && hangsUnder(node, world.scene) ? node : world.camera
}

/** What the ears' owner tells of the game: its actors' own objects, the pawn the player is, and
 *  what else a ray passes by (the editor's markers). All optional: the viewport has none of the
 *  first two. */
type EarsOptions = {
  /** The objects that are an actor's own, kept up to date as actors spawn and are destroyed. */
  actors?: ReadonlySet<Object3D>
  /** The object the player is now (`PlayerRig.pawn`): the ears on the camera, or on a part of it,
   *  are that pawn's, however the camera rig hangs. */
  pawn?: () => Object3D | null
  /** What else a ray passes by (the editor's markers), asked when a trace runs, not per frame. */
  extra?: () => readonly Object3D[]
}

/**
 * The world's ears, read once a frame (`refresh`, before anything asks): the engine's listener
 * (`world.listener`), the node it is set to while that stands in the scene, else the world's
 * camera, as the engine does. `pose` is where they stand, one pose rewritten in place. `skip` is
 * what an occlusion ray passes by, given the node the sound hangs on (`owner`): that node, the
 * actor the ears hang on — the nearest node above them that is an actor's own object, so a
 * ship's hull above the pawn or a house above the radio stays a wall —, the whole pawn when the
 * ears are the camera's or a part of it (a head, a camera rig that is no child of it), and the
 * extras.
 */
export function earsFor(world: World, options: EarsOptions = {}) {
  const pose = blankPose()
  const scratch: PoseScratch = {}
  const passed: Object3D[] = []
  let node: Object3D = world.camera
  return {
    refresh() {
      node = earsNodeOf(world)
      passed.length = 0
      const { actors } = options
      const root = actors ? rootAmong(node, actors) : null
      passed.push(root ?? node)
      // Only a living pawn: a destroyed node in the list would make every ray throw.
      const pawn = options.pawn?.()
      // Alive as the engine says: still under the scene (a destroyed or detached node is not).
      const living = pawn && hangsUnder(pawn, world.scene)
      if (pawn && living && pawn !== root && (node === world.camera || hangsUnder(node, pawn)))
        passed.push(pawn)
    },
    pose: (): Pose => poseInto(node, pose, scratch),
    // A list of its own for each trace, which the ray may read a frame later; the extras are
    // asked only when a trace runs.
    skip: (owner?: Object3D): Object3D[] => [
      // A destroyed owner in the list would make the ray throw.
      ...(owner && hangsUnder(owner, world.scene) ? [owner] : []),
      ...passed,
      ...(options.extra?.() ?? []),
    ],
  }
}

/**
 * What the world's listener asks of its sounds, read each frame: their pace (its `timeScale`
 * times the clock's dilation, none while it is paused), their level and its occlusion traces a
 * frame. One object, rewritten at each read. The game's own pause is not read here: it suspends
 * the page's audio context.
 */
export function hearingFor({ listener, clock }: World) {
  const heard: Hearing = { pace: 1, volume: 1, traces: 0 }
  return (): Hearing => {
    heard.pace = listener.paused ? 0 : listener.timeScale * clock.timeDilation
    heard.volume = listener.volume
    heard.traces = listener.occlusionTraces
    return heard
  }
}

/** The line from `from` to `to` short of the sound — its unit direction and its length —; none
 *  for a sound at the listener. */
function lineOfSight(from: Vec3, to: Vec3) {
  const along: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
  const length = Math.hypot(...along)
  if (length < AT_THE_LISTENER) return null
  const way: Vec3 = [along[0] / length, along[1] / length, along[2] / length]
  return { way, reach: length - SHORT_OF_SOUND }
}

/** How many instanced meshes a line passes by, each one more cast, before it is judged clear. */
const INSTANCED_RETRIES = 3

/**
 * Whether something the world draws stands between two points: one ray of the engine's query
 * (`world.raycast`), a frame or so late, never waited on. The engine answers null for a miss and
 * for a world with no session open or a hidden page alike, so null is a clear line; a rejected ray
 * (a canvas with no size) is no answer, and the caller keeps the last state. `skip` names what the
 * ray passes by, with its subtrees, given the node the sound hangs on (`owner`). Only drawn solid
 * geometry counts: lines are not met (`lineThreshold` 0) and an instanced mesh — grass, foliage,
 * scattered props — is passed by, a cast more each (`INSTANCED_RETRIES`). The engine's
 * `listener.trace`, on the physics' visibility channel, takes no such list (ecarts-moteur.md). /
 */
export function drawnBetween(engine: Engine, world: World, skip: (owner?: Object3D) => Object3D[]) {
  return async (from: Vec3, to: Vec3, owner?: Object3D): Promise<boolean> => {
    const line = lineOfSight(from, to)
    if (!line) return false
    const ray = engine.math.ray(engine.math.vector3(...from), engine.math.vector3(...line.way))
    const passed = skip(owner)
    for (let casts = 0; casts <= INSTANCED_RETRIES; casts++) {
      const hit = await world.raycast(ray, { reach: line.reach, skip: passed, lineThreshold: 0 })
      if (hit === null) return false
      if (hit.instanceId === undefined) return true
      // An instanced mesh (grass, foliage) is no wall, and the query stops at the nearest hit: it
      // is passed by, with all its instances, and the ray cast again to reach what lies behind.
      passed.push(hit.object)
    }
    return false
  }
}
