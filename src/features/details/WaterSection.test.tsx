// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import wavesSource from '#engine/packages/sdk-core/src/fluids/waves.ts?raw'
import waterBodySource from '#engine/packages/sdk-core/src/fluids/waterBody.ts?raw'
import buoyancySource from '#engine/packages/sdk-core/src/fluids/buoyancy.ts?raw'
import { GRAPH_OUTPUTS } from '#engine/packages/sdk-core/src/world/material/graph/outputs.ts'
import { registerActions, runAction } from '@/core/actions/registry'
import { CLIPBOARD_ACTIONS } from '@/features/level/clipboardActions'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { fieldHint, fieldWords as fieldWordsOf } from '@/features/settings/fieldWords'
import { FRAME_COST } from '@/features/settings/frameCost'
import { WATER_ACTIONS } from '@/features/water/actions'
import fieldWords from '@/i18n/fr/engineFields.json'
import { i18n } from '@/i18n/i18n'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor, JsonValue, Sky, Vec3 } from '@/model/level'
import { presetOf, WATER_DEFAULTS, WATER_PRESETS, type WaterActor } from '@/model/water'
import { WATER_RANGES } from '@/model/waterRanges'
import {
  closeLevel,
  editLevel,
  openLevel,
  redoLevel,
  undoLevel,
  useLevelStore,
} from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import schema from '../../../public/engine/schema.json'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import {
  waterCameraFields,
  waterFloatingFields,
  waterMainFields,
  WaterSections,
  waterWaveFields,
} from './WaterSection'

function water(fields: Partial<WaterActor> = {}): WaterActor {
  const actor = createActor('water')
  if (actor.kind !== 'water') throw new Error('not a water')
  return { ...actor, id: 'lake', ...fields }
}

const open = (actors: Actor[], values?: Record<string, JsonValue>, sky: Sky = false) => {
  const level = emptyLevel('Main')
  const settings = { ...level.settings, sky, ...(values ? { engine: { values } } : {}) }
  openLevel('Scenes/Main.scene.json', { ...level, settings, actors })
}
const values = () => useLevelStore.getState().level?.settings.engine?.values
const waters = () =>
  (useLevelStore.getState().level?.actors ?? []).flatMap(one => (one.kind === 'water' ? [one] : []))

beforeAll(async () => {
  await serveEngineSchema()
  i18n.addResourceBundle('fr', 'translation', fieldWords, true, true)
  registerActions([...LEVEL_ACTIONS, ...CLIPBOARD_ACTIONS, ...WATER_ACTIONS])
})
beforeEach(() => useProjectStore.setState({ fs: memoryFileSystem(), project: null }))
afterEach(() => closeLevel())

describe('placing a Water', () => {
  it('lights its floor and ruffles it in the same undo step', async () => {
    open([])
    await runAction('level.addActor', { kind: 'water' })
    expect(waters()).toHaveLength(1)
    expect(values()).toMatchObject({ thinWaterCaustics: true, thinWaterRipples: true })
    undoLevel()
    expect(waters()).toHaveLength(0)
    expect(values()?.thinWaterCaustics).toBeUndefined()
  })

  it('keeps what the scene says of them', async () => {
    open([], { thinWaterCaustics: false })
    await runAction('level.addActor', { kind: 'water' })
    expect(values()).toMatchObject({ thinWaterCaustics: false, thinWaterRipples: true })
  })
})

