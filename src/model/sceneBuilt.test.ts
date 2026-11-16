import { describe, expect, it } from 'vitest'
import { grassType } from '@/features/foliage/foliageDefaults'
import { reliefLayer } from '@/shared/domain/world'
import { ofKind } from '@/testing/actor-fixtures'
import { emptyLevel } from './factory'
import type { Level } from './level'
import { sceneBuilt } from './sceneBuilt'

/**
 * The scene a world builds under its project's word on the modules: every module's decision made
 * on it in turn, the same object for the same scene under the same word.
 */

const level: Level = {
  ...emptyLevel('Main'),
  actors: [ofKind('model', { id: 'walker', animation: { mode: 'graph' } })],
  world: { layers: [reliefLayer({ assetId: 'Terrain/Hills/height.exr' }, { id: 'hills' })] },
  foliage: { types: [], volumes: [], grass: [grassType({ id: 'g' })] },
}

describe('the scene a world builds', () => {
  it('is the scene itself while the project leaves every module on', () => {
    expect(sceneBuilt(level, undefined)).toBe(level)
    expect(sceneBuilt(level, { physics: false })).toBe(level)
  })

  it('is made by every module’s decision, the scene kept whole', () => {
    const built = sceneBuilt(level, { terrain: false, animation: false })

    expect(built.world).toBeUndefined()
    expect(built.foliage?.grass).toBeUndefined()
    expect(built.actors[0]).not.toHaveProperty('animation')
    expect(level.world?.layers).toHaveLength(1)
    expect(level.actors[0]).toHaveProperty('animation')
  })

  // The effects' decision is made with the others: a camera's focus plane drawn nowhere.
  it('draws no focus plane while the effects are off, the camera keeping it', () => {
    const shot = ofKind('camera', { id: 'shot', focusPlane: true })
    const filmed = { ...level, actors: [shot] }

    expect(sceneBuilt(filmed, { effects: false }).actors[0]).not.toHaveProperty('focusPlane')
    expect(sceneBuilt(filmed, undefined)).toBe(filmed)
    expect(shot.focusPlane).toBe(true)
  })

  // A world told the same scene builds nothing again.
  it('is one object for the same scene under the same word, another under another', () => {
    const once = sceneBuilt(level, { terrain: false })

    expect(sceneBuilt(level, { physics: true, terrain: false })).toBe(once)
    expect(sceneBuilt(level, { animation: false })).not.toBe(once)
  })

  // What draws the terrain and the foliage reads the actors by their list: an edit that left them
  // as they were — a terrain painted — leaves them so.
  it('keeps one list of still actors for each list of actors', () => {
    expect(sceneBuilt({ ...level }, { animation: false }).actors).toBe(
      sceneBuilt(level, { animation: false }).actors,
    )
  })
})
