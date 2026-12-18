import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Terrain, TerrainGrassOptions } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import {
  GRASS_BLADE_DEFAULTS,
  GRASS_MODEL_DENSITY_MOST,
} from '#engine/packages/sdk-browser/src/modules/terrain/grass/varietyDefaults.ts'
import { isRecord } from '@shared/guards'
import { bladesVariety, grassType, grassVariety } from '@/features/foliage/foliageDefaults'
import { bladesOptions, createBladesField } from '@/runtime/bladesField'
import { emptyLevel } from './factory'
import { GrassBladesVariety, GrassVariety } from './foliage'
import { addGrassType } from './foliageEdits'
import { parseLevel } from './level'

const MESH = 'Models/Blade/native/full/manifest.json'

/**
 * The engine's own check of a terrain's grass (`checkedGrass`), which gives every field its
 * default and refuses one out of its bounds. Named by a variable: the type checker would otherwise
 * read the whole of the engine's browser code behind it.
 */
const GRASS_OPTIONS = '#engine/packages/sdk-browser/src/modules/terrain/grass/grassOptions.ts'
type CheckGrass = (
  options: unknown,
  layers: readonly { name: string }[],
) => { blades: readonly Record<string, unknown>[] }
/** The engine's change of a variety of blades (`changedBlades`, what `setVariety` checks). */
type ChangeBlades = (
  written: unknown,
  changes: unknown,
  rank: number,
  scaled: boolean,
  layers: readonly { name: string }[],
) => { written: unknown; checked: Record<string, unknown> }
const isFunction = (value: unknown): value is CheckGrass & ChangeBlades =>
  typeof value === 'function'
const unloaded = () => {
  throw new Error('the engine’s check is not loaded')
}
let checkedGrass: CheckGrass = unloaded
let changedBlades: ChangeBlades = unloaded
beforeAll(async () => {
  const engine: unknown = await import(/* @vite-ignore */ GRASS_OPTIONS)
  const check = isRecord(engine) ? engine.checkedGrass : undefined
  const change = isRecord(engine) ? engine.changedBlades : undefined
  if (!isFunction(check) || !isFunction(change)) throw new Error('the engine’s checks are gone')
  checkedGrass = check
  changedBlades = change
})

/** A level written to its file and read back, as a save and an open do. */
function savedAndRead(level: unknown) {
  const read = parseLevel(JSON.parse(JSON.stringify(level)))
  if (!read.ok) throw new Error(read.error)
  return read.level
}

describe('a grass variety in a scene', () => {
  it('reads one written before the blades as copies of its model, field for field', () => {
    const { kind: _kind, ...written } = grassVariety({ mesh: MESH, density: 120 })
    const level = addGrassType(emptyLevel('Old'), grassType({ id: 'lawn' }))
    const old = {
      ...level,
      foliage: {
        ...level.foliage,
        grass: [{ ...grassType({ id: 'lawn' }), varieties: [written] }],
      },
    }
    const read = savedAndRead(old)
    expect(read.foliage?.grass?.[0]?.varieties).toEqual([{ kind: 'model', ...written }])
    // Read again once saved: the same scene.
    expect(savedAndRead(read)).toEqual(read)
  })

  it('reads copies written before their layer range and shadows at the engine’s, none past its most', () => {
    const {
      kind: _kind,
      allowedDensityRange: _range,
      castShadow: _shadow,
      ...written
    } = grassVariety({ mesh: MESH, density: 2000 })
    const level = addGrassType(emptyLevel('Old'), grassType({ id: 'lawn' }))
    const old = {
      ...level,
      foliage: {
        ...level.foliage,
        grass: [{ ...grassType({ id: 'lawn' }), varieties: [written] }],
      },
    }
    const [read] = savedAndRead(old).foliage?.grass?.[0]?.varieties ?? []
    // The engine's most, as it would grow them; the range and shadows at its defaults.
    expect(read).toEqual(grassVariety({ mesh: MESH, density: GRASS_MODEL_DENSITY_MOST }))
    expect(read).toMatchObject({ allowedDensityRange: [0, 1], castShadow: true })
  })

  it('keeps a variety of blades through a save and an open, its height layer too', () => {
    const blades = bladesVariety({
      density: 4000,
      endCullDistance: 80,
      blades: { height: [0.03, 0.08], heightLayer: 'g', tipColor: [0.1, 0.4, 0.05] },
    })
    const level = addGrassType(
      emptyLevel('Lawn'),
      grassType({ id: 'lawn', varieties: [grassVariety({ mesh: MESH }), blades] }),
    )
    const read = savedAndRead(level)
    expect(read.foliage?.grass?.[0]?.varieties).toEqual([grassVariety({ mesh: MESH }), blades])
  })

  it('refuses a variety of blades out of the engine’s bounds', () => {
    const accepted = (variety: object) =>
      GrassVariety.safeParse({ kind: 'blades', ...variety }).success
    expect(accepted({ density: 500_001 })).toBe(false)
    expect(accepted({ blades: { tipTaper: 1.5 } })).toBe(false)
    expect(accepted({ blades: { height: [0.6, 0.2] } })).toBe(false)
    expect(accepted({ blades: { rootColor: [0, 2, 0] } })).toBe(false)
    expect(accepted({ startCullDistance: -1 })).toBe(false)
    expect(accepted({ density: 500_000, blades: { tipTaper: 1 } })).toBe(true)
  })
})

