import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { EngineSchema } from '@/engine/engineSchema'
import { mergedSettings } from '@/engine/engineSettings'
import { emptyLevel } from '@/model/factory'
import { parseLevel, type QualityResolution } from '@/model/level'
import { Project } from '@/model/project'
import { openLevel, redoLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { ENGINE_ACTIONS } from './actions'
import schemaText from '../../../public/engine/schema.json?raw'

/** A setting a quality group's named level writes is kept, and the answer says it has no effect. */

const project = () =>
  Project.parse({
    format: 't3d-project',
    version: 1,
    id: 'p',
    name: 'P',
    description: '',
    startLevel: 'Scenes/Main.scene.json',
    created: 1,
    template: 'blank',
  })

beforeAll(() => {
  registerActions(ENGINE_ACTIONS)
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(schemaText)))
})

const open = (quality?: object) => {
  useProjectStore.setState({ project: project(), fs: memoryFileSystem() })
  const level = emptyLevel('Main')
  openLevel('Scenes/Main.scene.json', {
    ...level,
    settings: { ...level.settings, ...(quality ? { engine: { quality } } : {}) },
  })
}

describe('engine.setSettings while the project switches a module off', () => {
  // The family the engine's schema names as acting through the sky alone (`families[].module`);
  // `as`: the file `pnpm engine:schema` writes, which the editor reads as typed.
  const sky = (JSON.parse(schemaText) as EngineSchema).families.find(one => one.module === 'sky')
  beforeEach(() => {
    open()
    useProjectStore.setState({ project: { ...project(), modules: { sky: false } } })
  })

  it('refuses a setting of a family of that module, saying so, and writes nothing', async () => {
    if (!sky) throw new Error('The engine schema names no family of the sky: pnpm engine:schema')
    const field = Object.keys(sky.fields)[0] ?? ''
    const result = await runAction('engine.setSettings', {
      scope: 'level',
      values: { [field]: null },
    })
    expect(result.ok ? '' : result.error).toContain('The sky module is switched off')
    expect(useLevelStore.getState().level?.settings.engine).toBeUndefined()
  })

  it('takes a setting of no module', async () => {
    const result = await runAction('engine.setSettings', {
      scope: 'level',
      values: { bounce: false },
    })
    expect(result.ok ? '' : result.error).toBe('')
  })
})

describe('engine.setSettings on the probes traced a share an image and the history’s one-read check', () => {
  const VALUES = {
    viewProbeAmortizedTracing: true,
    viewProbeAmortizedTracingPeriod: 8,
    temporalHistoryValidityBilinear: true,
  }
  const held = () => useLevelStore.getState().level?.settings.engine?.values
  const set = (values: object) => runAction('engine.setSettings', { scope: 'level', values }, 'mcp')
  beforeEach(() => open())

  it('writes them in one undo step, which the saved scene keeps', async () => {
    const result = await set(VALUES)
    expect(result.ok ? '' : result.error).toBe('')
    expect(held()).toEqual(VALUES)

    undoLevel()
    expect(held()).toBeUndefined()
    redoLevel()
    expect(held()).toEqual(VALUES)

    const saved = parseLevel(JSON.parse(JSON.stringify(useLevelStore.getState().level)))
    expect(saved).toMatchObject({ level: { settings: { engine: { values: VALUES } } } })
  })

  it.each([1, 17, 2.5])('refuses a period of %d images', async period => {
    expect((await set({ viewProbeAmortizedTracingPeriod: period })).ok).toBe(false)
    expect(held()).toBeUndefined()
  })
})

