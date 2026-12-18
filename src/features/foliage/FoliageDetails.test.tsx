// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { actionNamed, registerActions } from '@/core/actions/registry'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import {
  FALLING_CURVE,
  type FoliageProcedural,
  type FoliageType,
  type GrassModelVariety,
} from '@/model/foliage'
import type { BladesPatch } from './foliageDefaults'
import { BladesField, BladesRange } from './foliageFields'
import {
  addFoliageBlocking,
  addFoliageType,
  addFoliageVolume,
  addGrassType,
} from '@/model/foliageEdits'
import type { Level } from '@/model/level'
import { addWorldLayer } from '@/model/worldEdits'
import { reliefLayer } from '@/shared/domain/world'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { act, cleanup, fireEvent, render, screen, tips, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import {
  bladesVariety,
  foliageBlockingVolume,
  foliageType,
  foliageVolume,
  grassType,
  grassVariety,
} from './foliageDefaults'
import { FOLIAGE_ACTIONS } from './actions'
import { FoliageDetails } from './FoliageDetails'
import { useFoliageStore } from './foliageStore'
import { needOn, needSentence } from '@/features/details/fieldNeeds'
import { type FoliageNeed } from './foliageWaits'

const MESH = 'Models/Pine/native/full/manifest.json'

const shows = (key: string) => screen.queryByText(i18n.t(key)) !== null

/** The row a label names: the closest box holding both the name and a control. */
function rowOf(key: string): HTMLElement {
  let at: HTMLElement | null = screen.getByText(i18n.t(key))
  while (at && !at.querySelector('input, select, button[aria-pressed], canvas, [role="slider"]'))
    at = at.parentElement
  if (!at) throw new Error(`No row for ${key}`)
  return at
}

/**
 * The tooltip a greyed row opens on, or null while the row takes changes. Not a button's: a reset
 * at its default is inert too, and says so the same way.
 */
const greyedBy = (key: string) =>
  rowOf(key)
    .querySelector('[aria-disabled="true"]:not(button)')
    ?.getAttribute('data-tooltip-content') ?? null

/** Whether the row is greyed, its tooltip opening on what to do first. */
const greyed = (key: string, sentence: string) => greyedBy(key)?.startsWith(sentence) === true

const need = (id: FoliageNeed) => needSentence(i18n.t, { own: `foliage.needs.${id}` }, null)
const raise = (key: string) =>
  needSentence(i18n.t, { turn: 'raise', names: [{ key: `foliage.${key}` }], past: 0 }, null)
const turnOn = (key: string) => needSentence(i18n.t, needOn(`foliage.${key}`), null)

/** A section that starts folded unmounts its rows: open it to read them. */
const unfold = (key: string) => fireEvent.click(screen.getByText(i18n.t(key)))

/** The level drawn in Details, its row `current` the one picked in the palette. */
function details(level: Level, current: string) {
  openLevel('Scenes/Main.scene.json', level)
  useFoliageStore.setState({ current })
  render(<FoliageDetails />)
}

const typed = (patch: Partial<FoliageType> = {}) =>
  addFoliageType(emptyLevel('Main'), foliageType({ id: 'pine', mesh: MESH, ...patch }))

/** A type a volume grows, with its Procedural section open. */
function grown(procedural: Partial<FoliageProcedural>) {
  const level = addFoliageVolume(
    addFoliageType(emptyLevel('Main'), foliageType({ id: 'pine', mesh: MESH, procedural })),
    foliageVolume({ id: 'wood', tag: 1, types: ['pine'] }),
  )
  details(level, 'pine')
  unfold('foliage.procedural')
}

/** A level whose terrain holds paint: what grass and the layer rows read. */
const paintedLevel = () =>
  addWorldLayer(
    emptyLevel('Main'),
    reliefLayer({ assetId: 'h.exr' }, { id: 't', groundWeights: { assetId: 'w.png' } }),
  )

function grassWith(variety: Partial<GrassModelVariety>) {
  const grass = grassType({ id: 'lawn', varieties: [grassVariety({ mesh: MESH, ...variety })] })
  details(addGrassType(paintedLevel(), grass), 'lawn')
}

beforeEach(() => {
  useFoliageStore.setState({ tool: null, reapply: [], current: null })
})

describe('the rows a foliage type greys', () => {
  it('greys the density factor until Reapply and its Density box are on', () => {
    useFoliageStore.setState({ tool: 'reapply', reapply: ['scale'] })
    details(typed(), 'pine')
    expect(greyed('foliage.densityAdjustmentFactor', need('reapplyDensity'))).toBe(true)

    act(() => useFoliageStore.setState({ tool: 'paint', reapply: ['density'] }))
    expect(greyed('foliage.densityAdjustmentFactor', need('reapplyDensity'))).toBe(true)

    act(() => useFoliageStore.setState({ tool: 'reapply', reapply: ['density'] }))
    expect(greyedBy('foliage.densityAdjustmentFactor')).toBeNull()
  })

  it('greys which surface counts while no extra point is read', () => {
    const level = (averageNormalSampleCount: number) =>
      typed({
        placement: {
          ...foliageType({ id: 'x', mesh: MESH }).placement,
          averageNormal: true,
          averageNormalSampleCount,
        },
      })
    details(level(10), 'pine')
    unfold('foliage.brushTests')
    expect(greyedBy('foliage.averageNormalSingleComponent')).toBeNull()

    act(() => openLevel('Scenes/Main.scene.json', level(0)))
    expect(greyedBy('foliage.averageNormalSampleCount')).toBeNull()
    expect(greyed('foliage.averageNormalSingleComponent', raise('averageNormalSampleCount'))).toBe(
      true,
    )
  })

  it('greys where thinning starts until it ends somewhere', () => {
    const level = (max: number) =>
      typed({
        instance: {
          ...foliageType({ id: 'x', mesh: MESH }).instance,
          cullDistance: { min: 0, max },
        },
      })
    details(level(0), 'pine')
    expect(greyedBy('foliage.cullDistanceMax')).toBeNull()
    expect(greyed('foliage.cullDistanceMin', raise('cullDistanceMax'))).toBe(true)

    act(() => openLevel('Scenes/Main.scene.json', level(100)))
    expect(greyedBy('foliage.cullDistanceMin')).toBeNull()
  })

  it('greys the angle of the slope it does not follow', () => {
    const placement = { ...foliageType({ id: 'x', mesh: MESH }).placement, alignToNormal: false }
    details(typed({ placement }), 'pine')
    expect(greyed('foliage.alignMaxAngle', turnOn('alignToNormal'))).toBe(true)
  })

  it('greys the layer weight and keeps the layer boxes with no layer allowed', () => {
    details(typed(), 'pine')
    unfold('foliage.layers')
    expect(greyed('foliage.minimumLayerWeight', need('allowedLayer'))).toBe(true)
    expect(greyedBy('foliage.landscapeLayers')).toBeNull()
  })

  it('greys the excluded layers while no terrain holds paint, and frees them on one', () => {
    details(typed(), 'pine')
    unfold('foliage.layers')
    expect(greyed('foliage.exclusionLandscapeLayers', need('paintLayer'))).toBe(true)

    const onPaint = addFoliageType(paintedLevel(), foliageType({ id: 'pine', mesh: MESH }))
    act(() => openLevel('Scenes/Main.scene.json', onPaint))
    expect(greyedBy('foliage.exclusionLandscapeLayers')).toBeNull()
  })

  it('refuses a tick on a greyed list of layers', () => {
    details(typed({ mesh: '' }), 'pine')
    unfold('foliage.layers')
    const [box] = rowOf('foliage.landscapeLayers').querySelectorAll('input')
    if (!box) throw new Error('No layer box')
    fireEvent.click(box)
    const held = useLevelStore.getState().level?.foliage?.types[0]?.placement.landscapeLayers
    expect(held).toEqual([])
  })

  it('greys the smoothing while nothing reads the slope', () => {
    const placement = {
      ...foliageType({ id: 'x', mesh: MESH }).placement,
      alignToNormal: false,
      groundSlopeAngle: { min: 0, max: 180 },
    }
    details(typed({ placement }), 'pine')
    unfold('foliage.brushTests')
    expect(greyed('foliage.averageNormal', turnOn('alignToNormal'))).toBe(true)
  })

  it('greys the test box while objects are not avoided', () => {
    details(typed(), 'pine')
    unfold('foliage.brushTests')
    expect(greyed('foliage.collisionScale', turnOn('collisionWithWorld'))).toBe(true)
  })

  it('greys every setting of a type with no model, never its name', () => {
    details(typed({ mesh: '' }), 'pine')
    expect(greyed('foliage.density', need('model'))).toBe(true)
    expect(greyed('foliage.groundSlopeAngle', need('model'))).toBe(true)
    expect(greyed('foliage.enableDensityScaling', need('model'))).toBe(true)
    unfold('foliage.layers')
    expect(greyed('foliage.landscapeLayers', need('model'))).toBe(true)
    expect(greyedBy('foliage.name')).toBeNull()
  })

  it('greys what a locked type’s tools read and leaves how it is drawn', () => {
    details(typed({ locked: true }), 'pine')
    expect(greyed('foliage.density', need('unlock'))).toBe(true)
    expect(greyed('foliage.scaling', need('unlock'))).toBe(true)
    expect(greyedBy('foliage.cullDistanceMax')).toBeNull()
  })

  it('greys what a hidden type’s brush and drawing read', () => {
    details(typed({ enabled: false }), 'pine')
    expect(greyed('foliage.radius', need('show'))).toBe(true)
    expect(greyed('foliage.cullDistanceMax', need('show'))).toBe(true)
    expect(greyed('foliage.groundSlopeAngle', need('show'))).toBe(true)
  })
})

describe('the Procedural section', () => {
  it('greys a type no volume grows, as no simulation reads it', () => {
    details(typed(), 'pine')
    unfold('foliage.procedural')
    expect(greyed('foliage.numSteps', need('grown'))).toBe(true)
    expect(greyed('foliage.initialSeedDensity', need('grown'))).toBe(true)
  })

  it('takes changes on a type a volume grows', () => {
    grown({})
    expect(greyedBy('foliage.numSteps')).toBeNull()
  })

  it('takes changes on a shared type: a scene other than this one may grow its file', () => {
    details(typed({ asset: 'Models/Foliage/Pine.foliage.json' }), 'pine')
    unfold('foliage.procedural')
    expect(greyedBy('foliage.numSteps')).toBeNull()
  })

  it('greys while the level’s volume grows other types: only a volume naming it counts', () => {
    const level = addFoliageVolume(typed(), foliageVolume({ id: 'wood', tag: 1, types: [] }))
    details(level, 'pine')
    unfold('foliage.procedural')
    expect(greyed('foliage.numSteps', need('grown'))).toBe(true)
  })

  it('greys the growth with no seed sown at the start', () => {
    grown({ initialSeedDensity: 0 })
    expect(greyedBy('foliage.initialSeedDensity')).toBeNull()
    expect(greyed('foliage.numSteps', raise('initialSeedDensity'))).toBe(true)
  })

  it('takes the spread while plants seed', () => {
    grown({ numSteps: 3, seedsPerStep: 3 })
    expect(greyedBy('foliage.seedsPerStep')).toBeNull()
    expect(greyedBy('foliage.averageSpreadDistance')).toBeNull()
    expect(greyedBy('foliage.spreadVariance')).toBeNull()
  })

  it('greys seeding at each step with no step to seed at', () => {
    grown({ numSteps: 0, seedsPerStep: 3 })
    expect(greyedBy('foliage.numSteps')).toBeNull()
    expect(greyed('foliage.seedsPerStep', raise('numSteps'))).toBe(true)
    expect(greyed('foliage.averageSpreadDistance', raise('numSteps'))).toBe(true)
    expect(greyed('foliage.spreadVariance', raise('numSteps'))).toBe(true)
  })

  it('greys the spread with no seed to spread', () => {
    grown({ numSteps: 3, seedsPerStep: 0 })
    expect(greyedBy('foliage.seedsPerStep')).toBeNull()
    expect(greyed('foliage.averageSpreadDistance', raise('seedsPerStep'))).toBe(true)
  })

  it('greys growing second until it grows in shade', () => {
    grown({ canGrowInShade: false })
    expect(greyed('foliage.spawnsInShade', turnOn('canGrowInShade'))).toBe(true)
  })

  it('greys the size curve between two equal sizes, and says why', () => {
    grown({ proceduralScale: { min: 1, max: 1 } })
    expect(shows('foliage.scaleCurve')).toBe(true)
    expect(greyedBy('foliage.scaleCurve')).not.toBeNull()
  })

  it('takes the size curve while the two sizes differ', () => {
    grown({ proceduralScale: { min: 1, max: 3 } })
    expect(greyedBy('foliage.scaleCurve')).toBeNull()
  })

  it('greys the size curve of a type no volume grows, and says why', () => {
    details(typed(), 'pine')
    unfold('foliage.procedural')
    expect(greyed('foliage.scaleCurve', need('grown'))).toBe(true)
  })
})

describe('a procedural volume', () => {
  const volumed = (types: string[]) =>
    details(addFoliageVolume(typed(), foliageVolume({ id: 'wood', tag: 1, types })), 'wood')

  it('greys its seed and surfaces until a type is ticked', () => {
    volumed([])
    expect(greyed('foliage.seed', need('typeTicked'))).toBe(true)
    expect(greyed('foliage.allowLandscape', need('typeTicked'))).toBe(true)
    expect(greyedBy('foliage.sizeX')).toBeNull()
  })

  it('takes them once a type is ticked', () => {
    volumed(['pine'])
    expect(greyedBy('foliage.seed')).toBeNull()
    expect(greyedBy('foliage.allowStaticMesh')).toBeNull()
  })

  it('greys its new seed button with its seed', () => {
    volumed([])
    const button = screen.getByRole('button', { name: i18n.t('foliage.newSeed') })
    expect(button.getAttribute('aria-disabled')).toBe('true')
  })

  it('greys its seed with no surface to land on, and keeps the surfaces', () => {
    const surfaces = { landscape: false, staticMesh: false }
    const volume = foliageVolume({ id: 'wood', tag: 1, types: ['pine'], surfaces })
    details(addFoliageVolume(typed(), volume), 'wood')
    expect(greyedBy('foliage.seed')).not.toBeNull()
    expect(greyedBy('foliage.allowLandscape')).toBeNull()
  })

  it('holds Resimulate and its rows while every ticked type is locked', () => {
    const volume = foliageVolume({ id: 'wood', tag: 1, types: ['pine'] })
    details(addFoliageVolume(typed({ locked: true }), volume), 'wood')
    expect(greyed('foliage.allowLandscape', need('growable'))).toBe(true)
    const resimulate = screen.getByText(i18n.t('foliage.resimulate'))
    expect(resimulate.getAttribute('aria-disabled')).toBe('true')
    expect(resimulate.getAttribute('data-tooltip-content')).toBe(need('growable'))
  })
})

describe('a blocking volume', () => {
  const blocked = (level: Level) =>
    details(addFoliageBlocking(level, foliageBlockingVolume({ id: 'wall' })), 'wall')

  it('greys its choice of volume and its falloff with none to block', () => {
    blocked(emptyLevel('Main'))
    expect(greyed('foliage.blockedVolume', need('volume'))).toBe(true)
    expect(greyed('foliage.useFalloffCurve', need('volume'))).toBe(true)
  })

  it('names the volume it blocks once there is one', () => {
    blocked(addFoliageVolume(emptyLevel('Main'), foliageVolume({ id: 'wood', tag: 1 })))
    expect(greyedBy('foliage.blockedVolume')).toBeNull()
  })

  it('explains its falloff as what stays in the box, not as what a volume thins', () => {
    blocked(emptyLevel('Main'))
    const drawn = tips()
    expect(drawn.some(tip => tip?.includes(i18n.t('foliage.blockingFalloffHint')))).toBe(true)
    expect(drawn.some(tip => tip?.includes(i18n.t('foliage.useFalloffCurveHint')))).toBe(false)
  })
})

describe('a grass type', () => {
  it('greys its layer and quality until a variety grows', () => {
    details(addGrassType(emptyLevel('Main'), grassType({ id: 'lawn' })), 'lawn')
    expect(greyed('foliage.enableDensityScaling', need('variety'))).toBe(true)
    expect(greyed('foliage.grassLayer', need('variety'))).toBe(true)
  })

  it('takes the quality once a variety grows', () => {
    grassWith({})
    expect(greyedBy('foliage.enableDensityScaling')).toBeNull()
  })

  it('greys all it holds while no terrain holds paint', () => {
    const grass = grassType({ id: 'lawn', varieties: [grassVariety({ mesh: MESH })] })
    details(addGrassType(emptyLevel('Main'), grass), 'lawn')
    expect(greyed('foliage.grassLayer', need('paintLayer'))).toBe(true)
    expect(greyed('foliage.grassDensity', need('paintLayer'))).toBe(true)
    expect(greyedBy('foliage.name')).toBeNull()
  })

  it('greys where thinning starts until the grass ends somewhere', () => {
    grassWith({ cullDistance: { min: 0, max: 0 } })
    expect(greyedBy('foliage.cullDistanceMax')).toBeNull()
    expect(greyed('foliage.cullDistanceMin', raise('cullDistanceMax'))).toBe(true)
  })

  it('greys a variety’s rows while it grows nothing, and the jitter off the grid', () => {
    grassWith({ density: 0 })
    expect(greyed('foliage.useGrid', raise('grassDensity'))).toBe(true)
    expect(greyedBy('foliage.grassDensity')).toBeNull()
  })

  it('greys the jitter off the grid', () => {
    grassWith({ useGrid: false })
    expect(greyed('foliage.placementJitter', turnOn('useGrid'))).toBe(true)
  })

  it('greys everything but the name of a hidden grass', () => {
    const grass = grassType({
      id: 'lawn',
      enabled: false,
      varieties: [grassVariety({ mesh: MESH })],
    })
    details(addGrassType(emptyLevel('Main'), grass), 'lawn')
    expect(greyed('foliage.grassLayer', need('showGrass'))).toBe(true)
    expect(greyed('foliage.grassDensity', need('showGrass'))).toBe(true)
  })

  it('tells that 0 grows grass up to its reach, where a painted type is never cut', () => {
    grassWith({})
    expect(tips()).toContain(i18n.t('foliage.grassCullDistanceHint'))
  })
})

describe('a grass type of blades', () => {
  beforeAll(() => {
    if (!actionNamed('foliage.updateGrass')) registerActions(FOLIAGE_ACTIONS)
  })
  // The grass's actions are the terrain's, which a project switches on.
  beforeEach(() =>
    useProjectStore.setState({ project: projectOfModules({}), fs: memoryFileSystem({}) }),
  )
  afterEach(() => useProjectStore.setState({ project: null, fs: null }))
  function bladesWith(patch: BladesPatch = {}) {
    const grass = grassType({ id: 'lawn', varieties: [bladesVariety(patch)] })
    details(addGrassType(paintedLevel(), grass), 'lawn')
  }
  const varietiesNow = () => useLevelStore.getState().level?.foliage?.grass?.[0]?.varieties

  it('draws every field of the engine’s blades, no model asked for', () => {
    bladesWith()
    expect(shows('foliage.bladesVariety')).toBe(true)
    for (const field of BladesField.options) expect(shows(`foliage.blades.${field}`)).toBe(true)
    for (const range of BladesRange.options) {
      expect(shows(`foliage.blades.${range}Min`)).toBe(true)
      expect(shows(`foliage.blades.${range}Max`)).toBe(true)
    }
    // A layer and a quality to act on: blades are a variety.
    expect(greyedBy('foliage.grassLayer')).toBeNull()
    expect(greyedBy('foliage.blades.bend')).toBeNull()
  })

  it('adds blades at the engine’s defaults beside a model, and removes them', async () => {
    grassWith({})
    fireEvent.click(screen.getByText(i18n.t('foliage.addBlades')))
    await waitFor(() =>
      expect(varietiesNow()).toEqual([grassVariety({ mesh: MESH }), bladesVariety()]),
    )
    const [, remove] = screen.getAllByLabelText(i18n.t('foliage.removeVariety'))
    if (!remove) throw new Error('no Remove on the blades')
    fireEvent.click(remove)
    await waitFor(() => expect(varietiesNow()).toEqual([grassVariety({ mesh: MESH })]))
  })

  it('greys its rows while it grows nothing, and the shadow distance with no shadow', () => {
    bladesWith({ density: 0 })
    expect(greyedBy('foliage.blades.density')).toBeNull()
    expect(greyed('foliage.blades.bend', raise('blades.density'))).toBe(true)
  })

  it('greys what it draws past an end of 0, and the shadow distance with no shadow', () => {
    bladesWith({ endCullDistance: 0, castShadow: false })
    expect(greyedBy('foliage.blades.cullDistanceMax')).toBeNull()
    expect(greyed('foliage.blades.tipTaper', raise('blades.cullDistanceMax'))).toBe(true)
  })

  it('clears under objects by default, and writes the box ticked off back to the variety', async () => {
    bladesWith()
    const box = rowOf('foliage.blades.clearUnderObjects').querySelector('input')
    if (!box) throw new Error('no box on Clear under objects')
    expect(box.checked).toBe(true)
    expect(greyedBy('foliage.blades.clearUnderObjects')).toBeNull()
    fireEvent.click(box)
    await waitFor(() =>
      expect(varietiesNow()).toEqual([bladesVariety({ clearUnderObjects: false })]),
    )
  })

  it('leaves the distant tufts off by default, and writes the box ticked back to the variety', async () => {
    bladesWith()
    const box = rowOf('foliage.blades.tuftCards').querySelector('input')
    if (!box) throw new Error('no box on Distant tufts')
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    await waitFor(() => expect(varietiesNow()).toEqual([bladesVariety({ tuftCards: true })]))
  })

  it('shows a variety that keeps the grass under objects unticked', () => {
    bladesWith({ clearUnderObjects: false })
    expect(rowOf('foliage.blades.clearUnderObjects').querySelector('input')?.checked).toBe(false)
  })

  it('shows the ground and near cover at the engine’s defaults, and a variety’s own', async () => {
    bladesWith()
    const shown = (field: 'groundCover' | 'nearCover') =>
      Number(
        rowOf(`foliage.blades.${field}`)
          .querySelector('[role="slider"]')
          ?.getAttribute('aria-valuenow'),
      )
    const { groundCover, nearCover } = bladesVariety()
    expect([shown('groundCover'), shown('nearCover')]).toEqual([groundCover, nearCover])
    expect([groundCover, nearCover]).toEqual([0.85, 0.6])
    cleanup()
    bladesWith({ groundCover: 0.25, nearCover: 0 })
    expect([shown('groundCover'), shown('nearCover')]).toEqual([0.25, 0])
  })

  it('shows the wake under a step at the engine’s defaults, and a variety’s own', () => {
    const fields = ['trampleHold', 'trampleDuration', 'trampleDepth'] as const
    const shown = () =>
      fields.map(field => {
        const row = rowOf(`foliage.blades.${field}`)
        const box = row.querySelector('input')?.value.replace(',', '.')
        return Number(box ?? row.querySelector('[role="slider"]')?.getAttribute('aria-valuenow'))
      })
    bladesWith()
    const { blades } = bladesVariety()
    expect(shown()).toEqual(fields.map(field => blades[field]))
    cleanup()
    bladesWith({ blades: { trampleHold: 4, trampleDuration: 6, trampleDepth: 0.5 } })
    expect(shown()).toEqual([4, 6, 0.5])
  })

  it('holds the height variation’s scale above 0, which the variety refuses', async () => {
    bladesWith()
    const box = rowOf('foliage.blades.heightVariationScale').querySelector('input')
    if (!box) throw new Error('no box on the height variation’s scale')
    fireEvent.change(box, { target: { value: '0' } })
    fireEvent.blur(box)
    const amount = bladesVariety().blades.heightVariation.amount
    await waitFor(() =>
      expect(varietiesNow()).toEqual([
        bladesVariety({ blades: { heightVariation: { scale: 1, amount } } }),
      ]),
    )
  })

  it('writes the seconds a trodden blade stays laid back to the variety', async () => {
    bladesWith()
    const box = rowOf('foliage.blades.trampleHold').querySelector('input')
    if (!box) throw new Error('no box on the laid-down time')
    fireEvent.change(box, { target: { value: '3' } })
    fireEvent.blur(box)
    await waitFor(() =>
      expect(varietiesNow()).toEqual([bladesVariety({ blades: { trampleHold: 3 } })]),
    )
  })

  it('greys the shadow distance while the blades cast none', () => {
    bladesWith({ castShadow: false })
    expect(greyed('foliage.blades.shadowDistance', turnOn('blades.castShadow'))).toBe(true)
    expect(greyedBy('foliage.blades.castShadow')).toBeNull()
  })
})

describe('the rows still left out', () => {
  const painting = foliageType({ id: 'x', mesh: MESH }).painting

  it('draws no depth or height in Uniform: it has one size, not three waiting', () => {
    details(typed(), 'pine')
    expect(shows('foliage.scaleMin')).toBe(true)
    expect(shows('foliage.scaleYMin')).toBe(false)
    expect(shows('foliage.scaleZMax')).toBe(false)
  })

  it('draws width, depth and height once the three are apart', () => {
    details(typed({ painting: { ...painting, scaling: 'free' } }), 'pine')
    expect(greyedBy('foliage.scaleXMin')).toBeNull()
    expect(greyedBy('foliage.scaleYMin')).toBeNull()
    expect(greyedBy('foliage.scaleZMax')).toBeNull()
  })

  it('takes the falloff curve while its switch is on', () => {
    const falloff = { useCurve: true, curve: FALLING_CURVE }
    grown({ densityFalloff: falloff })
    expect(greyedBy('foliage.falloffCurve')).toBeNull()
  })

  it('greys the falloff curve while its switch is off, saying to turn it on', () => {
    const falloff = { useCurve: false, curve: FALLING_CURVE }
    grown({ densityFalloff: falloff })
    expect(greyedBy('foliage.falloffCurve')).toContain(i18n.t('foliage.useFalloffCurve'))
  })

  it('greys the falloff curve with its switch while the switch waits', () => {
    const falloff = { useCurve: true, curve: FALLING_CURVE }
    const procedural = {
      ...foliageType({ id: 'x', mesh: MESH }).procedural,
      densityFalloff: falloff,
    }
    details(typed({ procedural }), 'pine')
    unfold('foliage.procedural')
    expect(greyed('foliage.useFalloffCurve', need('grown'))).toBe(true)
    expect(greyed('foliage.falloffCurve', need('grown'))).toBe(true)
  })
})

describe('the scaling menu', () => {
  it('says what the choice in hand does, under its translated word', () => {
    const painting = foliageType({ id: 'x', mesh: MESH }).painting
    details(typed({ painting: { ...painting, scaling: 'lockXY' } }), 'pine')
    const tip = `${i18n.t('foliage.scalingHint')} ${i18n.t('foliage.scaling_lockXYHint')}`
    expect(document.querySelector(`[data-tooltip-content="${tip}"]`)).not.toBeNull()
    expect(document.querySelector('[data-sc="field:foliage.scaling"]')?.textContent).toContain(
      i18n.t('foliage.scaling_lockXY'),
    )
  })
})

/** What the terrains' paint is read for — a type's layers, the grass — is the terrain's. */
describe('the terrain’s rows, while the project switches the terrain off', () => {
  afterEach(() => useProjectStore.setState({ project: null }))
  const terrainOff = () =>
    useProjectStore.setState({ project: projectOfModules({ terrain: false }) })

  it('draws no Layers section of a type', () => {
    terrainOff()
    details(typed(), 'pine')

    expect(shows('foliage.layers')).toBe(false)
    expect(shows('foliage.painting')).toBe(true)
  })

  it('draws nothing of a grass type', () => {
    terrainOff()
    grassWith({})

    expect(shows('foliage.grassLayer')).toBe(false)
  })
})

describe('a grass variety of copies', () => {
  beforeAll(() => {
    if (!actionNamed('foliage.updateGrass')) registerActions(FOLIAGE_ACTIONS)
  })
  // The grass's actions are the terrain's, which a project switches on.
  beforeEach(() =>
    useProjectStore.setState({ project: projectOfModules({}), fs: memoryFileSystem({}) }),
  )
  afterEach(() => useProjectStore.setState({ project: null, fs: null }))
  const varietiesNow = () => useLevelStore.getState().level?.foliage?.grass?.[0]?.varieties

  it('draws its layer weights and its shadows, each explained', () => {
    grassWith({})
    expect(shows('foliage.grassAllowedDensityRangeMin')).toBe(true)
    expect(shows('foliage.grassAllowedDensityRangeMax')).toBe(true)
    expect(greyedBy('foliage.grassCastShadow')).toBeNull()
    const drawn = tips()
    expect(drawn).toContain(i18n.t('foliage.grassAllowedDensityRangeHint'))
    expect(drawn).toContain(i18n.t('foliage.grassCastShadowHint'))
  })

  it('writes its shadows to the variety', async () => {
    grassWith({})
    const box = rowOf('foliage.grassCastShadow').querySelector('input')
    if (!box) throw new Error('no box on the shadows')
    fireEvent.click(box)
    await waitFor(() =>
      expect(varietiesNow()).toEqual([grassVariety({ mesh: MESH, castShadow: false })]),
    )
  })

  it('holds its density to the most the engine grows', async () => {
    grassWith({})
    const box = rowOf('foliage.grassDensity').querySelector('input')
    if (!box) throw new Error('no box on the density')
    fireEvent.change(box, { target: { value: '5000' } })
    fireEvent.blur(box)
    await waitFor(() =>
      expect(varietiesNow()).toEqual([grassVariety({ mesh: MESH, density: 1000 })]),
    )
  })
})