describe('a variety of blades and the engine’s', () => {
  const LAYERS = [{ name: 'r' }, { name: 'g' }]
  /** What the engine makes of the editor's variety: its fields checked, its defaults given. */
  const engineRead = (variety: GrassBladesVariety) => {
    const options = bladesOptions(grassType({ id: 'lawn', varieties: [variety] }), ['r', 'g'])
    if (!options) throw new Error('no blades')
    const [checked] = checkedGrass(options, LAYERS).blades
    if (!checked) throw new Error('no blades checked')
    return checked
  }

  it('holds the engine’s defaults, every one', () => {
    const editor = bladesVariety()
    const { blades, rank: _rank, enableDensityScaling, ...engine } = engineRead(editor)
    const { kind: _kind, blades: own, enableDensityScaling: ownScaling, ...rest } = editor
    expect(rest).toEqual(engine)
    // Left out, the type's, which is on by default.
    expect([ownScaling, enableDensityScaling]).toEqual([undefined, true])
    const { heightLayer, ...shape } = isRecord(blades) ? blades : {}
    expect(own).toEqual(shape)
    expect([own.heightLayer, heightLayer]).toEqual([undefined, null])
  })

  it('gives a scene written before the wake under a step the engine’s defaults', () => {
    const old = GrassBladesVariety.parse({ kind: 'blades', blades: { stiffness: 0.4 } })
    const engine = engineRead(old).blades
    for (const field of ['trampleHold', 'trampleDuration', 'trampleDepth'] as const) {
      expect(old.blades[field]).toBe(GRASS_BLADE_DEFAULTS.blades[field])
      expect(isRecord(engine) ? engine[field] : null).toBe(old.blades[field])
    }
  })

  it('begins to thin out where the engine does when only a nearer end is given', () => {
    const near = bladesVariety({ endCullDistance: 30 })
    expect([near.startCullDistance, engineRead(near).startCullDistance]).toEqual([30, 30])
    expect(bladesVariety({ endCullDistance: 200 }).startCullDistance).toBe(60)
  })

  it('keeps a start past the end, which the engine reads as the end: a sharp cut', () => {
    const cut = bladesVariety({ startCullDistance: 80, endCullDistance: 70 })
    expect([cut.startCullDistance, engineRead(cut).startCullDistance]).toEqual([80, 70])
  })

  it('takes what the engine takes and refuses what it refuses, at each bound', () => {
    const takes = (patch: Record<string, unknown>) => {
      const parsed = GrassBladesVariety.safeParse({ kind: 'blades', ...patch })
      let engine = true
      try {
        const options = {
          layer: 'r',
          varieties: [{ blades: {}, ...patch }],
        }
        checkedGrass(options, LAYERS)
      } catch {
        engine = false
      }
      return [parsed.success, engine]
    }
    const cases: Record<string, unknown>[] = [
      { density: 500_000 },
      { density: 500_001 },
      { density: -1 },
      { startCullDistance: 0 },
      { endCullDistance: -0.5 },
      { endCullDistance: 30 },
      { startCullDistance: 80, endCullDistance: 70 },
      { startCullDistance: 70, endCullDistance: 70 },
      { allowedDensityRange: [0.2, 0.8] },
      { allowedDensityRange: [0.8, 0.2] },
      { castShadow: false },
      { clearUnderObjects: false },
      { clearUnderObjects: 0 },
      { tuftCards: 1 },
      ...[0, 0.5, 1, 1.01, -0.1].flatMap(share => [{ groundCover: share }, { nearCover: share }]),
      { blades: { height: [0, 2] } },
      { blades: { height: [-0.1, 0.2] } },
      { blades: { width: [0.01, 0.005] } },
      { blades: { heightVariation: { scale: 0, amount: 1 } } },
      { blades: { heightVariation: { scale: 0.5, amount: 0 } } },
      { blades: { heightVariation: { scale: 10, amount: 1.1 } } },
      { blades: { rootColor: [1, 1, 1] } },
      { blades: { dryColor: [0, -0.1, 0] } },
      ...[0, 2.5, 8, 8.01, -0.1].flatMap(seconds => [
        { blades: { trampleHold: seconds } },
        { blades: { trampleDuration: seconds } },
      ]),
      { blades: { trampleDepth: 0 } },
      { blades: { trampleDepth: -0.1 } },
      { blades: { shadowDistance: 0 } },
      { blades: { shadowDistance: -1 } },
      ...[
        'tipTaper',
        'bend',
        'lean',
        'twist',
        'stiffness',
        'trampleDepth',
        'clumping',
        'dryness',
        'drynessVariation',
        'colorVariation',
        'groundTint',
        'roughness',
        'transmission',
        'opacity',
      ].flatMap(field => [{ blades: { [field]: 1 } }, { blades: { [field]: 1.01 } }]),
    ]
    for (const patch of cases) {
      const [editor, engine] = takes(patch)
      expect({ patch, editor }).toEqual({ patch, editor: engine })
    }
  })

  it('changes the blades live into what growing them again would give', async () => {
    const before = bladesVariety({ density: 4000, blades: { heightLayer: 'g', tipTaper: 0.2 } })
    const after = bladesVariety({ startCullDistance: 90, endCullDistance: 50 })
    // An engine whose grass keeps what the page wrote and lays each change over it as its own does.
    let written: unknown = null
    let checked: Record<string, unknown> | null = null
    const grass = vi.fn(
      async (_world: unknown, _terrain: unknown, options: TerrainGrassOptions) => {
        written = options.varieties[0]
        return {
          dispose: () => {},
          setVariety: (index: number, changes: unknown) => {
            const next = changedBlades(written, changes, index, true, LAYERS)
            written = next.written
            checked = next.checked
          },
        }
      },
    )
    // as: the one member the blades reach
    const engine = { terrain: { grass } } as unknown as Engine
    const field = createBladesField({ engine, world: {} as never, onChange() {}, warn() {} }) // as: never read
    // as: the blades hand the terrain to the engine and read nothing of it
    const terrains = [{ id: 't', terrain: {} as Terrain, layers: ['r', 'g'] }]
    field.sync(terrains, [grassType({ id: 'lawn', varieties: [before] })])
    await new Promise(resolve => setTimeout(resolve, 0))
    field.sync(terrains, [grassType({ id: 'lawn', varieties: [after] })])
    expect(grass).toHaveBeenCalledTimes(1)
    expect(checked).toEqual(engineRead(after))
  })
})
