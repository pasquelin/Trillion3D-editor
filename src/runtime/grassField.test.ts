import { describe, expect, it } from 'vitest'
import { createCellEdit } from '@/model/foliageInstances'
import type { FoliageGround } from './foliageGround'
import { grassType, grassVariety } from '@/features/foliage/foliageDefaults'
import { grownCell } from './grassField'

/** Flat ground whose red layer is painted on x < 16 only. */
const ground: FoliageGround = {
  trace: () => ({ y: 2, normal: { x: 0, y: 1, z: 0 }, surface: 'landscape' }),
  layerWeight: (x, _z, channel) => (channel === 'r' && x < 16 ? 1 : 0),
}

const meadow = grassType({
  id: 'meadow',
  layer: 'r',
  varieties: [grassVariety({ mesh: 'Models/Blade/native/full/manifest.json', density: 100 })],
})

describe('the grass of a paint layer', () => {
  it('grows where its layer is painted, at the variety’s density, on the ground', () => {
    const variety = meadow.varieties[0]
    if (!variety) throw new Error('no variety')
    const chunk = grownCell(meadow, variety, 0, 0, 0, ground)
    const grown = chunk
      ? createCellEdit({ chunks: [chunk] })
          .all()
          .map(({ instance }) => instance)
      : []
    // Half the 32 m cell is painted, one blade a square metre: about 512.
    expect(grown.length).toBeGreaterThan(450)
    expect(grown.length).toBeLessThan(560)
    expect(grown.every(instance => instance.x < 16 && instance.y === 2)).toBe(true)
  })

  it('grows the same cell the same way every time', () => {
    const variety = meadow.varieties[0]
    if (!variety) throw new Error('no variety')
    const first = grownCell(meadow, variety, 0, 3, 4, ground)
    const again = grownCell(meadow, variety, 0, 3, 4, ground)
    expect(again?.payload).toBe(first?.payload)
  })

  it('grows nothing on another layer', () => {
    const elsewhere = grassType({ ...meadow, layer: 'g' })
    const variety = meadow.varieties[0]
    if (!variety) throw new Error('no variety')
    expect(grownCell(elsewhere, variety, 0, 0, 0, ground)).toBeNull()
  })
})
