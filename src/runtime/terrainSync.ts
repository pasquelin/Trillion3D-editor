import type { Object3D } from 'trillion3d'
import type { GrassType } from '@/model/foliage'
import type { Level } from '@/model/level'
import { infosOf, type LayerInfo } from '@/model/landscape'
import type { WorldLayer } from '@/model/world'
import { createScatterSurface } from './scatterSurface'
import { createTerrainSurface, type TerrainSurfaceHost } from './terrainSurface'

/**
 * A level's world layers as engine objects, beside its actors (`levelSync.ts`): the terrains, the
 * blades of their grass and the scatters. The editor's viewport, the play mode and every exported game share it, so the
 * terrain the editor shows is the one the game draws and walks on.
 */
type WorldLayersHost = TerrainSurfaceHost & Parameters<typeof createScatterSurface>[1]

/** The layers of a level with none — its landscape left unbuilt included: one list, by identity. */
const NO_LAYERS: readonly WorldLayer[] = Object.freeze([])
/** The grass of a level with none, its landscape left unbuilt included (`landscapeBuilt`). */
const NO_GRASS: readonly GrassType[] = Object.freeze([])

export function createWorldLayersSync(root: Object3D, host: WorldLayersHost) {
  const terrain = createTerrainSurface(root, host)
  const scatter = createScatterSurface(root, host)
  let applied: readonly WorldLayer[] | null = null
  let appliedInfos: readonly LayerInfo[] | null = null

  return {
    terrain,
    scatter,
    /**
     * Cheap when nothing moved: the layers list and the Layer Infos are compared by identity (an
     * edit replaces them). The infos name the terrain's paint layers' blend and physical material.
     */
    sync(level: Level) {
      // The grass's blades, the engine's on each terrain: the editor's view and the game alike.
      terrain.grass(level.foliage?.grass ?? NO_GRASS)
      const layers = level.world?.layers ?? NO_LAYERS
      const infos = infosOf(level)
      if (layers === applied && infos === appliedInfos) return
      const sameLayers = layers === applied
      applied = layers
      appliedInfos = infos
      terrain.sync(layers, infos)
      if (!sameLayers) scatter.sync(layers)
    },
    /** Waits for the terrains to be made: in a game, their components are what bodies stand on. */
    ready: (level: Level): Promise<void> =>
      terrain.ready(level.world?.layers ?? [], infosOf(level)),
    dispose() {
      terrain.dispose()
      scatter.dispose()
    },
  }
}

export type WorldLayersSync = ReturnType<typeof createWorldLayersSync>
