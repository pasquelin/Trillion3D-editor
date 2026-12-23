// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { WATER_ACTIONS } from '@/features/water/actions'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor, JsonValue } from '@/model/level'
import { presetOf, WATER_PRESETS, type WaterActor } from '@/model/water'
import { closeLevel, openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { render, screen } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import {
  waterCameraFields,
  waterFloatingFields,
  WaterSections,
  waterWaveFields,
} from './WaterSection'

function water(fields: Partial<WaterActor> = {}): WaterActor {
  const actor = createActor('water')
  if (actor.kind !== 'water') throw new Error('not a water')
  return { ...actor, id: 'lake', ...fields }
}

const open = (actors: Actor[], values?: Record<string, JsonValue>) => {
  const level = emptyLevel('Main')
  const settings = values ? { ...level.settings, engine: { values } } : level.settings
  openLevel('Scenes/Main.scene.json', { ...level, settings, actors })
}
const values = () => useLevelStore.getState().level?.settings.engine?.values
const waters = () =>
  (useLevelStore.getState().level?.actors ?? []).flatMap(one => (one.kind === 'water' ? [one] : []))

beforeAll(async () => {
  await serveEngineSchema()
  registerActions([...LEVEL_ACTIONS, ...WATER_ACTIONS])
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

  it('refuses what is no water', async () => {
    open([{ ...createActor('group'), id: 'house' }])
    const result = await runAction('water.applyPreset', { ids: ['house'], preset: 'sea' })
    expect(JSON.stringify(result)).toContain('is not a Water')
  })
})

describe('the rows of a Water', () => {
  const waiting = (rows: { name: string; blocked?: string }[]) =>
    rows.flatMap(row => (row.blocked ? [row.name] : []))

  it('grey the shape of waves that have no height', () => {
    expect(waiting(waterWaveFields(water({ waveHeight: 0 }), true))).toEqual([
      'waveLength',
      'waveDirection',
      'waveSteepness',
    ])
    expect(waiting(waterWaveFields(water(), true))).toEqual([])
    expect(waiting(waterWaveFields(water(), false))).toHaveLength(4)
  })

  it('grey the floating of a water no body floats in, and the depth nothing reads', () => {
    expect(waiting(waterFloatingFields(water(), true))).toEqual([])
    expect(waiting(waterFloatingFields(water(), false))).toHaveLength(6)
    expect(waiting(waterCameraFields(water({ underwater: false })))).toEqual(['depth'])
  })

  it('say nothing of floating while the physics is off', () => {
    useProjectStore.setState({ project: projectOfModules({ physics: false }) })
    open([water()])
    render(<WaterSections actor={water()} />)
    expect(screen.queryByText('Flottaison')).toBeNull()
    expect(screen.getByText('Vagues')).toBeTruthy()
  })

  it('draw in every section, the light patterns waiting on a sun', async () => {
    open([water()], { thinWaterCaustics: true, thinWaterRipples: true })
    render(<WaterSections actor={water()} />)
    expect(await screen.findByText('Lumière et rides')).toBeTruthy()
    expect(screen.getByText('Flottaison')).toBeTruthy()
    expect(await screen.findByText('Motifs de lumière', { exact: false })).toBeTruthy()
  })
})
