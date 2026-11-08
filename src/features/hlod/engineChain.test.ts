import { describe, expect, it } from 'vitest'
import { engineChainIn } from './engineChain'

const layer = (path: string, builder: string, parent: string | null = null) => ({
  path,
  builder,
  parent,
})

const CHAIN = [
  layer('HLOD/hlod0.hlod.json', 'instanced', 'HLOD/hlod1.hlod.json'),
  layer('HLOD/hlod1.hlod.json', 'merge', 'HLOD/hlod2.hlod.json'),
  layer('HLOD/hlod2.hlod.json', 'merge', 'HLOD/hlod3.hlod.json'),
  layer('HLOD/hlod3.hlod.json', 'merge'),
]

describe('the engine’s chain in a project', () => {
  it('is found again, nearest first, for the scene to take back', () => {
    expect(engineChainIn([layer('HLOD/Allégé.hlod.json', 'instanced'), ...CHAIN])).toEqual(
      CHAIN.map(one => one.path),
    )
  })

  it('is none when a chain differs by a builder, a missing layer or a link', () => {
    expect(engineChainIn(CHAIN.slice(0, 3))).toBeNull()
    expect(
      engineChainIn([...CHAIN.slice(0, 3), layer('HLOD/hlod3.hlod.json', 'approximate')]),
    ).toBeNull()
    expect(engineChainIn([{ path: 'HLOD/broken.hlod.json', problem: 'does not read' }])).toBeNull()
    expect(
      engineChainIn([
        ...CHAIN.slice(0, 3),
        layer('HLOD/hlod3.hlod.json', 'merge', 'HLOD/gone.hlod.json'),
      ]),
    ).toBeNull()
  })
})
