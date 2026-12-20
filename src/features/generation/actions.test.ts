import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { aiRoleId } from '@shared/domain/aiRole'
import type { Job } from '@shared/domain/job'
import type { ModelPage, ModelSummary } from '@shared/domain/model'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { selectEntries, useContentStore } from '@/features/content/contentStore'
import { useGeneration } from '@/stores/generation'
import { useJobs } from '@/stores/jobs'
import { useModels } from '@/stores/models'
import { useProjectStore } from '@/stores/project'
import { ok } from '@/testing/actions-fixtures'
import { crowdedManager } from '@/testing/jobManager-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { GENERATION_ACTIONS } from './actions'
import { generatorChanged, generatorHost } from './generatorBridge'

const service = vi.hoisted(() => ({
  describeModel: vi.fn(async (modelId: string) => ({ id: modelId })),
  estimateCost: vi.fn(async () => null),
  searchModels: vi.fn(async (): Promise<ModelPage> => ({ items: [], cursor: null })),
}))

vi.mock('@/services/generation', () => ({ generation: { provider: service } }))

/** The panel chassis, reduced to whether the generator is shown and the wake-up it sends. */
const chassis = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  return {
    shown: true,
    /** What keeps the panel off — the editor loading, a tab that does not offer it —, null when none. */
    refusal: null as string | null, // `as`: the hoisted object's field holds a refusal later
    listeners,
    panelsStore: {
      getState: () => ({}),
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
    },
  }
})

vi.mock('@/features/shell/panels', () => ({
  isShownIn: () => chassis.shown,
  panelRefusal: () => chassis.refusal,
  revealPanel: () => Promise.resolve(),
  panelsStore: chassis.panelsStore,
}))

const TXT23D = aiRoleId('3d', 'txt23d')
const IMG23D = aiRoleId('3d', 'img23d')

beforeAll(() => {
  if (actionNamed('generator.prepare')) return
  registerActions(GENERATION_ACTIONS)
})

let release = (): void => undefined

beforeEach(() => {
  chassis.shown = true
  chassis.refusal = null
  service.describeModel.mockClear()
  useProjectStore.setState({ fs: memoryFileSystem({}) })
  useGeneration.setState({ family: 'image', forcedCapability: null })
  useModels.setState({ selected: {}, preset: {}, preparations: 0 })
  useJobs.setState({ jobs: [] })
})

afterEach(() => {
  release()
  release = () => undefined
})

/** The preparation the fake panel's form was last filled for, as `Generator.tsx` tags it. */
let filledFor = 0

/** The form reports values filled from the latest preparation. */
function fillForm(): void {
  filledFor = useModels.getState().preparations
  generatorChanged()
}

/** The panel as it arms a form: filled once its form reported the latest preparation. */
function mountPanel(): void {
  filledFor = 0
  release = generatorHost.hold({
    armed: () => {
      const { forcedCapability: role } = useGeneration.getState()
      const modelId = role ? useModels.getState().selected[role] : undefined
      if (!role || !modelId || filledFor !== useModels.getState().preparations) return null
      return { modelId, operation: role, family: '3d', parameters: {}, sources: [] }
    },
    refused: () => null,
    submit: async () => null,
  })
}

const job = (status: Job['status'], progress: number): Job => ({
  id: 'job-1',
  targetId: 'model-a',
  label: 'Model A',
  status,
  progress,
  createdAt: '2026-11-06T10:00:00Z',
  assetIds: [],
})

describe('the answers an agent reads', () => {
  it('prices into an object, null where the API declines', async () => {
    expect(await ok('cost.estimate', { modelId: 'model-a', parameters: {} })).toEqual({
      estimate: null,
    })
  })

  it('reads the armed generation into an object, null with no panel', async () => {
    expect(await ok('generator.readArmedGeneration', {})).toEqual({ armed: null })
  })
})

describe('the operation an agent names', () => {
  it('is refused when the family has no such operation, with the ones it has', async () => {
    const answer = await runAction('models.select', {
      family: '3d',
      modelId: 'model-a',
      operation: 'txt2img',
    })

    expect(answer).toEqual({ ok: false, error: expect.stringContaining('txt23d, img23d') })
    expect(useModels.getState().selected).toEqual({})
  })

  it('is the family’s first when none is named, and takes the role spelling too', async () => {
    expect(await ok('models.select', { family: '3d', modelId: 'model-a' })).toEqual({
      role: TXT23D,
    })
    expect(
      await ok('models.select', { family: '3d', modelId: 'model-b', operation: IMG23D }),
    ).toEqual({ role: IMG23D })
  })
})

