import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { currentNames, engineFields, engineKey } from './legacyNames'

/** What the engine holds whole by its names: a family's fields, a body's options, the modules. */
const Engine = engineFields(z.record(z.string(), z.unknown()))

describe('what the engine holds, saved under earlier names', () => {
  it('reads its keys and the values it names by key under the current ones', () => {
    const saved = {
      surfaceCache: { surfaceCacheResolution: 1 },
      litFrom: 'forward',
      modules: { pawn: false },
    }
    expect(currentNames(Engine, saved)).toEqual({
      surfaceAtlas: { surfaceAtlasResolution: 1 },
      litFrom: 'lights',
      modules: { avatar: false },
    })
  })

  // The values are found under the key's new name: a key renamed with its values takes both.
  it('reads the values of a key renamed too under the names they took', () => {
    const saved = {
      finalGatherMethod: 'screenProbes',
      hardwareRayTracingLightingMode: 'hitLighting',
    }
    expect(currentNames(Engine, saved)).toEqual({
      finalGatherAlgorithm: 'viewProbes',
      hardwareTraceShadingMode: 'hitShading',
    })
  })

  it('keeps the value saved under the new name where both names were saved', () => {
    const both = { bloomResolutionShare: 2, bloomScreenPercentage: 50 }
    expect(currentNames(Engine, both)).toEqual({ bloomResolutionShare: 2 })
    expect(currentNames(Engine, { bloomScreenPercentage: 50, bloomResolutionShare: 2 })).toEqual({
      bloomResolutionShare: 2,
    })
  })

  it('reads a body saved on the earlier collision channel on the one it took', () => {
    const body = { collision: { objectType: 'pawn', responses: { pawn: 'overlap' } } }
    expect(currentNames(Engine, body)).toEqual({
      collision: { channel: 'avatar', responses: { avatar: 'sense' } },
    })
  })

  // A ragdoll's collision and the channels it is struck by, an arm's probe channel: the engine's
  // channel words wherever its fields hold one; a channel given by its number stays one.
  it('reads every collision word saved before under the one it took', () => {
    const saved = {
      collision: {
        profile: 'Ragdoll',
        enabled: 'physicsOnly',
        responses: { worldStatic: 'block', engineTrace2: 'overlap', 12: 'block' },
      },
      struckBy: ['worldDynamic', 'physicsBody', 3],
      armProbeChannel: 'destructible',
    }
    expect(currentNames(Engine, saved)).toEqual({
      collision: {
        profile: 'ragdoll',
        enabled: 'simulation',
        responses: { scenery: 'stop', reserved2: 'sense', 12: 'stop' },
      },
      struckBy: ['mover', 'prop', 3],
      armProbeChannel: 'breakable',
    })
  })

  it('leaves a collision saved under the new words as it was', () => {
    const body = {
      collision: { profile: 'solid', channel: 'scenery', responses: { sight: 'ignore' } },
      struckBy: ['mover'],
    }
    expect(currentNames(Engine, body)).toBe(body)
  })

  // `__proto__` is any key to a file: written by hand, it would set the copy's prototype instead.
  it('keeps a key saved as __proto__ a key of its own, beside a renamed one', () => {
    const saved: unknown = JSON.parse(
      '{"__proto__": {"polluted": true}, "bloomScreenPercentage": 50}',
    )
    const read = currentNames(Engine, saved)
    expect(Object.getPrototypeOf(read)).toBe(Object.prototype)
    expect(Object.hasOwn(Object(read), '__proto__')).toBe(true)
    expect(read).toHaveProperty('bloomResolutionShare', 50)
    expect(read).not.toHaveProperty('polluted')
  })
})

describe('a document saved under earlier names, read by its schema', () => {
  const Kind = z.enum(['mesh', 'armCamera'])
  const Document = z.object({
    kind: Kind,
    player: z.object({ avatar: z.string().optional() }),
    engine: Engine.optional(),
    track: z.object({ field: engineKey(z.string()) }),
    props: z.record(z.string(), z.unknown()),
    tags: z.array(z.string()),
  })

  it('renames a key to the one its object names, a word to the one its list takes', () => {
    const saved = {
      kind: 'springArm',
      player: { pawn: 'Avatars/Hero.avatar.json' },
      engine: { bloomScreenPercentage: 50 },
      track: { field: 'renderCustomDepth' },
      props: {},
      tags: [],
    }
    expect(currentNames(Document, saved)).toEqual({
      kind: 'armCamera',
      player: { avatar: 'Avatars/Hero.avatar.json' },
      engine: { bloomResolutionShare: 50 },
      track: { field: 'renderMarkedDepth' },
      props: {},
      tags: [],
    })
  })

  // Every depth was renamed once, a script's props and free text with it: `pawn` became `avatar`.
  it('leaves what the user wrote as it is, whatever its words', () => {
    const saved = {
      kind: 'mesh',
      player: {},
      track: { field: 'intensity' },
      props: { pawn: 'Hero', kind: 'pawn', objectType: 'pawn', targetFps: 30 },
      tags: ['springArm', 'pawn'],
    }
    expect(currentNames(Document, saved)).toEqual(saved)
  })

  it('renames no key to one its object does not name', () => {
    const Loose = z.object({ name: z.string() }).loose()
    const saved = { name: 'Hero', pawn: 'x', bloomScreenPercentage: 50 }
    expect(currentNames(Loose, saved)).toEqual(saved)
  })

  it('reads a union by the option its renamed discriminator names', () => {
    const Actor = z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('mesh'), engine: Engine.optional() }),
      z.object({ kind: z.literal('armCamera'), character: Engine.optional() }),
    ])
    expect(
      currentNames(z.array(Actor), [{ kind: 'springArm', character: { capsuleShadows: true } }]),
    ).toEqual([{ kind: 'armCamera', character: { bodyShadows: true } }])
  })

  it('renames the keys of a record keyed by a list of words', () => {
    const Modules = z.record(z.enum(['avatar', 'sky']), z.boolean())
    expect(currentNames(Modules, { pawn: false, sky: true })).toEqual({ avatar: false, sky: true })
  })

  // A file is read once, then checked by its schema: what holds no earlier name is copied never.
  it('answers what holds no earlier name itself, never a copy, at every depth', () => {
    const current = {
      kind: 'armCamera',
      player: { avatar: 'Avatars/Hero.avatar.json' },
      engine: { bloomResolutionShare: 2, surfaceAtlas: { surfaceAtlasResolution: 1 } },
      track: { field: 'intensity' },
      props: { pawn: 'Hero' },
      tags: ['a'],
    }
    expect(currentNames(Document, current)).toBe(current)
    const renamed = currentNames(Document, { ...current, player: { pawn: 'x' } })
    expect(renamed).toMatchObject({ player: { avatar: 'x' } })
    expect(Reflect.get(Object(renamed), 'engine')).toBe(current.engine)
    expect(Reflect.get(Object(renamed), 'props')).toBe(current.props)
    expect(currentNames(Document, null)).toBeNull()
  })
})
