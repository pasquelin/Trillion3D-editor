import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { Project } from '@/model/project'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SOUND_ACTIONS } from './actions'

/** The project as written: `updateProject` stores what it is handed, as the real one does. */
vi.mock('@/project/projects', () => ({
  updateProject: async (patch: Partial<Project>) => {
    const project = { ...useProjectStore.getState().project, ...patch }
    // `as`: the test's project carries only the fields these actions read and write.
    useProjectStore.setState({ project: project as Project })
    return project
  },
}))

const ok = async (name: string, input: unknown) => {
  const result = await runAction(name, input)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

beforeAll(() => registerActions(SOUND_ACTIONS))

beforeEach(() => {
  // `as`: the actions read the project's audio alone.
  useProjectStore.setState({ project: { name: 'Test' } as Project, fs: memoryFileSystem({}) })
  useEditorStore.setState({ realtimeAudio: false })
})

describe('sound actions', () => {
  it('turns the viewport’s real-time audio on and off', async () => {
    await ok('sound.setRealtime', { on: true })
    expect(useEditorStore.getState().realtimeAudio).toBe(true)
    await ok('sound.setRealtime', { on: false })
    expect(useEditorStore.getState().realtimeAudio).toBe(false)
  })

  it('writes a sound class into the project, its other fields kept', async () => {
    await ok('sound.setClass', { group: 'music', volume: 0.4 })
    expect(await ok('sound.setClass', { group: 'music', maxCount: 4, rule: 'preventNew' })).toEqual(
      { group: 'music', volume: 0.4, maxCount: 4, rule: 'preventNew' },
    )
    expect(useProjectStore.getState().project?.audio?.groups?.music).toEqual({
      volume: 0.4,
      maxCount: 4,
      rule: 'preventNew',
    })
  })

  it('puts a field back to its default with null', async () => {
    await ok('sound.setClass', { group: 'master', maxCount: 8 })
    const reset = await ok('sound.setClass', { group: 'master', maxCount: null })
    expect(reset).toMatchObject({ maxCount: 32 })
  })

  it('refuses a volume out of 0 to 1', async () => {
    const result = await runAction('sound.setClass', { group: 'sfx', volume: 2 })
    expect(result.ok).toBe(false)
  })
})
