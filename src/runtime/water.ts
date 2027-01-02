import type { Object3D, World } from 'trillion3d'
import { hexToLinear } from '@shared/color'
import type { Engine } from '@/engine/loadEngine'
import { boxEdges } from '@/engine/viewAids'
import type { Actor, ActorOf } from '@/model/level'
import {
  carryingWater,
  drawsWave,
  heldWaves,
  SAME_LEVEL,
  surfaceCuts,
  WATER_DEFAULTS,
  waterSettings,
  waterVolume,
  wavesOf,
  type WaterActor,
  type WaterSettings,
  type Wave,
} from '@/model/water'
import { lineMarker } from './markerAids'

type WaterMesh = ReturnType<Engine['object']['mesh']>
type Graph = ReturnType<Engine['material']['graph']>
type ExclusionActor = ActorOf<'waterExclusion'>
type ExclusionNode = ReturnType<Engine['object']['waterExclusion']>
type WaterSpec = NonNullable<World['physics']['water']>

/** The parameters of the water's graph: written in place, no program built again. */
const ABSORPTION = 'Absorption'
const SCATTERING = 'Scattering'
const ROUGHNESS = 'Roughness'
const REFLECTIVITY = 'Reflectivity'
const REFRACTION = 'Refraction'
const FORWARD = 'Forward scattering'
const BEHIND = 'Behind colour'
const COVER = 'Cover'
const COVER_COLOUR = 'Cover colour'

/** The graph a water's material wears, and the plane its surface was cut from. */
type Worn = { graph: Graph; width: number; length: number; cutsX: number; cutsZ: number }
const worn = new WeakMap<Object3D, Worn>()

/** The surface at rest, flat in the actor's XZ: the engine moves its points as the waves do. */
const surface = (engine: Engine, width: number, length: number, cutsX: number, cutsZ: number) =>
  engine.geometry.plane(width, length, cutsX, cutsZ).rotateX(-Math.PI / 2)

/** Cuts the surface again where its plane is another. */
function cutSurface(
  engine: Engine,
  mesh: WaterMesh,
  { width, length }: WaterSettings,
  [cutsX, cutsZ]: readonly [number, number],
): void {
  const held = worn.get(mesh)
  if (!held) return
  if (
    held.width === width &&
    held.length === length &&
    held.cutsX === cutsX &&
    held.cutsZ === cutsZ
  )
    return
  mesh.geometry = surface(engine, width, length, cutsX, cutsZ)
  Object.assign(held, { width, length, cutsX, cutsZ })
}

/** Whether the surface as cut draws `waves`, its sides `x` by `z` metres in the world. */
function drawsWaves(mesh: WaterMesh, waves: readonly Wave[], x: number, z: number): boolean {
  const held = worn.get(mesh)
  return (
    held !== undefined &&
    waves.every(wave => drawsWave(wave, x, held.cutsX) && drawsWave(wave, z, held.cutsZ))
  )
}

/** A graph wired to the engine's water outputs: its material is drawn as thin water. */
function waterGraph(engine: Engine): Graph {
  const g = engine.material.graph('surface')
  g.output('baseColor', g.vectorParameter(COVER_COLOUR, [1, 1, 1]))
  g.output('opacity', g.scalarParameter(COVER, 0))
  g.output('specular', g.scalarParameter(REFLECTIVITY, 0))
  g.output('refraction', g.scalarParameter(REFRACTION, 1))
  g.output('phaseG', g.scalarParameter(FORWARD, 0))
  g.output('colorScaleBehindWater', g.vectorParameter(BEHIND, [1, 1, 1]))
  g.output('roughness', g.scalarParameter(ROUGHNESS, 0))
  g.output('absorptionCoefficients', g.vectorParameter(ABSORPTION, [0, 0, 0]))
  g.output('scatteringCoefficients', g.vectorParameter(SCATTERING, [0, 0, 0]))
  return g
}

function writeLook(mesh: WaterMesh, graph: Graph, water: WaterSettings): void {
  const { absorption, scattering } = waterVolume(water)
  graph.set(ABSORPTION, absorption)
  graph.set(SCATTERING, scattering)
  graph.set(ROUGHNESS, water.roughness)
  graph.set(REFLECTIVITY, water.reflectivity)
  graph.set(REFRACTION, water.refractionIndex)
  graph.set(FORWARD, water.forwardScattering)
  graph.set(BEHIND, hexToLinear(water.behindColor))
  graph.set(COVER, water.cover)
  graph.set(COVER_COLOUR, hexToLinear(water.coverColor))
  mesh.waterBody = {
    underwaterPostProcess: water.underwater,
    overlapPriority: water.overlapPriority,
    ...(water.depth === undefined ? {} : { depth: water.depth }),
  }
}

/** The mesh a Water actor stands for: its surface in a thin water of its own, flat until the link
 *  has it carried by waves (`createWaterLink`). */