describe('models.select', () => {
  it('records the choice and leaves the panel where it stands', async () => {
    await ok('models.select', { family: '3d', modelId: 'model-a', operation: 'img23d' })

    expect(useModels.getState().selected).toEqual({ [IMG23D]: 'model-a' })
    expect(useGeneration.getState()).toMatchObject({ family: 'image', forcedCapability: null })
  })
})

describe('generator.aim', () => {
  it('forces an operation, then goes back to following the selection', async () => {
    expect(await ok('generator.aim', { family: '3d', operation: 'img23d' })).toEqual({
      family: '3d',
      operation: IMG23D,
    })
    expect(await ok('generator.aim', { family: '3d', operation: null })).toEqual({
      family: '3d',
      operation: null,
    })
  })

  it('keeps the operation on the same family when none is named, and drops it on another', async () => {
    await ok('generator.aim', { family: '3d', operation: 'img23d' })

    expect(await ok('generator.aim', { family: '3d' })).toEqual({ family: '3d', operation: IMG23D })
    expect(await ok('generator.aim', { family: 'image' })).toEqual({
      family: 'image',
      operation: null,
    })
  })
})

describe('generator.dropSource', () => {
  it('unpicks the file, as the row’s ✕ does', async () => {
    selectEntries(['Images/a.png', 'Images/b.png'])

    await ok('generator.dropSource', { path: 'Images/a.png' })

    expect(useContentStore.getState().selection).toEqual(['Images/b.png'])
  })
})

describe('models.search', () => {
  const model = (id: string): ModelSummary => ({
    id,
    name: id,
    family: 'texture',
    runsOn: 'scenario',
    capabilities: [],
    tags: [],
  })
  const ids = async (input: Record<string, unknown>) => {
    const answer = await runAction('models.search', input)
    if (!answer.ok) throw new Error(answer.error)
    // `as`: the action answers a list of models, of which only the ids are read here.
    return (answer.data as { id: string }[]).map(one => one.id)
  }

  beforeEach(() => service.searchModels.mockReset())

  // A sparse family is filtered locally: its models can sit several pages on.
  it('walks on until its limit is met, each model once', async () => {
    service.searchModels
      .mockResolvedValueOnce({ items: [], cursor: 'two' })
      .mockResolvedValueOnce({ items: [model('a')], cursor: 'three' })
      .mockResolvedValueOnce({ items: [model('a'), model('b')], cursor: null })

    expect(await ids({ family: 'texture', limit: 5 })).toEqual(['a', 'b'])
  })

  // The panel's walk, shared: a listing that hands its cursor back would answer the same page again.
  it('stops where the cursor comes back unchanged', async () => {
    service.searchModels.mockResolvedValue({ items: [model('a')], cursor: 'same' })

    expect(await ids({ family: 'texture', limit: 5 })).toEqual(['a'])
    expect(service.searchModels).toHaveBeenCalledTimes(2)
  })

  it('answers with the family when no model of it carries the name', async () => {
    service.searchModels
      .mockResolvedValueOnce({ items: [], cursor: null })
      .mockResolvedValueOnce({ items: [model('a')], cursor: null })

    expect(await ids({ family: 'texture', query: 'knight' })).toEqual(['a'])
    expect(service.searchModels).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ search: 'knight' }),
    )
  })

  it('refuses an operation named without its family, rather than ignoring it', async () => {
    expect(await runAction('models.search', { operation: 'txt23d' })).toMatchObject({ ok: false })
    expect(service.searchModels).not.toHaveBeenCalled()
  })

  it('says a refusal as a sentence with the way forward, not as its bare code', async () => {
    service.searchModels.mockResolvedValue({ items: [], cursor: null, refused: 'missing' })

    const answer = await runAction('models.search', { family: 'texture' })

    expect(answer.ok === false && answer.error).toContain('accounts.add')
  })
})

