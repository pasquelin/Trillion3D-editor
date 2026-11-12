import type { Actor, Level } from '@/model/level'
import { infosOf } from '@/model/landscape'
import type { BlendMode } from '@/model/materialAsset'
import { readMaterialText } from '@/model/materialMtlx'
import type { GroundMaterialChannel } from '@/model/world'
import { layersOf } from '@/model/worldEdits'
import { paintWeightAt, settledWeightsAt } from '@/shared/domain/groundPaint'
import type { ReliefHeightLayer } from '@/shared/domain/relief'
import { scatterGroundOf } from '@/shared/domain/scatterGround'
import { enabledTerrains } from '@/shared/domain/world'
import { messageOf } from '@shared/guards'
import type { V3 } from '@shared/vec3'
import { drawsSeeThrough } from './blendReading'
import type { WorldBox } from './foliageMath'
import { paintLayersFor, topmostTerrainAt } from './groundLayers'
import type { TerrainFiles } from './terrainFiles'
import { boxBlocked, ownTranslucency, staticColliders, traceStatic } from './foliageTrace'

/**
 * The ground a foliage tool lands on in the open level: its terrains (their heights, sculpt
 * included, and the paint layers' weights) and its box, sphere, cylinder and plane actors. The
 * files are read first (`loadFoliageGround`): the tools sample them synchronously, a few hundred
 * times a dab.
 */

/**
 * What a press may land on, as the panel's filters say: terrains, meshes, and meshes drawn
 * see-through (off unless said).
 */
export type FoliageFilters = { landscape: boolean; staticMesh: boolean; translucent?: boolean }
export type GroundHit = {
  y: number
  normal: V3
  surface: 'landscape' | 'staticMesh'
  /** The component met: a mesh actor's id, or the terrains. */
  component?: string
}

export type FoliageGround = {
  /** The highest surface the filters allow under (x, z), or null. */
  trace(x: number, z: number, filters: FoliageFilters): GroundHit | null
  /** A paint layer's weight at (x, z), 0..1, or null off every terrain; unpainted ground weighs
   *  as its first layer, as the drawing shows it. */
  layerWeight(x: number, z: number, channel: GroundMaterialChannel): number | null
  /** Whether a box overlaps a scene mesh; absent, nothing blocks. */
  blocked?(box: WorldBox): boolean
}

/**
 * Decodes every enabled terrain's heightmap and weights picture, so a stroke never waits; with
 * `read` (the editor's), also whether each material file the meshes wear draws see-through.
 */
export async function loadFoliageGround(
  level: Level,
  files: TerrainFiles,
  read?: (path: string) => Promise<string>,
): Promise<void> {
  const worn = new Set(
    read
      ? level.actors.flatMap(actor =>
          actor.kind === 'mesh' && actor.materialFile ? [actor.materialFile] : [],
        )
      : [],
  )
  await Promise.allSettled([
    ...enabledTerrains(layersOf(level)).flatMap(terrain => [
      files.loadHeightmap(terrain.heightmap.assetId),
      ...(terrain.groundWeights ? [files.loadGroundPaint(terrain.groundWeights.assetId)] : []),
    ]),
    ...[...worn].map(async path => {
      if (read) translucentFiles.set(path, await fileTranslucency(path, read))
    }),
  ])
}

/** What `loadFoliageGround` found of each material file: whether it draws see-through. */
const translucentFiles = new Map<string, boolean>()

/** The instances whose parent could not be read, said once each until it reads again. */
const unreadParents = new Set<string>()

/** Parents followed before a file is taken for opaque. */
const MOST_PARENTS = 16

/**
 * A material file's blend, its instances' overrides over their parents', as the game draws it:
 * the nearest instance's mode (`own`) over the material's, whose surface decides a shadow catcher.
 */
