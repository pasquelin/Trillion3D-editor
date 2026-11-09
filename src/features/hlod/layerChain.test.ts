import { describe, expect, it } from 'vitest'
import { walkChain } from '@/features/compile/hlodModel'
import { engineChainsIn, layerLevels } from './layerChain'

const layer = (path: string, builder: string, parent?: string) => ({
  path,
  builder,
  ...(parent ? { parent } : {}),
})

/** The first engine chain found, as a scene takes it. */
const firstChain = (layers: Parameters<typeof engineChainsIn>[0]) =>
  engineChainsIn(layers)[0] ?? null

const CHAIN = [
  layer('HLOD/hlod0.hlod.json', 'instanced', 'HLOD/hlod1.hlod.json'),
  layer('HLOD/hlod1.hlod.json', 'merge', 'HLOD/hlod2.hlod.json'),
  layer('HLOD/hlod2.hlod.json', 'merge', 'HLOD/hlod3.hlod.json'),
  layer('HLOD/hlod3.hlod.json', 'merge'),
]

describe('the engine’s chain in a project', () => {
  it('is found again, nearest first, for the scene to take back', () => {
    expect(firstChain([layer('HLOD/Allégé.hlod.json', 'instanced'), ...CHAIN])).toEqual(
      CHAIN.map(one => one.path),
    )
  })

  it('is found under the names a taken name gets, never under a chain of the project’s own', () => {
    const renamed = (from: string, to: string) =>
      CHAIN.map(one => ({
        ...one,
        path: one.path.replace(from, to),
        ...(one.parent ? { parent: one.parent.replace(from, to) } : {}),
      }))
    const again = renamed('.hlod.json', '-2.hlod.json')
    const rocks = renamed('/hlod', '/Rocks')

    expect(firstChain(again)).toEqual(again.map(one => one.path))
    expect(firstChain(rocks)).toBeNull()
  })

  it('is none once a layer of the project’s own builds on it, its far end shared', () => {
    const trees = layer('HLOD/Trees.hlod.json', 'instanced', 'HLOD/hlod0.hlod.json')
    const rocks = layer('HLOD/Rocks.hlod.json', 'merge', 'HLOD/hlod2.hlod.json')

    expect(firstChain([trees, ...CHAIN])).toBeNull()
    expect(firstChain([rocks, ...CHAIN])).toBeNull()
  })

  it('is none when a chain differs by a builder, a missing layer or a link', () => {
    expect(firstChain(CHAIN.slice(0, 3))).toBeNull()
    expect(
      firstChain([...CHAIN.slice(0, 3), layer('HLOD/hlod3.hlod.json', 'approximate')]),
    ).toBeNull()
    expect(
      firstChain([
        ...CHAIN.slice(0, 3),
        layer('HLOD/hlod3.hlod.json', 'merge', 'HLOD/gone.hlod.json'),
      ]),
    ).toBeNull()
  })
})

describe('a walk up a chain of layers', () => {
  const layers: Record<string, { parent?: string }> = {
    a: { parent: 'b' },
    b: { parent: 'c' },
    c: {},
    x: { parent: 'y' },
    y: { parent: 'x' },
  }
  const layerOf = (path: string) => layers[path]

  it('stops past the top, on a layer it comes back to, or on one it does not know', () => {
    expect(walkChain('a', layerOf)).toEqual({ chain: ['a', 'b', 'c'], next: null })
    expect(walkChain('x', layerOf)).toEqual({ chain: ['x', 'y'], next: 'x' })
    expect(walkChain('gone', layerOf)).toEqual({ chain: [], next: 'gone' })
  })
})

describe('the levels of a scene’s layers', () => {
  const byPath = new Map(CHAIN.map(one => [one.path, one]))
  const linkOf = (path: string) => byPath.get(path)

  it('give each layer its deepest step from any layer the scene takes', () => {
    // The scene's default is hlod0; an actor takes hlod1: hlod1 stays level 1, hlod3 level 3.
    const levels = layerLevels(['HLOD/hlod0.hlod.json', 'HLOD/hlod1.hlod.json'], linkOf)

    expect(CHAIN.map(one => levels.get(one.path))).toEqual([0, 1, 2, 3])
  })

  it('push a chain one level farther when a layer of an actor builds on its head', () => {
    byPath.set(
      'HLOD/Trees.hlod.json',
      layer('HLOD/Trees.hlod.json', 'instanced', 'HLOD/hlod0.hlod.json'),
    )
    const levels = layerLevels(['HLOD/hlod0.hlod.json', 'HLOD/Trees.hlod.json'], linkOf)

    expect(levels.get('HLOD/Trees.hlod.json')).toBe(0)
    expect(CHAIN.map(one => levels.get(one.path))).toEqual([1, 2, 3, 4])
  })
})
