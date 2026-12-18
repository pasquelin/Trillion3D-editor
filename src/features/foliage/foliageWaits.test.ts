import { describe, expect, it } from 'vitest'
import { emptyLevel } from '@/model/factory'
import type { FoliageType } from '@/model/foliage'
import { addWorldLayer } from '@/model/worldEdits'
import { reliefLayer } from '@/shared/domain/world'
import {
  bladesVariety,
  foliageType,
  foliageVolume,
  grassType,
  grassVariety,
} from './foliageDefaults'
import {
  bladesRowWaitsOn,
  blockingRowWaitsOn,
  grassRowWaitsOn,
  holdsTerrainPaint,
  typeRowWaitsOn,
  varietyRowWaitsOn,
  volumeRowWaitsOn,
} from './foliageWaits'

const MESH = 'Models/Pine/native/full/manifest.json'
const BASE = foliageType({ id: 'pine', mesh: MESH })

type Patch = Partial<Omit<FoliageType, 'placement' | 'procedural' | 'instance'>> & {
  placement?: Partial<FoliageType['placement']>
  procedural?: Partial<FoliageType['procedural']>
  instance?: Partial<FoliageType['instance']>
}

/**
 * A type as Details reads it: grown by a volume of the level and on a painted terrain unless said,
 * no Reapply density.
 */
function context(
  patch: Patch = {},
  more: { grown?: boolean; densityReapplied?: boolean; painted?: boolean } = {},
) {
  const type: FoliageType = {
    ...BASE,
    ...patch,
    placement: { ...BASE.placement, ...patch.placement },
    procedural: { ...BASE.procedural, ...patch.procedural },
    instance: { ...BASE.instance, ...patch.instance },
  }
  return {
    type,
    grown: more.grown ?? true,
    densityReapplied: more.densityReapplied ?? false,
    painted: more.painted ?? true,
  }
}

const own = (id: string) => ({ own: `foliage.needs.${id}` })
const on = (key: string) => ({ turn: 'on', names: [{ key: `foliage.${key}` }] })
const raise = (key: string) => ({ turn: 'raise', names: [{ key: `foliage.${key}` }], past: 0 })