async function fileTranslucency(
  path: string,
  read: (path: string) => Promise<string>,
  depth = 0,
  own?: BlendMode,
): Promise<boolean> {
  const { asset } = readMaterialText(await read(path), path)
  if (asset.type === 'material')
    return drawsSeeThrough({
      surface: asset.surface,
      properties: { blendMode: own ?? asset.properties.blendMode },
    })
  if (asset.type !== 'instance') return false
  const mode = own ?? asset.properties.blendMode
  // An instance whose own mode already sees through needs no parent; one that does not may still
  // be a shadow catcher by its parent's surface, and decides alone where that cannot be read.
  const alone = mode !== undefined && drawsSeeThrough({ properties: { blendMode: mode } })
  if (alone || depth >= MOST_PARENTS) return alone
  try {
    const seen = await fileTranslucency(asset.parent, read, depth + 1, mode)
    // Read again: a later failure is news again.
    unreadParents.delete(path)
    return seen
  } catch (error) {
    if (!unreadParents.has(path)) console.warn(`[trillion3d-editor] ${path}: ${messageOf(error)}`)
    unreadParents.add(path)
    return alone
  }
}

/** Whether a mesh is drawn see-through: its material file's blend, else its own material. */
export function translucentActor(actor: Extract<Actor, { kind: 'mesh' }>): boolean {
  return actor.materialFile
    ? (translucentFiles.get(actor.materialFile) ?? false)
    : ownTranslucency(actor)
}

/**
 * The component a terrain hit names for Average Normal: the terrains are read as one surface, so
 * one component for them all.
 */
const LANDSCAPE = 'landscape'

export function foliageGroundOf(level: Level, files: TerrainFiles): FoliageGround {
  const terrains = enabledTerrains(layersOf(level))
  // Each terrain's own ground, for the slope under the height the topmost one gives.
  const surfaces = new Map(
    terrains.flatMap(terrain => {
      const samples = files.heightmap(terrain.heightmap.assetId)
      const layer: ReliefHeightLayer | null = samples ? { ...terrain, samples } : null
      return layer ? [[terrain.id, scatterGroundOf([layer])] as const] : []
    }),
  )
  const colliders = staticColliders(level, translucentActor)
  const infos = infosOf(level)

  // The terrain the game stands on at a point, found once: `trace` asks it for the height, and
  // `layerWeight` for the layers, of the same point, each channel of a type in a row.
  type Here = { x: number; z: number; top: ReturnType<typeof topmostTerrainAt>; weights?: number[] }
  let last: Here | null = null
  const topAt = (x: number, z: number): Here => {
    if (last?.x === x && last.z === z) return last
    last = { x, z, top: topmostTerrainAt(terrains, files, x, z) }
    return last
  }

  return {
    trace(x, z, filters): GroundHit | null {
      let best: GroundHit | null = null
      const top = filters.landscape ? topAt(x, z).top : null
      const slope = top && surfaces.get(top.terrain.id)?.slopeAt(x, z)
      if (top && slope) {
        best = {
          y: top.height,
          normal: { x: slope.nx, y: slope.ny, z: slope.nz },
          surface: 'landscape',
          component: LANDSCAPE,
        }
      }
      if (filters.staticMesh) {
        const hit = traceStatic(colliders, x, z, filters.translucent)
        // Seen from above, the higher surface is the one a falling seed meets first.
        if (hit && (!best || hit.y > best.y))
          best = { y: hit.y, normal: hit.normal, surface: 'staticMesh', component: hit.actorId }
      }
      return best
    },
    blocked: box => boxBlocked(colliders, box),
    layerWeight(x, z, channel) {
      // The terrain the game stands on there, its layers settled as the drawing settles them,
      // once for the point whichever channel is asked.
      const here = topAt(x, z)
      if (!here.top) return null
      const { terrain } = here.top
      const layers = paintLayersFor(terrain, infos)
      const paint = terrain.groundWeights
        ? (files.groundPaint(terrain.groundWeights.assetId) ?? null)
        : null
      const at = layers.channels.indexOf(channel)
      // A channel that is none of the terrain's layers is read as painted.
      if (at < 0) return paint ? paintWeightAt(paint, terrain, channel, x, z) : 0
      here.weights ??= [...settledWeightsAt(paint, terrain, layers, x, z)]
      return here.weights[at] ?? 0
    },
  }
}
