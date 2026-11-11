import { describe, expect, it, vi } from 'vitest'
import type { Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { instanceCount } from '@/model/foliageInstances'
import { DEFAULT_SCATTER_RULES, scatterLayer } from '@/shared/domain/scatter'
import { createTerrainFiles } from './terrainFiles'
import type { DrawnSet } from './foliageSurface'
import { createScatterSurface, SCATTER_DRAW_CAP } from './scatterSurface'
import { NO_ASSETS } from '@/testing/assets-fixtures'

/** The surface draws nothing itself any more: the host's engine is never reached. */
const host = {
  // Never called: a fake only the types need.
  engine: {} as Engine,
  scene: { load: () => Promise.reject(new Error('not drawn here')) },
  assets: NO_ASSETS,
  files: createTerrainFiles(async () => new Uint8Array()),
  onChange: () => {},
  warn: () => {},
}

describe('the scatter, drawn by the foliage cells', () => {
  it('hands every pose of a layer to the renderer, one set per model, past the old cap', () => {
    vi.useFakeTimers()
    const layer = scatterLayer({
      id: 'grass',
      assets: [
        { assetId: 'Models/A/native/full/manifest.json', weight: 1 },
        { assetId: 'Models/B/native/full/manifest.json', weight: 1 },
      ],
      origin: { x: 0, z: 0 },
      size: { x: 100, z: 100 },
      rules: { ...DEFAULT_SCATTER_RULES, density: 2, spacing: 0.5 },
    })
    // Unused by the surface now that it only places: the root is never touched.
    const surface = createScatterSurface({} as Object3D, host)
    let sets: readonly DrawnSet[] = []
    surface.onPlaced(next => (sets = next))
    surface.sync([layer])
    vi.runAllTimers()
    const total = sets.reduce((sum, set) => sum + instanceCount(set.instances), 0)
    expect(total).toBe(surface.poses(layer, [layer]).length)
    expect(total).toBeGreaterThan(SCATTER_DRAW_CAP)
    expect(sets.map(set => set.mesh).sort()).toEqual([
      'Models/A/native/full/manifest.json',
      'Models/B/native/full/manifest.json',
    ])
    surface.dispose()
    expect(sets).toEqual([])
    vi.useRealTimers()
  })
})