describe('water.applyPreset', () => {
  it('writes the look and what draws it, one undo step', async () => {
    open([water({ width: 50 })])
    await runAction('water.applyPreset', { ids: ['lake'], preset: 'sea' })
    expect(waters().map(presetOf)).toEqual(['sea'])
    expect(waters()[0]?.width).toBe(50)
    expect(values()).toMatchObject(WATER_PRESETS.sea.drawing)
    undoLevel()
    expect(waters().map(presetOf)).toEqual(['lake'])
  })

  it('leaves the shared light and ripples alone while another water is not asked', async () => {
    open([water(), water({ id: 'pool' })], { thinWaterRipplesStrength: 0.3 })
    await runAction('water.applyPreset', { ids: ['pool'], preset: 'sea' })
    expect(waters().map(presetOf)).toEqual(['lake', 'sea'])
    expect(values()).toEqual({ thinWaterRipplesStrength: 0.3 })
  })

  it('refuses what is no water', async () => {
    open([{ ...createActor('group'), id: 'house' }])
    const result = await runAction('water.applyPreset', { ids: ['house'], preset: 'sea' })
    expect(JSON.stringify(result)).toContain('is not a Water')
  })
})

it('gives an agent every field of the panel by the same command, one undo step', async () => {
  open([water(), water({ id: 'pool' })])
  const asked = await runAction('level.actorSchema', { kind: 'water' })
  for (const name of Object.keys(WATER_DEFAULTS))
    expect(JSON.stringify(asked)).toContain(`"${name}":{`)
  const patch = {
    depth: 7,
    waveSpread: 0.4,
    wavePhase: 90,
    reflectivity: 0.5,
    refractionIndex: 1.5,
    forwardScattering: -0.3,
    behindColor: '#ffeedd',
    cover: 0.6,
    coverColor: '#dfe8d0',
  }
  await runAction('level.updateActor', { ids: ['lake', 'pool'], patch })
  expect(waters()).toMatchObject([patch, patch])
  undoLevel()
  expect(waters()).toEqual([water(), water({ id: 'pool' })])
  redoLevel()
  expect(waters()).toMatchObject([patch, patch])
})

describe('the rows of a Water', () => {
  const waiting = (rows: { name: string; blocked?: string }[]) =>
    rows.flatMap(row => (row.blocked ? [row.name] : []))

  it('grey the shape of waves that have no height', () => {
    expect(waiting(waterWaveFields(water({ waveHeight: 0 }), null, false))).toEqual([
      'waveLength',
      'waveDirection',
      'waveSteepness',
      'waveSpread',
      'wavePhase',
    ])
    expect(waiting(waterWaveFields(water(), null, false))).toEqual([])
    expect(waiting(waterMainFields(water({ waveHeight: 0 }), null))).toEqual([])
  })

  it('grey what a water that carries nothing cannot change, but for its rank', () => {
    expect(waiting(waterMainFields(water(), 'other'))).toEqual(['waveHeight'])
    expect(waiting(waterWaveFields(water(), 'other', true))).toHaveLength(5)
    expect(waiting(waterFloatingFields(water(), 'hidden'))).toHaveLength(4)
    expect(waiting(waterCameraFields(water({ underwater: false })))).toEqual(['depth'])
  })

  it('say nothing of floating while the physics is off', () => {
    useProjectStore.setState({ project: projectOfModules({ physics: false }) })
    open([water()])
    render(<WaterSections actor={water()} />)
    expect(screen.queryByText('Flottaison')).toBeNull()
    expect(screen.getByText('Vagues')).toBeTruthy()
  })

  it('are seven at first, the rest folded', async () => {
    open([water(), sun()])
    render(<WaterSections actor={water()} />)
    await screen.findByText('Petites rides')
    const rows = [...document.querySelectorAll('[data-sc^="field:water."]')].map(one =>
      one.getAttribute('data-sc')?.replace(/\.[xz]$/, ''),
    )
    expect([...new Set(rows)]).toEqual([
      'field:water.preset',
      'field:water.main.size',
      'field:water.main.tint',
      'field:water.main.visibility',
      'field:water.main.waveHeight',
      'field:water.drawing.thinWaterCaustics',
      'field:water.drawing.thinWaterRipples',
    ])
    for (const fold of ['Vagues', 'Flottaison', 'Sous l’eau', 'Avancé'])
      expect(screen.getByText(fold)).toBeTruthy()
  })

  it('show the rank only where there are two waters', async () => {
    const ranked = () => document.querySelector('[data-sc$=".overlapPriority"]') !== null
    open([water()])
    await panel(water())
    expect(ranked()).toBe(false)
    act(() => open([water(), water({ id: 'pool' })]))
    expect(ranked()).toBe(true)
  })
})