export function waterBody(engine: Engine, actor: WaterActor): WaterMesh {
  const water = waterSettings(actor)
  const { width, length } = water
  const graph = waterGraph(engine)
  const mesh = engine.object.mesh(
    surface(engine, width, length, 1, 1),
    // Seen from under it too.
    engine.material.meshStandard({ graph, side: 'double' }),
  )
  mesh.castShadow = false
  worn.set(mesh, { graph, width, length, cutsX: 1, cutsZ: 1 })
  writeLook(mesh, graph, water)
  return mesh
}

/** Writes the actor's look on the mesh it has: its shape is the link's (`createWaterLink`). */
export function writeWater(object: Object3D, actor: WaterActor): void {
  const held = worn.get(object)
  // `worn` holds what `waterBody` built alone.
  if (held) writeLook(object as WaterMesh, held.graph, waterSettings(actor))
}

/** A bright blue, as a cut in the water reads against the water and the ground. */
const EXCLUSION_INK = '#4fc3f7'
/** The edges of the engine's unit cube, which the actor's scale stretches. */
const EXCLUSION_EDGES = boxEdges({ x: -0.5, y: -0.5, z: -0.5 }, { x: 0.5, y: 0.5, z: 0.5 })

/** The engine's water exclusion an actor stands for, its box drawn under it in the editor. */
export function waterExclusionBody(
  engine: Engine,
  actor: ExclusionActor,
  editor: boolean,
): Object3D {
  const node = engine.object.waterExclusion(actor.mode)
  if (editor) node.add(lineMarker(engine, EXCLUSION_EDGES, EXCLUSION_INK))
  return node
}

type Placed = { actor: Actor; object: Object3D }

/** A surface no wave carries. */
const FLAT: readonly [number, number] = [1, 1]

const TURN = 2 * Math.PI
/** Seconds the game and the physics may be apart: more, and the physics did not run. */
const OUT_OF_STEP = 0.25

/** A water of the scene, and what was last read of its object. */
type Stand = {
  actor: WaterActor
  mesh: WaterMesh
  shows: boolean
  height: number
  /** Its sides in the world, in metres. */
  x: number
  z: number
}

type Cut = { actor: ExclusionActor; node: ExclusionNode; shows: boolean }

/** Whether `object` is drawn in the scene of `root`: neither it nor a parent hidden, taken out or
 *  destroyed. The editor's pivot carries the actors it moves beside `root`, under the same parent. */
function showsUnder(object: Object3D, root: Object3D): boolean {
  let node: Object3D | null = object
  while (node?._alive && node.visible) {
    if (node === root || node === root.parent) return true
    node = node.parent
  }
  return false
}

/** The metres of `side` metres of the object, along the axis whose column starts at `at`. */
const inWorld = (matrix: ArrayLike<number>, at: number, side: number) =>
  side * Math.hypot(matrix[at] ?? 0, matrix[at + 1] ?? 0, matrix[at + 2] ?? 0)

/** Reads where `stand` is now; whether that changed. A water that does not show is read no further. */
function readStand(stand: Stand, root: Object3D): boolean {
  const { mesh } = stand
  const shows = showsUnder(mesh, root)
  let changed = shows !== stand.shows
  stand.shows = shows
  if (!shows) return changed
  const matrix = mesh.updateWorldMatrix(true, false).matrixWorld.elements
  const height = matrix[13] ?? 0
  const x = inWorld(matrix, 0, stand.actor.width ?? WATER_DEFAULTS.width)
  const z = inWorld(matrix, 8, stand.actor.length ?? WATER_DEFAULTS.length)
  // Under a millimetre from the height last read, a slow tide sets no water: that wakes every body.
  const moved = Math.abs(height - stand.height) >= SAME_LEVEL
  changed ||= moved || x !== stand.x || z !== stand.z
  if (moved) stand.height = height
  stand.x = x
  stand.z = z
  return changed
}

/** The water the physics takes of `water` standing at `level`, carried by `waves`. */
const floatedIn = (water: WaterSettings, level: number, waves: Wave[]): WaterSpec => ({
  level,
  waves,
  density: water.density,
  linearDrag: water.linearDrag,
  angularDrag: water.angularDrag,
  current: [...water.current],
  yield: water.yield,
  suction: water.suction,
})

/** Metres of the longest side of the waters that show at `level`: the waves carry them all. */
function longestAt(stands: readonly Stand[], level: number): number {
  let longest = 0
  for (const { shows, height, x, z } of stands)
    if (shows && Math.abs(height - level) < SAME_LEVEL) longest = Math.max(longest, x, z)
  return longest
}

/**
 * Keeps the world's physics and the scene's waters together: the one water the bodies float in
 * (`carryingWater`) is the physics' own, and its waves carry the surface drawn, with that of every
 * water lying at the same height. One at another height stays flat: the engine holds one water for
 * the whole world (`docs/fr/ecarts-moteur.md`). A water unchanged is not set again, which would
 * start its waves over. What cuts a water is told those it names; hidden, it cuts none.
 */
