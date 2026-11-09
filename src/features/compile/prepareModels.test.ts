// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import type { Level } from '@/model/level'
import { openLevel } from '@/stores/level'
import { useTasks } from '@/stores/tasks'
import { compileJob } from '@/testing/compileJob-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { patchJob, useCompileStore } from './compileStore'
import {
  batchProgress,
  modelsPrepared,
  modelsToMake,
  namedModels,
  prepareModels,
  usePreparing,
} from './prepareModels'

const { startCompile, cancelCompile } = vi.hoisted(() => ({
  startCompile: vi.fn(),
  cancelCompile: vi.fn(),
}))
vi.mock('./jobs', () => ({ startCompile, cancelCompile }))
vi.mock('./compileAvailability', () => ({ compileUnavailable: () => null }))

const LAMP = 'Models/lamp/native/full/manifest.json'
const TREE = 'Models/tree/native/full/manifest.json'
const GHOST = 'Models/ghost/native/full/manifest.json'

/** A scene of model actors, each naming `manifest`. */
const sceneOf = (...manifests: string[]): Level => ({
  ...emptyLevel('Main'),
  actors: manifests.map((source, at) => ({
    ...createActor('model', { name: `Model ${at}` }),
    id: `model-${at}`,
    source,
  })),
})

let jobCount = 0
beforeEach(() => {
  jobCount = 0
  startCompile.mockReset()
  cancelCompile.mockReset()
  // A queued job in the store, as the runner lays one.
  startCompile.mockImplementation(
    async ({ source, target }: { source: string; target: string }) => {
      const laid = compileJob(`job-${++jobCount}`, 'queued', { source, target })
      useCompileStore.setState(state => ({ jobs: [laid, ...state.jobs] }))
      return laid
    },
  )
  useCompileStore.setState({ jobs: [] })
  usePreparing.setState({ batch: null })
})

describe('the models a scene names', () => {
  it('are counted by manifest, nothing else of the scene taken for one', () => {
    const named = namedModels(sceneOf(LAMP, LAMP, TREE))
    expect([...named]).toEqual([
      [LAMP, 2],
      [TREE, 1],
    ])
  })

  it('are made from the source of their name, the most named first', async () => {
    const fs = memoryFileSystem({
      'Models/lamp.glb': 'glb',
      'Models/tree.glb': 'glb',
      'Models/car/car.fbx': 'fbx',
      'Models/hero/.compile.json': JSON.stringify({ source: 'Art/Hero.blend' }),
      'Art/Hero.blend': 'blend',
      [TREE]: '{}',
    })
    const car = 'Models/car/native/full/manifest.json'
    const hero = 'Models/hero/native/full/manifest.json'
    const named = new Map([
      [LAMP, 1],
      [TREE, 9],
      [car, 2],
      [hero, 3],
    ])

    const { toMake, unsourced } = await modelsToMake(fs, named)

    expect(toMake).toEqual([
      { source: 'Art/Hero.blend', target: 'Models/hero' },
      { source: 'Models/car/car.fbx', target: 'Models/car' },
      { source: 'Models/lamp.glb', target: 'Models/lamp' },
    ])
    expect(unsourced).toEqual([])
  })

  it('without a source, or in a cache no compile writes, are said unmakeable', async () => {
    const fs = memoryFileSystem({ 'Models/odd.glb': 'glb' })
    const odd = 'Models/odd/native/lod/manifest.json'
    const { toMake, unsourced } = await modelsToMake(
      fs,
      new Map([
        [GHOST, 2],
        [odd, 1],
      ]),
    )
    expect(toMake).toEqual([])
    expect(unsourced).toEqual([GHOST, odd])
  })
})

