import { describe, expect, it } from 'vitest'
import { grassType } from '@/features/foliage/foliageDefaults'
import { reliefLayer } from '@/shared/domain/world'
import { emptyLevel } from './factory'
import type { Level } from './level'
import { landscapeBuilt } from './landscapeModule'

const level: Level = {
  ...emptyLevel('Main'),
  world: { layers: [reliefLayer({ assetId: 'Terrain/Hills/height.exr' }, { id: 'hills' })] },
  landscape: { splines: [], splineEdits: [], layerInfos: [] },
  foliage: { types: [], volumes: [], grass: [grassType({ id: 'g' })] },
}

describe('the landscape a world builds', () => {
  it('is the scene itself while the project leaves the terrain on', () => {
    expect(landscapeBuilt(level, undefined)).toBe(level)
    expect(landscapeBuilt(level, { physics: false })).toBe(level)
  })

  // Played and drawn as a scene that never had one; the scene keeps it for the module's return.
  it('is none while the project switches the terrain off, the rest of the scene kept', () => {
    const built = landscapeBuilt(level, { terrain: false })

    expect(built.world).toBeUndefined()
    expect(built.landscape).toBeUndefined()
    expect(built.foliage).toEqual({ types: [], volumes: [], grass: undefined })
    expect(built.actors).toBe(level.actors)
    expect(built.settings).toBe(level.settings)
    expect(level.world?.layers).toHaveLength(1)
    expect(level.foliage?.grass).toHaveLength(1)
  })

  // The foliage view draws a foliage again only when it is another: none made anew at each edit.
  it('keeps one foliage without grass for each foliage, however often it is asked', () => {
    const once = landscapeBuilt(level, { terrain: false }).foliage
    const again = landscapeBuilt({ ...level, actors: [] }, { terrain: false }).foliage

    expect(again).toBe(once)
  })
})