export function createWaterLink(
  engine: Engine,
  root: Object3D,
  world: Partial<Pick<World, 'physics'>> | undefined,
) {
  /** The water last set, as text; empty while the world's is none of ours. */
  let set = ''
  /** Seconds the waves had run when the water was last set, and those since. Kept here: the engine
   *  counts from its last step, and what it answers after each set loses up to a step. */
  let ran = 0
  let since = 0
  let stands: Stand[] = []
  let cuts: Cut[] = []

  /** `waves` as they stand after `ran` seconds: each its own phase, whichever others are there. */
  const wavesNow = (waves: readonly Wave[]): Wave[] =>
    waves.map(wave => {
      // Deep water, as the engine's `Waves`.
      const pace = Math.sqrt((engine.GRAVITY_PRESETS.earth * TURN) / wave.wavelength)
      return { ...wave, phase: (wave.phase + pace * ran) % TURN }
    })

  /** `edited`: each surface is cut as it should be. In the game, or under a handle, one is cut again
   *  only where its quads no longer draw its waves: not at each frame that stretches it, nor where
   *  it hides. */
  const carry = (edited: boolean) => {
    const physics = world?.physics
    const floating = carryingWater(
      stands,
      stand => stand.actor,
      stand => stand.shows,
    )
    let spec: WaterSpec | null = null
    let waves: Wave[] = []
    if (floating && physics) {
      const water = waterSettings(floating.actor)
      waves = heldWaves(wavesOf(water), longestAt(stands, floating.height))
      spec = floatedIn(water, floating.height, waves)
    }
    const key = spec ? JSON.stringify(spec) : ''
    if (physics && key !== set) {
      // The engine's time is the one seen where no physics runs, in the edit view for one, and where
      // it did not run as the game did, its files on their way for one.
      const seen = physics.waterSurface?.time
      const theirs = !physics.enabled || Math.abs(since - (seen ?? since)) > OUT_OF_STEP
      ran += theirs ? (seen ?? since) : since
      since = 0
      // Set as they began, the waves would start over at each frame a script moves their water.
      physics.water = spec && { ...spec, waves: wavesNow(waves) }
      set = key
    }
    const drawn = spec && physics ? physics.waterSurface : null
    for (const { actor, mesh, shows, height, x, z } of stands) {
      // Destroyed by a script, it takes nothing more.
      if (!mesh._alive) continue
      const carried = drawn && shows && spec && Math.abs(height - spec.level) < SAME_LEVEL
      const next = carried ? drawn : null
      if (mesh.waves !== next) mesh.waves = next
      if (!edited && (!carried || drawsWaves(mesh, waves, x, z))) continue
      cutSurface(engine, mesh, waterSettings(actor), carried ? surfaceCuts(waves, x, z) : FLAT)
    }
  }

  let objectOf: (id: string) => Object3D | null = () => null
  /** A volume that names no water and cuts those it names alone cuts nothing. */
  const writeCut = ({ actor, node, shows }: Cut) => {
    node.mode = shows ? actor.mode : 'onlyListed'
    node.bodies = shows ? (actor.waters ?? []).flatMap(id => objectOf(id) ?? []) : []
  }

  return {
    /** After an edit, or an object built anew: the scene's actors as they stand. `dragged`: a
     *  gesture goes on, whose end links again. */
    link(placed: Iterable<Placed>, findObject: (id: string) => Object3D | null, dragged = false) {
      stands = []
      cuts = []
      objectOf = findObject
      for (const { actor, object } of placed) {
        // The casts: what `waterBody` and `waterExclusionBody` built for these kinds of actor.
        if (actor.kind === 'water') {
          const stand = { actor, mesh: object as WaterMesh, shows: false, height: 0, x: 0, z: 0 }
          readStand(stand, root)
          stands.push(stand)
        } else if (actor.kind === 'waterExclusion')
          cuts.push({ actor, node: object as ExclusionNode, shows: showsUnder(object, root) })
      }
      if (stands.length > 0 || set !== '') carry(!dragged)
      cuts.forEach(writeCut)
    },
    /** Once a frame of the game, of `dt` seconds: what a script moved, hid or destroyed since. Makes
     *  nothing while nothing changed; a scene with no water pays one comparison. */
    follow(dt: number) {
      if (stands.length === 0) return
      let changed = false
      for (const stand of stands) if (readStand(stand, root)) changed = true
      if (changed) carry(false)
      const physics = world?.physics
      // After the set, as the engine: its waves start at the step before this frame's.
      if (physics?.enabled && !physics.paused) since += dt * physics.timeScale
      for (const cut of cuts) {
        if (!cut.node._alive) continue
        const shows = showsUnder(cut.node, root)
        if (shows === cut.shows) continue
        cut.shows = shows
        writeCut(cut)
      }
    },
  }
}
