import type { Object3D, World } from 'trillion3d'
import { hexToLinear } from '@shared/color'
import type { Engine } from '@/engine/loadEngine'
import { boxEdges } from '@/engine/viewAids'
import type { Actor, ActorOf } from '@/model/level'
import {
  floatingWater,
  surfaceCuts,
  waterSettings,
  waterVolume,
  wavesOf,
  type WaterActor,
  type WaterSettings,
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

/** The graph each water's material wears, and the shape its surface was cut to. */
const worn = new WeakMap<Object3D, { graph: Graph; cut: string }>()

/** What the surface's geometry reads of the settings. */
const cutKey = (water: WaterSettings) =>
  [water.width, water.length, ...surfaceCuts(water)].join(' ')

/** The surface at rest, flat in the actor's XZ: the engine moves its points as the waves do. */
const surface = (engine: Engine, water: WaterSettings) =>
  engine.geometry.plane(water.width, water.length, ...surfaceCuts(water)).rotateX(-Math.PI / 2)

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

/** The mesh a Water actor stands for: its surface in a thin water of its own. */
export function waterBody(engine: Engine, actor: WaterActor): WaterMesh {
  const water = waterSettings(actor)
  const graph = waterGraph(engine)
  const mesh = engine.object.mesh(
    surface(engine, water),
    // Seen from under it too.
    engine.material.meshStandard({ graph, side: 'double' }),
  )
  mesh.castShadow = false
  worn.set(mesh, { graph, cut: cutKey(water) })
  writeLook(mesh, graph, water)
  return mesh
}

/** Writes the actor's fields on the mesh it has: a new shape is the only thing built. */
export function writeWater(engine: Engine, object: Object3D, actor: WaterActor): void {
  const held = worn.get(object)
  if (!held) return
  const mesh = object as WaterMesh // `worn` holds what `waterBody` built alone
  const water = waterSettings(actor)
  const cut = cutKey(water)
  if (cut !== held.cut) {
    mesh.geometry = surface(engine, water)
    held.cut = cut
  }
  writeLook(mesh, held.graph, water)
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

/** Metres between two heights the waves cannot tell apart. */
const SAME_LEVEL = 1e-3

const heightOf = (object: Object3D): number =>
  object.updateWorldMatrix(true, false).matrixWorld.elements[13] ?? 0

/** The water the physics takes of an actor standing at `level`. */
const floatedIn = (water: WaterSettings, level: number): WaterSpec => ({
  level,
  waves: wavesOf(water),
  density: water.density,
  linearDrag: water.linearDrag,
  angularDrag: water.angularDrag,
  current: [...water.current],
  yield: water.yield,
  suction: water.suction,
})

/**
 * Keeps the world's physics and the scene's waters together, after each edit: the one water the
 * bodies float in (`floatingWater`) is the physics' own, and its waves carry the surface drawn, with
 * that of every water lying at the same height. One at another height stays flat: the engine holds
 * one water for the whole world (`docs/fr/ecarts-moteur.md`). A water unchanged is not set again,
 * which would start its waves over.
 */
export function createWaterLink(world: Partial<Pick<World, 'physics'>> | undefined) {
  /** The water last set, as text; empty while the world's is none of ours. */
  let set = ''
  return (placed: Iterable<Placed>) => {
    const all = [...placed]
    const waters = all.filter(({ actor }) => actor.kind === 'water')
    if (waters.length === 0 && set === '') return
    const physics = world?.physics
    if (!physics) return
    const floating = floatingWater({ actors: all.map(({ actor }) => actor) })
    const holder = waters.find(({ actor }) => actor === floating)
    const spec =
      floating && holder ? floatedIn(waterSettings(floating), heightOf(holder.object)) : null
    const key = spec ? JSON.stringify(spec) : ''
    if (key !== set) {
      physics.water = spec
      set = key
    }
    const drawn = spec ? physics.waterSurface : null
    for (const { object } of waters) {
      const mesh = object as WaterMesh // what `waterBody` built for a water actor
      mesh.waves =
        drawn && spec && Math.abs(heightOf(object) - spec.level) < SAME_LEVEL ? drawn : null
    }
  }
}

/** Names each exclusion the waters it is about, as the objects that stand for them now. */
export function linkExclusions(
  placed: Iterable<Placed>,
  objectOf: (id: string) => Object3D | null,
) {
  for (const { actor, object } of placed) {
    if (actor.kind !== 'waterExclusion') continue
    const node = object as ExclusionNode // what `waterExclusionBody` built for this actor
    node.mode = actor.mode
    node.bodies = (actor.waters ?? []).flatMap(id => objectOf(id) ?? [])
  }
}
