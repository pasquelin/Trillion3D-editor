import { describe, expect, it } from 'vitest'
import { i18n } from '@/i18n/i18n'
import type { ScatterLayer } from '@/model/world'
import { DEFAULT_SCATTER_RULES, scatterLayer } from '@/shared/domain/scatter'
import { reliefLayer, terrainEditLayer } from '@/shared/domain/world'
import { needSentence } from '@/features/details/fieldNeeds'
import { editWait, scatterWaits, terrainWaits, type LayerWait } from './layerWaits'

const HEIGHTMAP = { assetId: 'Terrain/Hills/height.exr' }
const MODEL = { assetId: 'Models/Rock/manifest.json', weight: 1 }
const TERRAIN = reliefLayer(HEIGHTMAP, { id: 'terrain-1' })
const SCULPT = { chunks: [{ column: 0, row: 0, payload: 'AAAA' }] }
const scatter = (patch: Partial<ScatterLayer>) =>
  scatterLayer({ id: 'scatter-1', assets: [MODEL], ...patch })
const DENSITY_ZERO: LayerWait = { turn: 'raise', names: [{ key: 'world.density' }], past: 0 }

describe('what a scatter layer’s rows wait on', () => {
  it('takes every change while the layer places props over a terrain', () => {
    expect(scatterWaits(scatter({}), [TERRAIN])).toEqual({
      remove: null,
      weight: null,
      density: null,
      limit: null,
      rule: null,
      relief: null,
    })
  })

  it('waits on its padlock for everything, as `patchScatter` refuses', () => {
    const waits = scatterWaits(scatter({ locked: true }), [TERRAIN])
    expect(Object.values(waits)).toEqual(Array(6).fill({ own: 'world.needs.unlockLayer' }))
  })

  it('waits on its eye for every rule, the model list aside', () => {
    const waits = scatterWaits(scatter({ enabled: false }), [TERRAIN])
    expect(waits.remove).toBeNull()
    expect([waits.weight, waits.density, waits.rule, waits.relief]).toEqual(
      Array(4).fill({ own: 'world.needs.showLayer' }),
    )
  })

  it('waits on a model for every rule', () => {
    const waits = scatterWaits(scatter({ assets: [] }), [TERRAIN])
    expect([waits.density, waits.rule, waits.relief]).toEqual(
      Array(3).fill({ own: 'world.needs.addModel' }),
    )
  })

  it('waits on a weight above 0 for every rule, never for the weight itself', () => {
    const waits = scatterWaits(scatter({ assets: [{ ...MODEL, weight: 0 }] }), [TERRAIN])
    expect(waits.weight).toBeNull()
    expect(waits.density).toEqual({
      turn: 'raise',
      names: [{ key: 'world.assetWeight' }],
      past: 0,
    })
  })

  it('waits on a painted mask that holds nothing', () => {
    const empty = scatter({ mask: { kind: 'painted', weights: { chunks: [] } } })
    expect(scatterWaits(empty, [TERRAIN]).density).toEqual({ own: 'world.needs.paintMask' })
  })

  it('waits on a density above 0 for the other rules, never for the density', () => {
    const waits = scatterWaits(scatter({ rules: { ...DEFAULT_SCATTER_RULES, density: 0 } }), [
      TERRAIN,
    ])
    expect(waits.density).toBeNull()
    expect([waits.weight, waits.rule, waits.relief]).toEqual(Array(3).fill(DENSITY_ZERO))
  })

  it('waits on a shown terrain only for what reads the relief', () => {
    const waits = scatterWaits(scatter({}), [{ ...TERRAIN, enabled: false }])
    expect(waits.rule).toBeNull()
    expect(waits.limit).toBeNull()
    expect(waits.relief).toEqual({ own: 'world.needs.needTerrain' })
  })

  it.each([
    ['altitudes', { altitudeMin: 10, altitudeMax: 5 }],
    ['slopes', { slopeMin: 40, slopeMax: 20 }],
  ])('waits on crossed %s for all but the limits, which uncross them', (_, crossed) => {
    const rules = { ...DEFAULT_SCATTER_RULES, ...crossed }
    const waits = scatterWaits(scatter({ rules }), [TERRAIN])
    expect(waits.limit).toBeNull()
    expect([waits.weight, waits.density, waits.rule, waits.relief]).toEqual(
      Array(4).fill({ own: 'world.needs.crossedLimits' }),
    )
  })

  it('lets limits that meet place props', () => {
    const rules = { ...DEFAULT_SCATTER_RULES, altitudeMin: 5, altitudeMax: 5 }
    expect(scatterWaits(scatter({ rules }), [TERRAIN]).rule).toBeNull()
  })

  describe('never greys the rows that free each other', () => {
    const ZERO_WEIGHT = [{ ...MODEL, weight: 0 }]
    const ZERO_DENSITY = { ...DEFAULT_SCATTER_RULES, density: 0 }
    const CROSSED = { altitudeMin: 10, altitudeMax: 5 }

    it('keeps the weights free at a density of 0 with every weight at 0', () => {
      const waits = scatterWaits(scatter({ assets: ZERO_WEIGHT, rules: ZERO_DENSITY }), [TERRAIN])
      expect(waits.weight).toBeNull()
    })

    it('keeps the density and the limits free when both are off', () => {
      const rules = { ...ZERO_DENSITY, ...CROSSED }
      const waits = scatterWaits(scatter({ rules }), [TERRAIN])
      expect(waits.density).toBeNull()
      expect(waits.limit).toBeNull()
    })

    it('keeps the weights free with crossed limits and every weight at 0', () => {
      const rules = { ...DEFAULT_SCATTER_RULES, ...CROSSED }
      const waits = scatterWaits(scatter({ assets: ZERO_WEIGHT, rules }), [TERRAIN])
      expect(waits.weight).toBeNull()
    })

    it.each([
      [true, true, true],
      [true, true, false],
      [true, false, true],
      [true, false, false],
      [false, true, true],
      [false, true, false],
      [false, false, true],
    ])('leaves a way out at weights 0 %s, density 0 %s, crossed %s', (weight, density, crossed) => {
      const rules = {
        ...DEFAULT_SCATTER_RULES,
        ...(density ? { density: 0 } : {}),
        ...(crossed ? CROSSED : {}),
      }
      const waits = scatterWaits(scatter({ assets: weight ? ZERO_WEIGHT : [MODEL], rules }), [
        TERRAIN,
      ])
      expect([waits.weight, waits.density, waits.limit]).toContain(null)
    })
  })
})

