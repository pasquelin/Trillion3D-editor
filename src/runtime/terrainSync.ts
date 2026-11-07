import type { Object3D } from 'trillion3d'
import type { Level } from '@/model/level'
import type { WorldLayer } from '@/model/world'
import { createScatterSurface } from './scatterSurface'
import { createTerrainSurface, type TerrainSurfaceHost } from './terrainSurface'

/**
 * A level's world layers as engine objects, beside its actors (`levelSync.ts`): the terrains and
 * the scatters. The editor's viewport, the play mode and every exported game share it, so the
 * terrain the editor shows is the one the game draws and walks on.
 */
type WorldLayersHost = TerrainSurfaceHost & Parameters<typeof createScatterSurface>[1]

export function createWorldLayersSync(root: Object3D, host: WorldLayersHost) {
  const terrain = createTerrainSurface(root, host)
  const scatter = createScatterSurface(root, host)
  let applied: readonly WorldLayer[] | null = null

  return {
    terrain,
    scatter,
    /** Cheap when nothing moved: the layers list is compared by identity, as every edit replaces it. */
    sync(level: Level) {
      const layers = level.world?.layers ?? []
      if (layers === applied) return
      applied = layers
      terrain.sync(layers)
      scatter.sync(layers)
    },
    /**
     * Waits for the terrains, then makes each chunk a static body of the world's physics: the
     * engine has no heightfield shape yet, so a chunk is felt by its own triangles.
     */
    async makeBodies(level: Level): Promise<void> {
      await terrain.ready(level.world?.layers ?? [])
      for (const mesh of terrain.meshes())
        mesh.physics = { type: 'static', shape: { type: 'triangles' } }
    },
    dispose() {
      terrain.dispose()
      scatter.dispose()
    },
  }
}

export type WorldLayersSync = ReturnType<typeof createWorldLayersSync>