describe('generator.prepare', () => {
  const prepare = (modelId = 'model-a') =>
    runAction('generator.prepare', { family: '3d', modelId, parameters: { prompt: 'a robot' } })

  it('answers once the panel has taken the preparation', async () => {
    mountPanel()
    let settled = false
    const answer = prepare().then(result => {
      settled = true
      return result
    })
    await vi.waitFor(() => expect(useModels.getState().preset[TXT23D]).toBeDefined())

    expect(settled).toBe(false)
    fillForm()

    expect(await answer).toMatchObject({ ok: true, data: { modelId: 'model-a' } })
  })

  it('is refused at once with the service’s reason, before anything moves', async () => {
    service.describeModel.mockRejectedValueOnce(new Error('missing'))

    expect(await prepare()).toEqual({ ok: false, error: 'missing' })
    expect(useGeneration.getState().family).toBe('image')
    expect(useModels.getState().preset).toEqual({})
  })

  // No form fills while the editor loads: refused then, the Generator left as it was.
  it('is refused while the editor loads, before anything moves', async () => {
    chassis.refusal = 'No panel opens while the editor is loading'

    expect(await prepare()).toEqual({ ok: false, error: chassis.refusal })
    expect(useGeneration.getState().family).toBe('image')
    expect(useModels.getState().preset).toEqual({})
  })

  it('is refused with no project open', async () => {
    useProjectStore.setState({ fs: null })

    expect(await prepare()).toMatchObject({ ok: false })
    expect(service.describeModel).not.toHaveBeenCalled()
  })

  it('is refused once the panel is hidden before its form is filled', async () => {
    const answer = prepare()
    await vi.waitFor(() => expect(useModels.getState().preset[TXT23D]).toBeDefined())

    chassis.shown = false
    for (const listener of chassis.listeners) listener()

    expect(await answer).toEqual({ ok: false, error: expect.stringContaining('closed') })
  })

  it('is refused once the panel is torn down after it came up', async () => {
    mountPanel()
    const answer = prepare()
    await vi.waitFor(() => expect(useModels.getState().preset[TXT23D]).toBeDefined())

    release()

    expect(await answer).toEqual({ ok: false, error: expect.stringContaining('closed') })
  })

  it('is refused once another model is chosen meanwhile', async () => {
    mountPanel()
    const answer = prepare()
    await vi.waitFor(() => expect(useModels.getState().preset[TXT23D]).toBeDefined())

    await ok('models.select', { family: '3d', modelId: 'model-b' })

    expect(await answer).toEqual({ ok: false, error: expect.stringContaining('another model') })
  })
})

describe('job.readCloudGeneration', () => {
  it('says why a job failed, its code and what to do about it', async () => {
    useJobs.setState({ jobs: [{ ...job('failed', 0.5), error: 'rate-limited' }] })

    expect(await ok('job.readCloudGeneration', { jobId: 'job-1' })).toMatchObject({
      error: 'rate-limited',
      reason: expect.stringContaining('in a minute'),
    })
  })
})

describe('job.cancelCloudGeneration', () => {
  // The cloud has finished and its files are being filed: answered done, nothing would have stopped.
  it('refuses a job too late to cancel, and says what to call instead', async () => {
    const cancel = vi.fn(async () => undefined)
    useJobs.setState({ jobs: [{ ...job('queued', 0), landing: true }], cancel })

    const answer = await runAction('job.cancelCloudGeneration', { jobId: 'job-1' }, 'mcp')

    expect(answer).toEqual({
      ok: false,
      error: expect.stringContaining('job.waitForCloudGeneration'),
    })
    expect(cancel).not.toHaveBeenCalled()
  })

  // Its project closed during the cancel: answered with the job as last seen.
  it('answers the job as last seen when it leaves the list during the cancel', async () => {
    const cancel = vi.fn(async () => useJobs.setState({ jobs: [] }))
    useJobs.setState({ jobs: [job('running', 0.5)], cancel })

    const answer = await runAction('job.cancelCloudGeneration', { jobId: 'job-1' }, 'mcp')

    expect(answer).toMatchObject({ ok: true, data: { id: 'job-1', status: 'running' } })
    expect(cancel).toHaveBeenCalledWith('job-1')
  })

  // Evicted as it settled, the oldest job of a long session answered as it stood before the cancel.
  it('answers a queued job cancelled behind a full history of finished ones', async () => {
    const { manager, queued } = await crowdedManager({
      onListChanged: jobs => useJobs.setState({ jobs: [...jobs] }),
      onProgress: progress => useJobs.getState().apply(progress),
    })
    useJobs.setState({ jobs: manager.list(), cancel: manager.cancel })

    const answer = await runAction('job.cancelCloudGeneration', { jobId: queued.id }, 'mcp')

    expect(answer).toMatchObject({ ok: true, data: { id: queued.id, status: 'cancelled' } })
  })
})

describe('job.waitForCloudGeneration', () => {
  it('answers at once, as last seen, when the job leaves the list', async () => {
    useJobs.setState({ jobs: [job('queued', 0)] })
    const answer = runAction('job.waitForCloudGeneration', { jobId: 'job-1' })

    useJobs.setState({ jobs: [job('running', 0.9)] })
    useJobs.setState({ jobs: [] })

    expect(await answer).toMatchObject({ ok: true, data: { status: 'running', progress: 90 } })
  })

  it('waits no longer than the bridge does', async () => {
    useJobs.setState({ jobs: [job('running', 0.5)] })

    const answer = await runAction('job.waitForCloudGeneration', {
      jobId: 'job-1',
      timeoutMs: 60_000,
    })

    expect(answer.ok).toBe(false)
  })
})