/** The panel of `actor`, the scene's, every fold open. */
async function panel(actor: WaterActor) {
  render(<WaterSections actor={actor} />)
  await screen.findByText('Motifs de lumière au fond')
  for (const fold of document.querySelectorAll('button[aria-expanded="false"]'))
    fireEvent.click(fold)
}
/** The control of the row `name`, whichever section draws it. */
function control(name: string): Element {
  const found = document.querySelector(`[data-sc^="field:water."][data-sc$=".${name}"]`)
  if (!found) throw new Error(`no row ${name}`)
  return found
}
/** A row is greyed on its control, or on the box around a slider. */
const greyed = (name: string) => control(name).closest('[aria-disabled="true"]') !== null
const tips = () =>
  [...document.querySelectorAll('[data-tooltip-content]')]
    .map(one => one.getAttribute('data-tooltip-content'))
    .join('\n')

const sun = (fields: Partial<Actor> = {}): Actor => {
  const light = createActor('light', { light: 'directional' })
  return { ...light, id: 'sun', ...fields } as Actor // a light with a light's own fields
}

describe('what a row of a Water waits on', () => {
  it('is the water itself when it is hidden, and no other water', async () => {
    const lake = water({ visible: false })
    open([lake])
    await panel(lake)
    expect(greyed('waveHeight')).toBe(true)
    expect(tips()).toContain('Cette eau est cachée')
    expect(tips()).not.toContain('Une autre eau')
  })

  it('is the other water when it carries the waves', async () => {
    const pool = water({ id: 'pool' })
    open([water(), pool])
    await panel(pool)
    expect(greyed('waveHeight')).toBe(true)
    expect(tips()).toContain('Une autre eau')
  })

  it('is longer waves where every water at its height leaves none', async () => {
    const wide = water({ id: 'sea', width: 500, overlapPriority: -1 })
    open([water(), wide])
    await panel(water())
    const rows = ['waveHeight', 'waveDirection', 'waveLength', 'density']
    expect(rows.map(greyed)).toEqual([true, true, false, false])
    expect(tips()).toContain('trop courtes')
    const high = { ...wide.transform, position: [0, 9, 0] satisfies Vec3 }
    act(() => open([water(), { ...wide, transform: high }]))
    expect(rows.map(greyed)).toEqual([false, false, false, false])
    // The size in the world, scale included.
    const large = { ...wide.transform, scale: [40, 1, 1] satisfies Vec3 }
    act(() => open([water({ transform: large })]))
    expect(greyed('waveHeight')).toBe(true)
  })

  it('is a sun that shows, its parents with it', async () => {
    const house = (visible: boolean): Actor => ({ ...createActor('group'), id: 'house', visible })
    open([water(), house(false), sun({ parentId: 'house' })])
    await panel(water())
    expect(greyed('thinWaterCaustics')).toBe(true)
    act(() => open([water(), house(true), sun({ parentId: 'house' })]))
    expect(greyed('thinWaterCaustics')).toBe(false)
  })

  it('is the sun of the sky, on with its shadows', async () => {
    open([water()], {}, true)
    await panel(water())
    expect(greyed('thinWaterCaustics')).toBe(false)
    for (const sky of [{ sun: false }, { sun: { castShadow: false } }]) {
      act(() => open([water()], {}, sky))
      expect(greyed('thinWaterCaustics')).toBe(true)
    }
    act(() => open([water()], {}, { sun: { intensity: 3 } }))
    expect(greyed('thinWaterCaustics')).toBe(false)
    act(() => useProjectStore.setState({ project: projectOfModules({ sky: false }) }))
    expect(greyed('thinWaterCaustics')).toBe(true)
  })

  it('is no sampled light on the suns, for the light patterns', async () => {
    const lit = { thinWaterCaustics: true, sampledLights: true }
    open([water(), sun()], { ...lit, sampledLightsDirectional: false })
    await panel(water())
    expect(greyed('thinWaterCaustics')).toBe(false)
    act(() => open([water(), sun()], { ...lit, sampledLightsDirectional: true }))
    expect(['thinWaterCaustics', 'thinWaterCausticsDepth'].map(greyed)).toEqual([true, true])
    expect(tips()).toContain('Tant que « Inclure les lumières directionnelles »')
  })

  it('is a strength above 0 for the ripples, as in the settings window', async () => {
    open([water(), sun()], { thinWaterRipples: true, thinWaterRipplesStrength: 0 })
    await panel(water())
    expect(['Strength', 'Scale', 'Speed'].map(one => greyed(`thinWaterRipples${one}`))).toEqual([
      false,
      true,
      true,
    ])
  })
})