describe('preparing a project', () => {
  it('compiles every scene’s missing models once, follows them as one task, then closes', async () => {
    const fs = memoryFileSystem({
      'Models/lamp.glb': 'glb',
      'Models/tree.glb': 'glb',
      'Scenes/Main.scene.json': JSON.stringify(sceneOf(LAMP)),
      'Scenes/Park.scene.json': JSON.stringify(sceneOf(TREE, LAMP)),
    })
    openInStore(fs)
    openLevel('Scenes/Main.scene.json', sceneOf(LAMP))

    const [first, again] = await Promise.all([
      prepareModels({ scope: 'project', retry: true }),
      prepareModels({ scope: 'level', retry: true }),
    ])

    expect(startCompile).toHaveBeenCalledTimes(2)
    expect(first.jobs).toEqual(['job-1', 'job-2'])
    // The second found the lamp compiling and joined it.
    expect(again.jobs).toEqual(['job-1'])
    expect(again.task).toBe(first.task)
    expect(usePreparing.getState().batch?.shown).toBe(true)

    patchJob('job-1', { state: 'done', ratio: 1 })
    expect(useTasks.getState().running[first.task ?? '']?.ratio).toBe(0.5)
    patchJob('job-2', { state: 'done', ratio: 1 })

    await vi.waitFor(() => expect(usePreparing.getState().batch).toBeNull())
  })

  it('keeps the window open on what went wrong', async () => {
    const fs = memoryFileSystem({ 'Models/lamp.glb': 'glb' })
    openInStore(fs)
    openLevel('Scenes/Main.scene.json', sceneOf(LAMP, GHOST))

    const prepared = await prepareModels({ scope: 'level', retry: true })
    expect(prepared.unsourced).toEqual([GHOST])
    patchJob('job-1', { state: 'failed', error: 'out of memory' })

    // The task over, the window stays to say what went wrong.
    await vi.waitFor(() => expect(useTasks.getState().running).toEqual({}))
    const batch = usePreparing.getState().batch
    expect(batch && batchProgress(batch, useCompileStore.getState().jobs)).toMatchObject({
      stopped: true,
      failed: [{ source: 'Models/lamp.glb', error: 'out of memory' }],
    })
  })

  it('stops the compiles it waits on when stopped', async () => {
    const fs = memoryFileSystem({ 'Models/lamp.glb': 'glb' })
    openInStore(fs)
    openLevel('Scenes/Main.scene.json', sceneOf(LAMP))

    const { task } = await prepareModels({ scope: 'level', retry: true })
    useTasks.getState().cancelTask(task ?? '')

    await vi.waitFor(() => expect(cancelCompile).toHaveBeenCalledWith('job-1'))
    expect(usePreparing.getState().batch).toBeNull()
  })

  it('leaves alone, when stopped, a compile it only joined', async () => {
    const fs = memoryFileSystem({ 'Models/lamp.glb': 'glb', 'Models/tree.glb': 'glb' })
    openInStore(fs)
    // The lamp's compile was asked elsewhere, before the scene opened.
    await startCompile({ source: 'Models/lamp.glb', target: 'Models/lamp' })
    openLevel('Scenes/Main.scene.json', sceneOf(LAMP, TREE))

    const { task, jobs } = await prepareModels({ scope: 'level', retry: true })
    expect(jobs).toEqual(['job-1', 'job-2'])
    useTasks.getState().cancelTask(task ?? '')

    await vi.waitFor(() => expect(cancelCompile).toHaveBeenCalledWith('job-2'))
    expect(cancelCompile).not.toHaveBeenCalledWith('job-1')
  })

  it('starts again, on a scene’s opening, no model whose compile failed', async () => {
    const fs = memoryFileSystem({ 'Models/lamp.glb': 'glb' })
    openInStore(fs)
    openLevel('Scenes/Main.scene.json', sceneOf(LAMP))
    await prepareModels({ scope: 'level', retry: true })
    patchJob('job-1', { state: 'failed', error: 'out of memory' })

    expect((await prepareModels({ scope: 'level', retry: false })).jobs).toEqual([])
    expect((await prepareModels({ scope: 'level', retry: true })).jobs).toEqual(['job-2'])
  })

  it('starts again, on a scene’s opening, a model whose compile was only interrupted', async () => {
    const fs = memoryFileSystem({ 'Models/lamp.glb': 'glb' })
    openInStore(fs)
    openLevel('Scenes/Main.scene.json', sceneOf(LAMP))
    await prepareModels({ scope: 'level', retry: true })
    // Its project was left mid-compile, or the bridge went.
    patchJob('job-1', { state: 'failed', error: 'project changed', interrupted: true })

    expect((await prepareModels({ scope: 'level', retry: false })).jobs).toEqual(['job-2'])
  })

  it('starts nothing when every model is compiled', async () => {
    const fs = memoryFileSystem({ 'Models/lamp.glb': 'glb', [LAMP]: '{}' })
    openInStore(fs)
    openLevel('Scenes/Main.scene.json', sceneOf(LAMP))

    expect(await prepareModels({ scope: 'level', retry: true })).toEqual({
      task: null,
      jobs: [],
      unsourced: [],
      refused: [],
    })
    expect(usePreparing.getState().batch).toBeNull()
  })
})

describe('an export waiting on the preparations', () => {
  // Each compile waits on the page's checks before it is listed: an export reading the list at
  // once would find the scene's models missing.
  it('settles once every model a preparation compiles is listed, however slowly each starts', async () => {
    openInStore(memoryFileSystem({ 'Models/lamp.glb': 'glb', 'Models/tree.glb': 'glb' }))
    openLevel('Scenes/Main.scene.json', sceneOf(LAMP, TREE))
    let checked: () => void = () => undefined
    const checks = new Promise<void>(resolve => (checked = () => resolve()))
    const laid = startCompile.getMockImplementation()
    startCompile.mockImplementation(async (model: { source: string; target: string }) => {
      await checks
      return laid?.(model)
    })

    const preparing = prepareModels({ scope: 'level', retry: true })
    const prepared = modelsPrepared()
    let done = false
    void prepared.then(() => (done = true))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(done).toBe(false)
    checked()
    await prepared

    const targets = useCompileStore.getState().jobs.map(job => job.target)
    expect(targets.sort()).toEqual(['Models/lamp', 'Models/tree'])
    await preparing
  })
})