describe('what a terrain’s rows wait on', () => {
  it('takes every change on a shown, unlocked terrain', () => {
    expect(terrainWaits(TERRAIN)).toEqual({ heights: null, place: null })
  })

  it('waits on each padlock for its own rows', () => {
    expect(terrainWaits({ ...TERRAIN, locked: { sculpt: true, placement: false } })).toEqual({
      heights: { own: 'world.needs.unlockSculpt' },
      place: null,
    })
    expect(terrainWaits({ ...TERRAIN, locked: { sculpt: false, placement: true } })).toEqual({
      heights: null,
      place: { own: 'world.needs.unlockPlacement' },
    })
  })

  it('waits on its eye', () => {
    expect(terrainWaits({ ...TERRAIN, enabled: false })).toEqual({
      heights: { own: 'world.needs.showTerrain' },
      place: { own: 'world.needs.showTerrain' },
    })
  })
})

describe('what an edit layer’s strength waits on', () => {
  const sculpted = terrainEditLayer({ id: 'edit-1', sculpt: SCULPT })

  it('takes a change once the edit layer holds a sculpt', () => {
    expect(editWait(TERRAIN, sculpted)).toBeNull()
  })

  it('waits on a sculpt, through the terrain’s padlock when that blocks the brush', () => {
    const bare = terrainEditLayer({ id: 'edit-1' })
    expect(editWait(TERRAIN, bare)).toEqual({ own: 'world.needs.sculptEdit' })
    const held = { ...TERRAIN, locked: { sculpt: true, placement: false } }
    expect(editWait(held, bare)).toEqual({ own: 'world.needs.unlockSculpt' })
  })

  it('waits on its padlock, its eye, then the terrain’s eye', () => {
    expect(editWait(TERRAIN, { ...sculpted, locked: true })).toEqual({
      own: 'world.needs.unlockEdit',
    })
    expect(editWait(TERRAIN, { ...sculpted, enabled: false })).toEqual({
      own: 'world.needs.showEdit',
    })
    expect(editWait({ ...TERRAIN, enabled: false }, sculpted)).toEqual({
      own: 'world.needs.showTerrain',
    })
  })
})

describe('the sentence of a wait', () => {
  it('reads a sentence of the panel’s own, or the shared one', () => {
    const t = i18n.t.bind(i18n)
    expect(needSentence(t, { own: 'world.needs.unlockLayer' }, null)).toBe(
      i18n.t('world.needs.unlockLayer'),
    )
    expect(needSentence(t, DENSITY_ZERO, null)).toContain(i18n.t('world.density'))
  })
})