describe('what a foliage type’s rows wait on', () => {
  it('holds every setting of a type with no model, never its name or its model', () => {
    const ctx = context({ mesh: '' })
    for (const row of ['density', 'zOffset', 'cullDistance', 'numSteps'] as const)
      expect(typeRowWaitsOn(ctx, row)).toEqual(own('model'))
  })

  it('holds what a locked type’s tools and volume read, never how it is drawn', () => {
    const ctx = context({ locked: true })
    expect(typeRowWaitsOn(ctx, 'density')).toEqual(own('unlock'))
    expect(typeRowWaitsOn(ctx, 'groundSlopeAngle')).toEqual(own('unlock'))
    expect(typeRowWaitsOn(ctx, 'numSteps')).toEqual(own('unlock'))
    expect(typeRowWaitsOn(ctx, 'cullDistance')).toBeUndefined()
  })

  it('holds what a hidden type’s brush and drawing read; its volume still places it', () => {
    const ctx = context({ enabled: false })
    expect(typeRowWaitsOn(ctx, 'density')).toEqual(own('show'))
    expect(typeRowWaitsOn(ctx, 'cullDistance')).toEqual(own('show'))
    expect(typeRowWaitsOn(ctx, 'groundSlopeAngle')).toBeUndefined()
    expect(typeRowWaitsOn(ctx, 'numSteps')).toBeUndefined()
  })

  it('holds a hidden type’s placement too when no volume grows it', () => {
    expect(typeRowWaitsOn(context({ enabled: false }, { grown: false }), 'zOffset')).toEqual(
      own('show'),
    )
  })

  it('leaves a shared type’s settings free: another scene may paint or grow its file', () => {
    const ctx = context(
      { locked: true, enabled: false, asset: 'Models/Pine.foliage.json' },
      { grown: false },
    )
    expect(typeRowWaitsOn(ctx, 'density')).toBeUndefined()
    expect(typeRowWaitsOn(ctx, 'numSteps')).toBeUndefined()
  })

  it('holds the procedural rows until a volume of the level grows the type', () => {
    expect(typeRowWaitsOn(context({}, { grown: false }), 'numSteps')).toEqual(own('grown'))
    expect(typeRowWaitsOn(context({}, { grown: false }), 'density')).toBeUndefined()
  })

  it('holds the growth until seeds are sown, never the sowing itself', () => {
    const ctx = context({ procedural: { initialSeedDensity: 0 } })
    expect(typeRowWaitsOn(ctx, 'numSteps')).toEqual(raise('initialSeedDensity'))
    expect(typeRowWaitsOn(ctx, 'proceduralScale')).toEqual(raise('initialSeedDensity'))
    expect(typeRowWaitsOn(ctx, 'initialSeedDensity')).toBeUndefined()
  })

  it('holds the density factor until Reapply’s Density box is ticked', () => {
    expect(typeRowWaitsOn(context(), 'densityAdjustmentFactor')).toEqual(own('reapplyDensity'))
    expect(
      typeRowWaitsOn(context({}, { densityReapplied: true }), 'densityAdjustmentFactor'),
    ).toBeUndefined()
  })

  it('holds each dependent row on the switch or the number it follows', () => {
    const off = context({
      placement: {
        alignToNormal: false,
        averageNormal: false,
        collisionWithWorld: false,
        landscapeLayers: [],
      },
      procedural: { canGrowInShade: false, numSteps: 0 },
      instance: { cullDistance: { min: 0, max: 0 } },
    })
    expect(typeRowWaitsOn(off, 'alignMaxAngle')).toEqual(on('alignToNormal'))
    expect(typeRowWaitsOn(off, 'averageNormalSampleCount')).toEqual(on('averageNormal'))
    expect(typeRowWaitsOn(off, 'averageNormalSingleComponent')).toEqual(on('averageNormal'))
    expect(typeRowWaitsOn(off, 'collisionScale')).toEqual(on('collisionWithWorld'))
    expect(typeRowWaitsOn(off, 'minimumLayerWeight')).toEqual(own('allowedLayer'))
    expect(typeRowWaitsOn(off, 'cullDistanceMin')).toEqual(raise('cullDistanceMax'))
    expect(typeRowWaitsOn(off, 'spawnsInShade')).toEqual(on('canGrowInShade'))
    expect(typeRowWaitsOn(off, 'seedsPerStep')).toEqual(raise('numSteps'))
    expect(typeRowWaitsOn(off, 'averageSpreadDistance')).toEqual(raise('numSteps'))
  })

  it('frees each dependent row once what it follows is on', () => {
    const live = context({
      placement: {
        alignToNormal: true,
        averageNormal: true,
        averageNormalSampleCount: 10,
        collisionWithWorld: true,
        landscapeLayers: ['r'],
      },
      procedural: { canGrowInShade: true, numSteps: 3, seedsPerStep: 3 },
      instance: { cullDistance: { min: 0, max: 100 } },
    })
    for (const row of [
      'alignMaxAngle',
      'averageNormalSampleCount',
      'averageNormalSingleComponent',
      'collisionScale',
      'minimumLayerWeight',
      'cullDistanceMin',
      'spawnsInShade',
      'seedsPerStep',
      'averageSpreadDistance',
      'spreadVariance',
    ] as const)
      expect(typeRowWaitsOn(live, row)).toBeUndefined()
  })

  it('holds the surface choice with no extra point, and the spread with no seed', () => {
    const ctx = context({
      placement: { averageNormal: true, averageNormalSampleCount: 0 },
      procedural: { numSteps: 3, seedsPerStep: 0 },
    })
    expect(typeRowWaitsOn(ctx, 'averageNormalSingleComponent')).toEqual(
      raise('averageNormalSampleCount'),
    )
    expect(typeRowWaitsOn(ctx, 'spreadVariance')).toEqual(raise('seedsPerStep'))
  })

  it('holds the size curve while both sizes are one', () => {
    const ctx = context({ procedural: { proceduralScale: { min: 1, max: 1 } } })
    expect(typeRowWaitsOn(ctx, 'scaleCurve')).toBeDefined()
    expect(typeRowWaitsOn(context(), 'scaleCurve')).toBeUndefined()
  })

  it('holds the layer rows that read paint while no terrain holds any', () => {
    const allowed = context({ placement: { landscapeLayers: ['r'] } }, { painted: false })
    expect(typeRowWaitsOn(allowed, 'minimumLayerWeight')).toEqual(own('paintLayer'))
    expect(typeRowWaitsOn(allowed, 'exclusionLandscapeLayers')).toEqual(own('paintLayer'))
  })

  it('leaves the allowed layers free with no paint: ticking one refuses every spot', () => {
    expect(typeRowWaitsOn(context({}, { painted: false }), 'landscapeLayers')).toBeUndefined()
  })

  it('holds the smoothing while nothing reads the slope, never with one reader left', () => {
    const unread = context({
      placement: { alignToNormal: false, groundSlopeAngle: { min: 0, max: 180 } },
    })
    expect(typeRowWaitsOn(unread, 'averageNormal')).toEqual(on('alignToNormal'))
    expect(typeRowWaitsOn(unread, 'averageNormalSampleCount')).toEqual(on('alignToNormal'))
    const sorted = context({ placement: { alignToNormal: false } })
    expect(typeRowWaitsOn(sorted, 'averageNormal')).toBeUndefined()
  })
})

