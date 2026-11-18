import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { EngineSchema } from '@/engine/engineSchema'
import { emptyLevel } from '@/model/factory'
import { Project } from '@/model/project'
import { openLevel, useLevelStore } from '@/stores/level'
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
