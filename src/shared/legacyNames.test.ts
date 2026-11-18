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

  // A file is read twice, by its reader then by its schema, each setting at each read.
  it('answers what holds no earlier name itself, never a copy, at every depth', () => {
    const values = { bloomResolutionShare: 2, surfaceAtlas: { surfaceAtlasResolution: 1 } }
    const current = { engine: { values }, actors: [{ kind: 'armCamera' }], tags: ['a'] }
    expect(withCurrentNames(current)).toBe(current)
    const renamed = withCurrentNames({ ...current, modules: { pawn: false } })
    expect(renamed).toMatchObject({ modules: { avatar: false } })
    expect(Reflect.get(Object(renamed), 'engine')).toBe(current.engine)
    expect(Reflect.get(Object(renamed), 'actors')).toBe(current.actors)
  })

  it('reads a body saved on the earlier collision channel on the one it took', () => {
    const body = { collision: { objectType: 'pawn', responses: { pawn: 'overlap' } } }
    expect(withCurrentNames(body)).toEqual({
      collision: { objectType: 'avatar', responses: { avatar: 'overlap' } },
    })
  })

  // `__proto__` is any key to a file: written by hand, it would set the copy's prototype instead.
  it('keeps a key saved as __proto__ a key of its own, beside a renamed one', () => {
    const saved: unknown = JSON.parse('{"__proto__": {"polluted": true}, "pawns": "Pawns"}')
    const read = withCurrentNames(saved)
    expect(Object.getPrototypeOf(read)).toBe(Object.prototype)
    expect(Object.hasOwn(Object(read), '__proto__')).toBe(true)
    expect(read).toHaveProperty('avatars', 'Pawns')
    expect(read).not.toHaveProperty('polluted')
  })
})
