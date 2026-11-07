import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import { Project } from '@/model/project'
import { openLevel } from '@/stores/level'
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
