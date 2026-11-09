import { beforeEach, describe, expect, it, vi } from 'vitest'
import { compiledModelOf } from './compiledModelOf'

const { runAction } = vi.hoisted(() => ({ runAction: vi.fn() }))

vi.mock('@/core/actions/registry', () => ({ runAction }))
vi.mock('./jobs', () => ({ JobGone: class extends Error {}, waitForJob: vi.fn() }))
vi.mock('./modelSource', () => ({ modelFolderOf: () => 'Models/Chest' }))
vi.mock('@/model/compiledModel', () => ({ compiledManifestIn: async () => null }))
vi.mock('@/stores/project', () => ({ projectFs: () => ({}) }))
vi.mock('./compileStore', () => ({
  isFinal: () => true,
  jobById: () => null,
  newestCompileOf: () => null,
  useCompileStore: { getState: () => ({ jobs: [] }) },
}))

describe('the compiled model of a source', () => {
  beforeEach(() => {
    runAction.mockReset()
    runAction.mockResolvedValue({ ok: false })
  })

  it('starts one compile for two who ask at once: a drop and a tab, say', async () => {
    await Promise.all([compiledModelOf('Models/Chest.glb'), compiledModelOf('Models/Chest.glb')])

    expect(runAction).toHaveBeenCalledTimes(1)
  })

  it('asks again once the last answer is in: a failed compile may be tried again', async () => {
    await compiledModelOf('Models/Chest.glb')
    await compiledModelOf('Models/Chest.glb')

    expect(runAction).toHaveBeenCalledTimes(2)
  })
})
