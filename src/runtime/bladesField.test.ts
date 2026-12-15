import { describe, expect, it, vi } from 'vitest'
import type { Terrain, TerrainGrassOptions } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { bladesVariety, grassType, grassVariety } from '@/features/foliage/foliageDefaults'
import { bladesOptions, createBladesField } from './bladesField'

const MESH = 'Models/Blade/native/full/manifest.json'

describe('a grass type’s blades as the engine takes them', () => {
  it('gives the engine’s own variety of blades, its type’s layer, name and scaling', () => {
    const lawn = grassType({
      id: 'lawn',
      layer: 'g',
      enableDensityScaling: false,
      varieties: [
        grassVariety({ mesh: MESH }),
        bladesVariety({ density: 4000, castShadow: false }),
      ],
    })
    const { kind: _kind, ...engine } = bladesVariety({ density: 4000, castShadow: false })
    expect(bladesOptions(lawn, ['r', 'g'])).toEqual({
      layer: 'g',
      name: 'lawn',
      enableDensityScaling: false,
      varieties: [engine],
    })
  })

  it('keeps a variety’s own density scaling, and its height layer where the terrain paints it', () => {
    const variety = bladesVariety({ enableDensityScaling: false, blades: { heightLayer: 'b' } })
    const lawn = grassType({ id: 'lawn', layer: 'r', varieties: [variety] })
    expect(bladesOptions(lawn, ['r', 'b'])?.varieties[0]).toMatchObject({
      enableDensityScaling: false,
      blades: { heightLayer: 'b' },
    })
    // A terrain that does not paint it: no height layer, which the engine would refuse.
    const [left] = bladesOptions(lawn, ['r'])?.varieties ?? []
    expect(left && 'blades' in left ? left.blades : null).not.toHaveProperty('heightLayer')
  })

  it('grows none for a hidden type, a layer the terrain does not paint, or models alone', () => {
    const blades = [bladesVariety()]
    expect(bladesOptions(grassType({ id: 'a', enabled: false, varieties: blades }), ['r'])).toBe(
      null,
    )
    expect(bladesOptions(grassType({ id: 'b', layer: 'g', varieties: blades }), ['r'])).toBe(null)
    const models = grassType({ id: 'c', varieties: [grassVariety({ mesh: MESH })] })
    expect(bladesOptions(models, ['r'])).toBe(null)
  })
})

describe('the blades over the terrains', () => {
  /** An engine whose grass lands when `land` says, each handle telling its disposal. */
  function engineOf(land: Promise<void> = Promise.resolve(), refuse = false) {
    const grown: { terrain: unknown; options: TerrainGrassOptions; dispose: () => void }[] = []
    const grass = vi.fn(async (_world: unknown, terrain: unknown, options: TerrainGrassOptions) => {
      await land
      if (refuse) throw new Error('INVALID_GRASS')
      const one = { terrain, options, dispose: vi.fn() }
      grown.push(one)
      return one
    })
    // as: the one member the blades reach
    const engine = { terrain: { grass } } as unknown as Engine
    return { engine, grass, grown }
  }
  // as: the blades hand terrains to the engine and read nothing of them
  const land = { name: 'land' } as unknown as Terrain
  const other = { name: 'other' } as unknown as Terrain
  const lawn = grassType({ id: 'lawn', varieties: [bladesVariety()] })
  const settle = () => new Promise(resolve => setTimeout(resolve, 0))
  const fieldOf = (engine: Engine, warn = vi.fn()) =>
    createBladesField({ engine, world: { name: 'world' } as never, onChange() {}, warn }) // as: never read

  it('grows each type on each terrain once, and again only for what changed', async () => {
    const { engine, grass, grown } = engineOf()
    const field = fieldOf(engine)
    field.sync([{ id: 't', terrain: land, layers: ['r'] }], [lawn])
    field.sync([{ id: 't', terrain: land, layers: ['r'] }], [lawn])
    await settle()
    expect(grass).toHaveBeenCalledTimes(1)
    expect(grown[0]?.terrain).toBe(land)
    // Another density: let go and grown again; another terrain under the same id too.
    const denser = { ...lawn, varieties: [bladesVariety({ density: 9000 })] }
    field.sync([{ id: 't', terrain: land, layers: ['r'] }], [denser])
    await settle()
    expect(grown[0]?.dispose).toHaveBeenCalledTimes(1)
    field.sync([{ id: 't', terrain: other, layers: ['r'] }], [denser])
    await settle()
    expect(grown.map(one => one.terrain)).toEqual([land, land, other])
    expect(grown[1]?.dispose).toHaveBeenCalledTimes(1)
    field.dispose()
    expect(grown[2]?.dispose).toHaveBeenCalledTimes(1)
  })

  it('lets go at once what lands after it was let go', async () => {
    let landed = () => {}
    const { engine, grown } = engineOf(new Promise(resolve => (landed = resolve)))
    const field = fieldOf(engine)
    field.sync([{ id: 't', terrain: land, layers: ['r'] }], [lawn])
    field.sync([{ id: 't', terrain: land, layers: ['r'] }], [])
    landed()
    await settle()
    expect(grown[0]?.dispose).toHaveBeenCalledTimes(1)
  })

  it('says a refusal of the engine', async () => {
    const { engine } = engineOf(Promise.resolve(), true)
    const warn = vi.fn()
    fieldOf(engine, warn).sync([{ id: 't', terrain: land, layers: ['r'] }], [lawn])
    await settle()
    expect(warn).toHaveBeenCalledWith('grass lawn: INVALID_GRASS')
  })
})
