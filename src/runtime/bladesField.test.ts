import { describe, expect, it, vi, type Mock } from 'vitest'
import type { GrassBladesChanges, Terrain, TerrainGrassOptions } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { GRASS_BLADE_DEFAULTS } from '#engine/packages/sdk-browser/src/modules/terrain/grass/varietyDefaults.ts'
import { bladesVariety, grassType, grassVariety } from '@/features/foliage/foliageDefaults'
import type { GrassType } from '@/model/foliage'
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

  it('gives the engine whether the objects over the blades clear them, on by default', () => {
    const [kept] =
      bladesOptions(grassType({ id: 'a', varieties: [bladesVariety()] }), ['r'])?.varieties ?? []
    expect(kept).toMatchObject({ clearUnderObjects: true })
    const open = grassType({ id: 'b', varieties: [bladesVariety({ clearUnderObjects: false })] })
    const [left] = bladesOptions(open, ['r'])?.varieties ?? []
    expect(left).toMatchObject({ clearUnderObjects: false })
  })

  it('gives the engine the wake a step leaves in the blades, at its defaults left alone', () => {
    /** The blades the engine is given for a type growing `variety` alone. */
    const bladesOf = (variety: ReturnType<typeof bladesVariety>) => {
      const [given] =
        bladesOptions(grassType({ id: 'a', varieties: [variety] }), ['r'])?.varieties ?? []
      return given && 'blades' in given ? given.blades : null
    }
    const { trampleHold, trampleDuration, trampleDepth } = GRASS_BLADE_DEFAULTS.blades
    expect(bladesOf(bladesVariety())).toMatchObject({ trampleHold, trampleDuration, trampleDepth })
    const trodden = { trampleHold: 1, trampleDuration: 3, trampleDepth: 0.4 }
    expect(bladesOf(bladesVariety({ blades: trodden }))).toMatchObject(trodden)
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

  it('draws every blade where all are drawn, each variety unthinned, the grass’s word kept', () => {
    const lawn = grassType({
      id: 'lawn',
      varieties: [bladesVariety(), bladesVariety({ enableDensityScaling: true })],
    })
    const options = bladesOptions(lawn, ['r'], true)
    expect(options?.enableDensityScaling).toBe(true)
    expect(
      options?.varieties.map(variety =>
        'blades' in variety ? variety.enableDensityScaling : null,
      ),
    ).toEqual([false, false])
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
  /** An engine whose grass lands when `land` says, each handle telling its disposal and changes. */
  function engineOf(
    land: Promise<void> = Promise.resolve(),
    refuse: boolean | ((options: TerrainGrassOptions) => boolean) = false,
  ) {
    const grown: {
      terrain: unknown
      options: TerrainGrassOptions
      dispose: () => void
      setVariety: Mock<(index: number, changes: GrassBladesChanges) => void>
    }[] = []
    const grass = vi.fn(async (_world: unknown, terrain: unknown, options: TerrainGrassOptions) => {
      await land
      if (typeof refuse === 'function' ? refuse(options) : refuse) throw new Error('INVALID_GRASS')
      const one = { terrain, options, dispose: vi.fn(), setVariety: vi.fn() }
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
  const on = (terrain: Terrain, layers = ['r', 'g']) => [{ id: 't', terrain, layers }]
  const settle = () => new Promise(resolve => setTimeout(resolve, 0))
  const fieldOf = (engine: Engine, warn = vi.fn(), onChange = vi.fn()) =>
    createBladesField({ engine, world: { name: 'world' } as never, onChange, warn }) // as: never read

  it('grows each type on each terrain once, and again for another terrain', async () => {
    const { engine, grass, grown } = engineOf()
    const field = fieldOf(engine)
    field.sync(on(land), [lawn])
    field.sync(on(land), [lawn])
    await settle()
    expect(grass).toHaveBeenCalledTimes(1)
    expect(grown[0]?.terrain).toBe(land)
    field.sync(on(other), [lawn])
    await settle()
    expect(grown.map(one => one.terrain)).toEqual([land, other])
    expect(grown[0]?.dispose).toHaveBeenCalledTimes(1)
    field.dispose()
    expect(grown[1]?.dispose).toHaveBeenCalledTimes(1)
  })

  it('changes a variety’s own fields live, a slider’s every step, nothing grown again', async () => {
    const { engine, grass, grown } = engineOf()
    const onChange = vi.fn()
    const field = fieldOf(engine, vi.fn(), onChange)
    field.sync(on(land), [lawn])
    await settle()
    onChange.mockClear()
    // A drag: one change a step, each reaching the blades at once.
    for (const tipTaper of [0.5, 0.6, 0.7]) {
      const variety = bladesVariety({ density: 9000, blades: { tipTaper, heightLayer: 'g' } })
      field.sync(on(land), [{ ...lawn, varieties: [variety] }])
    }
    expect(grass).toHaveBeenCalledTimes(1)
    expect(grown[0]?.dispose).not.toHaveBeenCalled()
    const changes = grown[0]?.setVariety.mock.calls ?? []
    expect(changes).toHaveLength(3)
    expect(changes[2]?.[0]).toBe(0)
    expect(changes[2]?.[1]).toMatchObject({
      density: 9000,
      blades: { tipTaper: 0.7, heightLayer: 'g' },
    })
    expect(onChange).toHaveBeenCalledTimes(3)
    // The same again: nothing sent. A height layer taken away goes back to none, by `undefined`.
    field.sync(on(land), [
      { ...lawn, varieties: [bladesVariety({ density: 9000, blades: { tipTaper: 0.7 } })] },
    ])
    const last = grown[0]?.setVariety.mock.calls.at(-1)?.[1]
    expect(grown[0]?.setVariety).toHaveBeenCalledTimes(4)
    expect(last?.blades).toHaveProperty('heightLayer', undefined)
    expect(last).toHaveProperty('enableDensityScaling', undefined)
  })

  it('grows again for another layer, another count of varieties or the type’s scaling', async () => {
    const { engine, grass, grown } = engineOf()
    const field = fieldOf(engine)
    field.sync(on(land), [lawn])
    await settle()
    const changes: GrassType[] = [
      { ...lawn, layer: 'g' },
      { ...lawn, layer: 'g', varieties: [bladesVariety(), bladesVariety({ density: 10 })] },
      {
        ...lawn,
        layer: 'g',
        enableDensityScaling: false,
        varieties: [bladesVariety(), bladesVariety({ density: 10 })],
      },
    ]
    for (const type of changes) {
      field.sync(on(land), [type])
      await settle()
    }
    expect(grass).toHaveBeenCalledTimes(4)
    expect(grown.slice(0, 3).every(one => vi.mocked(one.dispose).mock.calls.length === 1)).toBe(
      true,
    )
    expect(grown.some(one => one.setVariety.mock.calls.length > 0)).toBe(false)
  })

  it('brings blades still growing to what was asked meanwhile, once landed', async () => {
    let landed = () => {}
    const { engine, grass, grown } = engineOf(new Promise(resolve => (landed = resolve)))
    const field = fieldOf(engine)
    field.sync(on(land), [lawn])
    field.sync(on(land), [{ ...lawn, varieties: [bladesVariety({ density: 7000 })] }])
    landed()
    await settle()
    expect(grass).toHaveBeenCalledTimes(1)
    expect(grown[0]?.setVariety).toHaveBeenCalledTimes(1)
    expect(grown[0]?.setVariety.mock.calls[0]?.[1]).toMatchObject({ density: 7000 })
  })

  it('lets go at once what lands after it was let go', async () => {
    let landed = () => {}
    const { engine, grown } = engineOf(new Promise(resolve => (landed = resolve)))
    const field = fieldOf(engine)
    field.sync(on(land), [lawn])
    field.sync(on(land), [])
    landed()
    await settle()
    expect(grown[0]?.dispose).toHaveBeenCalledTimes(1)
  })

  it('says a refusal of the engine, at the growing and at a change', async () => {
    const { engine } = engineOf(Promise.resolve(), true)
    const warn = vi.fn()
    fieldOf(engine, warn).sync(on(land), [lawn])
    await settle()
    expect(warn).toHaveBeenCalledWith('grass lawn: INVALID_GRASS')

    const taking = engineOf()
    const told = vi.fn()
    const field = fieldOf(taking.engine, told)
    field.sync(on(land), [lawn])
    await settle()
    taking.grown[0]?.setVariety.mockImplementation(() => {
      throw new Error('INVALID_GRASS density')
    })
    field.sync(on(land), [{ ...lawn, varieties: [bladesVariety({ density: 7000 })] }])
    expect(told).toHaveBeenCalledWith('grass lawn: INVALID_GRASS density')
  })

  it('grows again blades the engine refused once the field is mended, not for the same again', async () => {
    const { engine, grass, grown } = engineOf(Promise.resolve(), options =>
      options.varieties.some(variety => variety.density === 13),
    )
    const warn = vi.fn()
    const field = fieldOf(engine, warn)
    const wrong = { ...lawn, varieties: [bladesVariety({ density: 13 })] }
    field.sync(on(land), [wrong])
    await settle()
    expect(warn).toHaveBeenCalledWith('grass lawn: INVALID_GRASS')
    // The same refused options: not asked again.
    field.sync(on(land), [{ ...wrong }])
    await settle()
    expect(grass).toHaveBeenCalledTimes(1)
    // Mended: grown again, the blades landed.
    field.sync(on(land), [{ ...lawn, varieties: [bladesVariety({ density: 7000 })] }])
    await settle()
    expect(grass).toHaveBeenCalledTimes(2)
    expect(grown).toHaveLength(1)
    expect(grown[0]?.options.varieties[0]).toMatchObject({ density: 7000 })
  })

  it('grows what was mended while the refused blades were still growing', async () => {
    let landed = () => {}
    const { engine, grass, grown } = engineOf(new Promise(resolve => (landed = resolve)), options =>
      options.varieties.some(variety => variety.density === 13),
    )
    const field = fieldOf(engine)
    field.sync(on(land), [{ ...lawn, varieties: [bladesVariety({ density: 13 })] }])
    // Mended before the refusal comes: the mended options are grown once it does.
    field.sync(on(land), [{ ...lawn, varieties: [bladesVariety({ density: 7000 })] }])
    landed()
    await settle()
    expect(grass).toHaveBeenCalledTimes(2)
    expect(grass.mock.calls[1]?.[2].varieties[0]).toMatchObject({ density: 7000 })
    expect(grown).toHaveLength(1)
  })

  it('does not ask a third time for blades refused once mended and refused again', async () => {
    let landed = () => {}
    const { engine, grass } = engineOf(new Promise(resolve => (landed = resolve)), options =>
      options.varieties.some(variety => variety.density === 13 || variety.density === 14),
    )
    const field = fieldOf(engine)
    field.sync(on(land), [{ ...lawn, varieties: [bladesVariety({ density: 13 })] }])
    // Mended before the refusal comes, to options the engine refuses as well.
    field.sync(on(land), [{ ...lawn, varieties: [bladesVariety({ density: 14 })] }])
    landed()
    await settle()
    expect(grass).toHaveBeenCalledTimes(2)
    expect(grass.mock.calls[1]?.[2].varieties[0]).toMatchObject({ density: 14 })
    // The same refused options again: not asked a third time.
    field.sync(on(land), [{ ...lawn, varieties: [bladesVariety({ density: 14 })] }])
    await settle()
    expect(grass).toHaveBeenCalledTimes(2)
  })
})