describe('engine.setSettings under a quality group on a named level', () => {
  beforeEach(() => open({ groups: { edgeSmoothing: 'smooth' } }))

  it('says which fields it kept without effect', async () => {
    const result = await runAction('engine.setSettings', {
      scope: 'level',
      values: { temporalAntialiasing: 'max', bounce: false },
    })
    expect(result.ok ? '' : result.error).toBe('')
    const data = result.ok ? result.data : null
    expect(data).toMatchObject({ noEffect: ['temporalAntialiasing'] })
  })

  it('answers plainly for a field no named level writes', async () => {
    const result = await runAction('engine.setSettings', {
      scope: 'level',
      values: { bounce: false },
    })
    expect(result.ok ? result.data : null).not.toHaveProperty('noEffect')
  })
})

describe('engine.setSettings with every group following the preset', () => {
  beforeEach(() => open())

  it('answers plainly', async () => {
    const result = await runAction('engine.setSettings', {
      scope: 'level',
      values: { temporalAntialiasing: 'max' },
    })
    expect(result.ok ? result.data : null).not.toHaveProperty('noEffect')
  })
})

describe('engine.setSettings given a setting by the name the engine gave up', () => {
  beforeEach(() => open())

  // Refused before: no setting of the engine's schema bears its earlier name.
  it('writes it under the name it took', async () => {
    const result = await runAction('engine.setSettings', {
      scope: 'level',
      values: { bloomScreenPercentage: 50 },
    })
    expect(result.ok ? '' : result.error).toBe('')
    expect(useLevelStore.getState().level?.settings.engine?.values).toEqual({
      bloomResolutionShare: 50,
    })
  })
})

describe('engine.setQuality on a level that inherits the project’s resolution', () => {
  /** The project's resolution under a level of none: the level's page shows the project's. */
  const inheriting = (resolution: QualityResolution) => {
    open()
    useProjectStore.setState({ project: { ...project(), engine: { quality: { resolution } } } })
  }
  const levelQuality = () => useLevelStore.getState().level?.settings.engine?.quality
  const setLevel = async (resolution: object) => {
    const result = await runAction('engine.setQuality', { scope: 'level', resolution })
    expect(result.ok ? '' : result.error).toBe('')
    return levelQuality()?.resolution
  }

  it('gives the inherited mode its own share back when its scale is reset', async () => {
    inheriting({ mode: 'native', scale: 0.33 })
    expect(await setLevel({ scale: null })).toEqual({ mode: 'native' })
  })

  it('keeps the inherited mode and Adaptive under a scale of one’s own', async () => {
    inheriting({ mode: 'fast', dynamic: true })
    expect(await setLevel({ scale: 0.4 })).toEqual({ mode: 'fast', scale: 0.4, dynamic: true })
  })

  it('unticks Adaptive on the inherited mode, keeping it', async () => {
    inheriting({ mode: 'fast', dynamic: true })
    expect(await setLevel({ dynamic: false })).toEqual({ mode: 'fast', dynamic: false })
  })

  it('stores the engine’s own over an inherited mode, which would come back otherwise', async () => {
    inheriting({ mode: 'fast', scale: 0.6 })
    expect(await setLevel({ standard: true })).toEqual({ mode: 'native', standard: true })
    inheriting({ mode: 'fast', dynamic: true })
    expect(await setLevel({ standard: true })).toEqual({
      mode: 'native',
      standard: true,
      dynamic: true,
    })
    inheriting({ mode: 'native', standard: true, dynamic: true })
    expect(await setLevel({ dynamic: false })).toEqual({ mode: 'native', standard: true })
  })

  it('leaves the engine’s own for Native under a scale, Adaptive kept', async () => {
    inheriting({ mode: 'native', standard: true, dynamic: true })
    expect(await setLevel({ scale: 0.45 })).toEqual({ mode: 'native', scale: 0.45, dynamic: true })
  })

  it('stores a scale on a mode’s share as that mode over the inherited one, Adaptive kept', async () => {
    inheriting({ mode: 'sharp', dynamic: true })
    expect(await setLevel({ scale: 0.33 })).toEqual({ mode: 'turbo', dynamic: true })
    // The inherited mode's own share: the level follows the project again.
    expect(await setLevel({ scale: 0.67 })).toBeUndefined()
  })

  it('stores that mode, with no scale, Adaptive kept; another scale stays one’s own', async () => {
    // A level of its own resolution: none inherited.
    open()
    expect(await setLevel({ scale: 0.8, dynamic: true })).toEqual({
      mode: 'native',
      scale: 0.8,
      dynamic: true,
    })
    expect(await setLevel({ scale: 0.33 })).toEqual({ mode: 'turbo', dynamic: true })
    expect(await setLevel({ scale: 0.5 })).toEqual({ mode: 'fast', dynamic: true })
    expect(await setLevel({ scale: 0.45 })).toEqual({ mode: 'fast', scale: 0.45, dynamic: true })
  })

  it('reads the level’s own resolution alone once it has one', async () => {
    inheriting({ mode: 'fast', dynamic: true })
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        settings: {
          ...state.level.settings,
          engine: { quality: { resolution: { mode: 'sharp' } } },
        },
      },
    }))
    expect(await setLevel({ scale: 0.4 })).toEqual({ mode: 'sharp', scale: 0.4 })
  })

  it('writes nothing of the resolution when the change asks none of it', async () => {
    inheriting({ mode: 'fast', dynamic: true })
    const result = await runAction('engine.setQuality', { scope: 'level', preset: 'fine' })
    expect(result.ok ? '' : result.error).toBe('')
    expect(levelQuality()).toEqual({ preset: 'fine', groups: {} })
  })
})

