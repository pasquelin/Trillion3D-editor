import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import schema from '../../../public/engine/schema.json'
import { bladesVariety, grassType } from '@/features/foliage/foliageDefaults'
import { emptyLevel } from '@/model/factory'
import { growsClearingBlades } from '@/model/foliage'
import type { Level } from '@/model/level'
import { addWorldLayer } from '@/model/worldEdits'
import { reliefLayer } from '@/shared/domain/world'
import { bladesGrowIn, worldFacts } from './engineWorld'

// `as`: the generated file, which `EngineSchema` describes.
const facts = (sky: Parameters<typeof worldFacts>[2]) =>
  worldFacts(schema as unknown as EngineSchema, {}, sky)

describe('what the level’s sky holds', () => {
  it('counts a part left unnamed as on, as the engine reads it', () => {
    const open = facts({ atmosphere: { skyLuminanceFactor: 2 } })

    expect(open.skyHas('atmosphere')).toBe(true)
    expect(open.skyHas('sun')).toBe(true)
    expect(open.skyHas('heightFog')).toBe(true)
  })

  it('counts a part named off as off', () => {
    expect(facts({ sun: false }).skyHas('sun')).toBe(false)
  })

  it('reads a sky said in one word', () => {
    expect(facts(true).skyHas('clouds')).toBe(true)
    expect(facts(false).skyHas('clouds')).toBe(false)
  })

  it('still takes the clouds off without the air', () => {
    expect(facts({ atmosphere: false }).skyHas('clouds')).toBe(false)
  })
})

// `bladesField.ts`, `bladesOptions`: no blade grows without a terrain drawn that paints its layer.
describe('whether the scene’s grass grows blades', () => {
  const meadow = grassType({ id: 'meadow', varieties: [bladesVariety()] })
  const withGrass = (level: Level): Level => ({
    ...level,
    foliage: { types: [], volumes: [], grass: [meadow] },
  })
  const terrain = (groundWeights: { assetId: string } | null) =>
    addWorldLayer(emptyLevel('Main'), reliefLayer({ assetId: 'h.exr' }, { id: 't', groundWeights }))

  it('asks a terrain that paints, as the grass rows do (`holdsTerrainPaint`)', () => {
    expect(bladesGrowIn(null)).toBe(false)
    expect(bladesGrowIn(withGrass(emptyLevel('Main')))).toBe(false)
    expect(bladesGrowIn(withGrass(terrain(null)))).toBe(false)
    expect(bladesGrowIn(terrain({ assetId: 'w.png' }))).toBe(false)
    expect(bladesGrowIn(withGrass(terrain({ assetId: 'w.png' })))).toBe(true)
  })

  it('tells the blades that clear under objects apart, which an object’s mobility changes', () => {
    const painted = withGrass(terrain({ assetId: 'w.png' }))
    expect(bladesGrowIn(painted, growsClearingBlades)).toBe(true)
    const open = grassType({ id: 'open', varieties: [bladesVariety({ clearUnderObjects: false })] })
    const keeping = { ...painted, foliage: { types: [], volumes: [], grass: [open] } }
    expect(bladesGrowIn(keeping)).toBe(true)
    expect(bladesGrowIn(keeping, growsClearingBlades)).toBe(false)
  })
})