it('stops a number typed too large at the end of its range', async () => {
  open([water()])
  await panel(water())
  const type = (name: string, value: string) => {
    const input = control(name)
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value } })
    fireEvent.blur(input)
  }
  type('waveHeight', '500')
  type('size.x', '9999999')
  expect(waters()[0]).toMatchObject({
    waveHeight: WATER_RANGES.waveHeight.max,
    width: WATER_RANGES.width.max,
  })
})

it('says of the waves nothing that hangs on the game', async () => {
  open([water()])
  await panel(water())
  expect(document.body.textContent).not.toMatch(/pendant le jeu|immobile/)
})

describe('the first water of a scene, however it comes', () => {
  const lit = { thinWaterCaustics: true, thinWaterRipples: true }

  it('is lit when pasted, in one undo step', async () => {
    open([water()])
    await runAction('level.copy', { ids: ['lake'] })
    open([])
    await runAction('level.paste', {})
    expect(values()).toMatchObject(lit)
    undoLevel()
    expect(waters()).toHaveLength(0)
    expect(values()?.thinWaterCaustics).toBeUndefined()
  })

  it('is lit by any edit that brings it', () => {
    open([])
    editLevel('import', level => ({ ...level, actors: [water()] }))
    expect(values()).toMatchObject(lit)
  })

  it('leaves alone a scene that holds one', () => {
    open([water()])
    editLevel('more', level => ({ ...level, actors: [...level.actors, water({ id: 'pool' })] }))
    expect(values()).toBeUndefined()
  })
})