describe('engine.setQuality on a level brought back to the project’s resolution', () => {
  const inheriting = (resolution: QualityResolution) => {
    open()
    useProjectStore.setState({ project: { ...project(), engine: { quality: { resolution } } } })
  }
  const set = async (scope: 'level', resolution: object) => {
    const result = await runAction('engine.setQuality', { scope, resolution })
    expect(result.ok ? '' : result.error).toBe('')
  }
  /** The project changed afterwards, as its own page would (its file left aside here). */
  const projectTo = (resolution: QualityResolution) =>
    useProjectStore.setState(state => ({
      project: state.project && { ...state.project, engine: { quality: { resolution } } },
    }))
  const levelResolution = () => useLevelStore.getState().level?.settings.engine?.quality?.resolution
  /** What the level's page shows and its world draws: the project's under the level's own. */
  const shown = () =>
    mergedSettings(useProjectStore.getState().project, useLevelStore.getState().level).quality
      ?.resolution

  it('follows the project again after Adaptive ticked then unticked', async () => {
    inheriting({ mode: 'fast' })
    await set('level', { dynamic: true })
    expect(levelResolution()).toEqual({ mode: 'fast', dynamic: true })

    await set('level', { dynamic: false })
    expect(levelResolution()).toBeUndefined()
    expect(shown()).toEqual({ mode: 'fast' })

    projectTo({ mode: 'turbo' })
    expect(shown()).toEqual({ mode: 'turbo' })
  })

  it('stores nothing when the level picks what the project already holds: its mode, or the engine’s own', async () => {
    inheriting({ mode: 'fast', dynamic: false })
    await set('level', { mode: 'fast', scale: null })
    expect(levelResolution()).toBeUndefined()

    inheriting({ mode: 'native', standard: true })
    await set('level', { standard: true })
    expect(levelResolution()).toBeUndefined()
    expect(shown()).toEqual({ mode: 'native', standard: true })
  })

  it('lets go of the level’s own once it says what the project says', async () => {
    inheriting({ mode: 'fast' })
    await set('level', { mode: 'sharp' })
    expect(levelResolution()).toEqual({ mode: 'sharp' })

    await set('level', { mode: 'fast' })
    expect(levelResolution()).toBeUndefined()
    expect(shown()).toEqual({ mode: 'fast' })
  })

  it('keeps a level’s own that differs, and the page shows it', async () => {
    inheriting({ mode: 'native', scale: 0.33 })
    await set('level', { scale: null })
    expect(shown()).toEqual({ mode: 'native' })
  })
})