describe('what a volume’s rows wait on', () => {
  const pine = foliageType({ id: 'pine', mesh: MESH })
  const volume = foliageVolume({ id: 'v', tag: 1, types: ['pine'] })

  it('asks for a type first when the palette has none to tick', () => {
    expect(volumeRowWaitsOn(foliageVolume({ id: 'v', tag: 1 }), [], 'seed')).toEqual(own('noType'))
  })

  it('holds its seed and surfaces until a type is ticked', () => {
    const empty = foliageVolume({ id: 'v', tag: 1 })
    expect(volumeRowWaitsOn(empty, [pine], 'seed')).toEqual(own('typeTicked'))
    expect(volumeRowWaitsOn(empty, [pine], 'surface')).toEqual(own('typeTicked'))
    expect(volumeRowWaitsOn(volume, [pine], 'seed')).toBeUndefined()
  })

  it('holds them while no ticked type can grow: `resimulate` drops the locked and modelless', () => {
    const stuck = [{ ...pine, locked: true }]
    expect(volumeRowWaitsOn(volume, stuck, 'surface')).toEqual(own('growable'))
    expect(volumeRowWaitsOn(volume, [{ ...pine, mesh: '' }], 'seed')).toEqual(own('growable'))
  })

  it('holds the seed with no surface to land on, never the surfaces themselves', () => {
    const nowhere = { ...volume, surfaces: { landscape: false, staticMesh: false } }
    expect(volumeRowWaitsOn(nowhere, [pine], 'seed')).toEqual({
      turn: 'on',
      names: [{ key: 'foliage.allowLandscape' }, { key: 'foliage.allowStaticMesh' }],
    })
    expect(volumeRowWaitsOn(nowhere, [pine], 'surface')).toBeUndefined()
  })

  it('holds a blocking volume’s choice and falloff until a procedural volume exists', () => {
    expect(blockingRowWaitsOn([])).toEqual(own('volume'))
    expect(blockingRowWaitsOn([foliageVolume({ id: 'v', tag: 1 })])).toBeUndefined()
  })
})