describe('every setting the engine has of the water has its row', () => {
  /** The members of the engine's interface `name`, read in its own source. */
  const membersOf = (source: string, name: string) => {
    const body = source.split(`export interface ${name} {`)[1]?.split('\n}')[0] ?? ''
    return [...body.matchAll(/^ {2}(\w+)\??:/gm)].map(([, member]) => member ?? '')
  }
  /** The rows each setting of a surface is set by; `[]`, the actor's own place and nothing else. */
  const ROWS: Record<string, string[]> = {
    direction: ['waveDirection', 'waveSpread'],
    wavelength: ['waveLength'],
    amplitude: ['waveHeight'],
    steepness: ['waveSteepness'],
    phase: ['wavePhase'],
    waves: ['waveHeight'],
    level: [],
    density: ['density'],
    linearDrag: ['linearDrag'],
    angularDrag: ['angularDrag'],
    current: ['current.x'],
    yield: ['yield'],
    suction: ['suction'],
    underwaterPostProcess: ['underwater'],
    overlapPriority: ['overlapPriority'],
    depth: ['depth'],
  }
  /** The outputs of a material's graph the engine's water reads, and the row of each. */
  const OUTPUTS: Record<string, string> = {
    baseColor: 'coverColor',
    opacity: 'cover',
    specular: 'reflectivity',
    roughness: 'roughness',
    refraction: 'refractionIndex',
    scatteringCoefficients: 'cloudiness',
    absorptionCoefficients: 'visibility',
    phaseG: 'forwardScattering',
    colorScaleBehindWater: 'behindColor',
  }
  /** Those of any lit surface, which say nothing of a water. A new output is sorted by hand. */
  const NOT_WATER = [
    ...['metallic', 'emissive', 'opacityMask', 'normal', 'ambientOcclusion', 'subsurfaceColor'],
    ...['anisotropy', 'tangent', 'clearCoat', 'clearCoatRoughness', 'worldPositionOffset'],
    ...['shadingModel', 'pixelDepthOffset', 'cloth', 'displacement', 'clearCoatBottomNormal'],
    ...['transmittanceColor', 'surfaceCoverage'],
  ]
  const everything = async () => {
    open([water(), water({ id: 'pool' }), sun()])
    await panel(water())
    // A fold inside a fold.
    for (const fold of document.querySelectorAll('button[aria-expanded="false"]'))
      fireEvent.click(fold)
  }

  it('of the surface', async () => {
    const members = [
      ...membersOf(wavesSource, 'WaveSpec'),
      ...membersOf(buoyancySource, 'WaterSpec'),
      ...membersOf(waterBodySource, 'WaterBodyOptions'),
    ]
    expect([...new Set(members)].sort()).toEqual(Object.keys(ROWS).sort())
    await everything()
    for (const name of Object.values(ROWS).flat()) expect(() => control(name)).not.toThrow()
  })

  it('of its material', async () => {
    expect(Object.keys(GRAPH_OUTPUTS).sort()).toEqual(
      [...Object.keys(OUTPUTS), ...NOT_WATER].sort(),
    )
    await everything()
    for (const name of Object.values(OUTPUTS)) expect(() => control(name)).not.toThrow()
  })

  it('of the actor itself', async () => {
    await everything()
    const fields = Object.keys(WATER_DEFAULTS).filter(name => !['width', 'length'].includes(name))
    for (const name of fields)
      expect(() => control(name === 'current' ? 'current.x' : name)).not.toThrow()
    expect(control('size.x')).toBeTruthy()
    expect(control('size.z')).toBeTruthy()
  })

  const family = Object.keys(schema.families.find(one => one.name === 'thinWater')?.fields ?? {})

  it('of the scene', async () => {
    expect(family.length).toBeGreaterThan(30)
    await everything()
    for (const name of family) expect(() => control(name)).not.toThrow()
  })

  // A new setting is sorted by hand: it costs, it saves, or it stands here.
  it('and says what it does to the time of an image', () => {
    const FREE = [
      ...['WaveOps', 'DepthPrepass', 'UnderwaterTest', 'UnderwaterTraceDistance'],
      ...['UnderwaterPreciseTraceDistance', 'VelocityOutputPass', 'ShadersSupportFieldShadow'],
      ...['ShadersSupportPagedShadowFiltering', 'RefractionDistanceCulling'],
      ...['RefractionDistanceCullingFadeRange', 'RefractionFresnelCulling'],
      ...['RefractionFresnelCullingFadeRange', 'RefractionDepthCulling'],
      ...['RefractionDepthCullingFadeRange', 'CausticsDepth', 'RipplesStrength', 'RipplesScale'],
      'RipplesSpeed',
    ].map(name => `thinWater${name}`)
    const sorted = [...Object.keys(FRAME_COST).filter(name => family.includes(name)), ...FREE]
    expect(sorted.sort()).toEqual([...family].sort())
    const words = fieldWordsOf('families.thinWater')
    expect(fieldHint(i18n.t, 'thinWaterCaustics', {}, words)).toContain('coûte du temps d’image')
  })
})
