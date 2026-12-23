import { describe, expect, it, vi } from 'vitest'
import type { Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { cellFloats, F, instanceCount } from '@/model/foliageInstances'
import { reliefLayer } from '@/shared/domain/world'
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

  /** A plateau 10 m high under a layer of props, its heights read when the test says. */
  function onPlateau() {
    const plateau = reliefLayer(
      { assetId: 'Terrain/T/height.exr' },
      {
        id: 't',
        name: 'Plateau',
        origin: { x: 0, z: 0 },
        size: { x: 100, z: 100 },
        elevation: { min: 0, max: 10 },
      },
    )
    const props = scatterLayer({
      id: 'rocks',
      assets: [{ assetId: 'Models/A/native/full/manifest.json', weight: 1 }],
      origin: { x: 0, z: 0 },
      size: { x: 100, z: 100 },
      rules: { ...DEFAULT_SCATTER_RULES, density: 0.1 },
    })
    const files = createTerrainFiles(async () => new Uint8Array())
    let land = (): void => {}
    const read = new Promise<void>(resolve => (land = resolve))
    const samples = { width: 2, height: 2, values: new Float32Array(4).fill(1) }
    const slow = {
      ...files,
      loadHeightmap: async (path: string) => {
        await read
        files.putHeightmap(path, samples)
        return samples
      },
    }
    const surface = createScatterSurface({} as Object3D, { ...host, files: slow }) // never touched
    const heard: (readonly DrawnSet[])[] = []
    surface.onPlaced(sets => heard.push(sets))
    surface.sync([plateau, props])
    return { surface, heard, land, layers: [plateau, props], props }
  }
  const turn = () => new Promise(resolve => setTimeout(resolve, 5))

  it('places its props on the terrain once its heights are read, never at 0 before', async () => {
    const { surface, heard, land, layers, props } = onPlateau()
    await turn()
    expect(heard.flat()).toEqual([])
    land()
    await vi.waitFor(() => expect(heard.flat()).toHaveLength(1))
    expect(surface.poses(props, layers)[0]?.y).toBeGreaterThan(5)
    const chunk = heard.flat()[0]?.instances.chunks[0]
    expect(chunk && cellFloats(chunk)[F.y]).toBeGreaterThan(5)
    surface.dispose()
  })

  it('places nothing once let go while the heights were read', async () => {
    const { surface, heard, land } = onPlateau()
    await turn()
    surface.dispose()
    const told = heard.length
    land()
    await turn()
    expect(heard).toHaveLength(told)
  })
})