describe('what a grass type’s rows wait on', () => {
  const variety = grassVariety({ mesh: MESH })

  it('holds the layer and the quality until a variety grows, and while hidden', () => {
    expect(grassRowWaitsOn(grassType({ id: 'g' }), true)).toEqual(own('variety'))
    expect(grassRowWaitsOn(grassType({ id: 'g', varieties: [variety] }), true)).toBeUndefined()
    expect(
      grassRowWaitsOn(grassType({ id: 'g', enabled: false, varieties: [variety] }), true),
    ).toEqual(own('showGrass'))
  })

  it('holds the layer and the quality while no terrain holds paint', () => {
    expect(grassRowWaitsOn(grassType({ id: 'g', varieties: [variety] }), false)).toEqual(
      own('paintLayer'),
    )
  })

  it('holds a variety’s rows while it grows nothing, never its density', () => {
    const grass = grassType({ id: 'g' })
    const none = grassVariety({ mesh: MESH, density: 0 })
    expect(varietyRowWaitsOn(grass, true, none, 'useGrid')).toEqual(raise('grassDensity'))
    expect(varietyRowWaitsOn(grass, true, none, 'grassDensity')).toBeUndefined()
  })

  it('holds the jitter off the grid and the thinning with no far end', () => {
    const grass = grassType({ id: 'g' })
    const loose = grassVariety({ mesh: MESH, useGrid: false, cullDistance: { min: 0, max: 0 } })
    expect(varietyRowWaitsOn(grass, true, loose, 'placementJitter')).toEqual(on('useGrid'))
    expect(varietyRowWaitsOn(grass, true, loose, 'cullDistanceMin')).toEqual(
      raise('cullDistanceMax'),
    )
    expect(varietyRowWaitsOn(grass, true, variety, 'placementJitter')).toBeUndefined()
  })

  it('holds every variety row of a hidden grass', () => {
    const hidden = grassType({ id: 'g', enabled: false })
    expect(varietyRowWaitsOn(hidden, true, variety, 'grassDensity')).toEqual(own('showGrass'))
  })

  it('holds every variety row, density included, with no paint to grow on', () => {
    const grass = grassType({ id: 'g' })
    expect(varietyRowWaitsOn(grass, false, variety, 'grassDensity')).toEqual(own('paintLayer'))
  })
})

describe('whether a level holds terrain paint', () => {
  const painted = (groundWeights: { assetId: string } | null, enabled = true) =>
    addWorldLayer(
      emptyLevel('Main'),
      reliefLayer({ assetId: 'h.exr' }, { id: 't', enabled, groundWeights }),
    )

  it('reads the weights picture of an enabled terrain: `weightOn` has nothing else', () => {
    expect(holdsTerrainPaint(emptyLevel('Main'))).toBe(false)
    expect(holdsTerrainPaint(painted(null))).toBe(false)
    expect(holdsTerrainPaint(painted({ assetId: 'w.png' }, false))).toBe(false)
    expect(holdsTerrainPaint(painted({ assetId: 'w.png' }))).toBe(true)
  })
})

describe('what a variety of blades’ rows wait on', () => {
  const blades = bladesVariety()
  const grass = grassType({ id: 'g', varieties: [blades] })

  it('lets a type of blades alone choose its layer and quality', () => {
    expect(grassRowWaitsOn(grass, true)).toBeUndefined()
  })

  it('holds every row of a hidden grass, and with no paint to grow on', () => {
    const hidden = grassType({ id: 'g', enabled: false })
    expect(bladesRowWaitsOn(hidden, true, blades, 'density')).toEqual(own('showGrass'))
    expect(bladesRowWaitsOn(grass, false, blades, 'density')).toEqual(own('paintLayer'))
  })

  it('holds its rows while it grows none, never its density', () => {
    const none = bladesVariety({ density: 0 })
    expect(bladesRowWaitsOn(grass, true, none, 'other')).toEqual(raise('blades.density'))
    expect(bladesRowWaitsOn(grass, true, none, 'density')).toBeUndefined()
  })

  it('holds what it draws past an end of 0, never the distances', () => {
    const near = bladesVariety({ endCullDistance: 0 })
    expect(bladesRowWaitsOn(grass, true, near, 'other')).toEqual(raise('blades.cullDistanceMax'))
    expect(bladesRowWaitsOn(grass, true, near, 'cullDistance')).toBeUndefined()
  })

  it('holds the shadow distance while the blades cast none', () => {
    const unshaded = bladesVariety({ castShadow: false })
    expect(bladesRowWaitsOn(grass, true, unshaded, 'shadowDistance')).toEqual(
      on('blades.castShadow'),
    )
    expect(bladesRowWaitsOn(grass, true, blades, 'shadowDistance')).toBeUndefined()
  })
})
