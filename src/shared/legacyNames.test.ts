import { describe, expect, it } from 'vitest'
import { withCurrentNames } from './legacyNames'

describe('a project file saved under earlier names', () => {
  it('reads its keys and the values it names by key under the current ones', () => {
    const saved = {
      kind: 'springArm',
      player: { pawn: 'Pawns/Hero.pawn.json' },
      engine: { surfaceCache: { surfaceCacheResolution: 1 }, litFrom: 'forward' },
      modules: { pawn: false },
    }
    expect(withCurrentNames(saved)).toEqual({
      kind: 'armCamera',
      player: { avatar: 'Pawns/Hero.pawn.json' },
      engine: { surfaceAtlas: { surfaceAtlasResolution: 1 }, litFrom: 'lights' },
      modules: { avatar: false },
    })
  })

  // The values are found under the key's new name: a key renamed with its values takes both.
  it('reads the values of a key renamed too under the names they took', () => {
    const saved = {
      finalGatherMethod: 'screenProbes',
      hardwareRayTracingLightingMode: 'hitLighting',
    }
    expect(withCurrentNames(saved)).toEqual({
      finalGatherAlgorithm: 'viewProbes',
      hardwareTraceShadingMode: 'hitShading',
    })
  })

  it('keeps the value saved under the new name where both names were saved', () => {
    const both = { bloomResolutionShare: 2, bloomScreenPercentage: 50 }
    expect(withCurrentNames(both)).toEqual({ bloomResolutionShare: 2 })
    expect(withCurrentNames({ bloomScreenPercentage: 50, bloomResolutionShare: 2 })).toEqual({
      bloomResolutionShare: 2,
    })
  })

  it('leaves what is already current, the arrays and the text people typed as they are', () => {
    const current = { name: 'pawn', tags: ['springArm'], actors: [{ kind: 'armCamera' }] }
    expect(withCurrentNames(current)).toEqual(current)
    expect(withCurrentNames(null)).toBeNull()
  })
})
