import { describe, expect, it, vi } from 'vitest'
import type { Engine } from '@/engine/loadEngine'
import { grassVariety, grassType } from '@/features/foliage/foliageDefaults'
import { emptyLevel } from '@/model/factory'
import type { Level } from '@/model/level'
import { Project } from '@/model/project'
import { reliefLayer } from '@/shared/domain/world'
import { playedLevel } from './gameSettings'
import type { TerrainFiles } from './terrainFiles'
import { createWorldLayersSync } from './terrainSync'

/**
 * A game's landscape under its project's word on the terrain: switched off, the engine — which
 * refuses a terrain then (`MODULE_OFF`) — is asked for none, and no file of it is read; the scene
 * keeps it all.
 */

const HEIGHTS = 'Terrain/Hills/height.exr'

const projectOf = (modules?: Record<string, boolean>) =>
  Project.parse({
    format: 't3d-project',
    version: 1,
    id: 'terrain',
    name: 'Terrain',
    description: '',
    startLevel: 'Scenes/Main.scene.json',
    created: 1,
    template: 'blank',
    ...(modules && { modules }),
  })

/** A scene with a terrain, and grass grown on its paint. */
const hilly = (): Level => ({
  ...emptyLevel('Main'),
  world: { layers: [reliefLayer({ assetId: HEIGHTS }, { id: 'hills' })] },
  foliage: {
    types: [],
    volumes: [],
    grass: [grassType({ id: 'g', varieties: [grassVariety({ mesh: 'Models/Blades.glb' })] })],
  },
})

/** A game's landscape on an engine that refuses every terrain, as it does with the module off. */
function landscape() {
  const create = vi.fn(async () => {
    throw new Error('MODULE_OFF')
  })
  const node = () => ({ name: '', add() {}, destroy() {} })
  // as: the few members a landscape reaches before it asks the engine for a terrain
  const engine = {
    object: { group: node },
    math: { color: () => ({ r: 1, g: 1, b: 1 }) },
    terrain: { create },
  } as unknown as Engine
  const loadHeightmap = vi.fn(async () => {})
  // as: a heightmap not read yet, then read
  const files = { heightmap: () => null, loadHeightmap } as unknown as TerrainFiles
  const warned: string[] = []
  // as: fakes stand for the engine's root node, its world and its scene
  const layers = createWorldLayersSync(node() as never, {
    engine,
    world: { invalidate() {} } as never,
    scene: { load: async () => node() } as never,
    assets: {} as never,
    files,
    editor: false,
    onChange() {},
    warn: text => warned.push(text),
  })
  return { layers, create, loadHeightmap, warned }
}

describe('a game’s landscape while the project switches the terrain off', () => {
  it('asks the engine for no terrain and reads none of its files', async () => {
    const level = hilly()
    const played = playedLevel(projectOf({ terrain: false }), level)
    const { layers, create, loadHeightmap, warned } = landscape()

    layers.sync(played)
    await layers.ready(played)

    expect(create).not.toHaveBeenCalled()
    expect(loadHeightmap).not.toHaveBeenCalled()
    expect(warned).toEqual([])
    // Played as a scene without one; the scene itself keeps its terrain and its grass.
    expect(played.world).toBeUndefined()
    expect(played.foliage?.grass).toBeUndefined()
    expect(level.world?.layers).toHaveLength(1)
    expect(level.foliage?.grass).toHaveLength(1)
  })

  it('reads its terrain once the project leaves the terrain on', async () => {
    const played = playedLevel(projectOf(undefined), hilly())
    const { layers, loadHeightmap } = landscape()

    layers.sync(played)
    await layers.ready(played)

    expect(loadHeightmap).toHaveBeenCalledWith(HEIGHTS)
  })
})
