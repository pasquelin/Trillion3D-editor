import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserCompilation } from 'trillion3d'
import type { BridgeEvent } from '@/mcp/bridgeClient'
import { i18n } from '@/i18n/i18n'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { stageRefusal } from '@/features/sequenceEditor/workingScene'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { emptyLevel } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import {
  closeLevelDocuments,
  holdLevelCommands,
  levelDocumentState,
  openLevel,
  SCENE_DOCUMENT,
  useLevelStore,
} from '@/stores/level'
import { useLogStore } from '@/stores/editor'
import { aimAtProject, ProjectChanged } from '@/stores/project'
import { compileJob } from '@/testing/compileJob-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { webGpu, webGpuLackingWgsl } from '@/testing/webGpu-fixtures'
import { decoder, walkFiles, type FileSystem } from '@/vfs/types'
import {
  clearFinishedJobs,
  isFinal,
  jobById,
  openProjectJobs,
  useCompileStore,
  type CompileJob,
} from './compileStore'
import {
  holdPacking,
  listSourceNodes,
  retryCompile,
  startCompile,
  startWorldCompile,
  waitForJob,
} from './jobs'
import { moveFiles } from '@/project/fileOps'
import { jobSummary } from './jobSummary'
import { PAGE_BLOCKS, type PageBlock, type Runner } from './compileRoute'
import { worldFileOf } from './worldFile'

const mocks = vi.hoisted(() => ({
  /** Whether the page's engine loads. */
  engine: { loads: true },
  /** The page's engine, as a job asks for it: whether it was asked at all. */
  loadEngine: vi.fn(),
  /** What keeps the page from compiling, if anything. */
  // `as`: a bare null would type the field as null alone, and a test sets a block in it.
  page: null as PageBlock | null,
  compileInPage: vi.fn(),
  listInPage: vi.fn(),
  fetchBytes: vi.fn(),
  /** Run while a compile is being started, as its reads are: what may happen meanwhile. */
  duringStart: (): void => undefined,
  /** What a compile done places, when not the model it compiled (`placedModel`). */
  placed: null as object | null,
  bridge: { on: false, told: (_event: BridgeEvent) => undefined },
  link: {
    http: 'http://127.0.0.1:5198',
    session: 'session',
    version: 'test',
    compiler: { available: true, version: null, reason: null },
    send: vi.fn(),
  },
}))

vi.mock('@/mcp/bridgeClient', () => ({
  bridgeLink: () => (mocks.bridge.on ? mocks.link : null),
  onBridgeEvent: (listener: (event: BridgeEvent) => undefined) => {
    mocks.bridge.told = listener
    return () => undefined
  },
  onBridgeLink: () => () => undefined,
}))
vi.mock('./compileAvailability', () => ({
  pageBlock: async () => {
    mocks.duringStart()
    return mocks.page
  },
  bridgeCompiler: () => (mocks.bridge.on ? 'ready' : 'none'),
}))
vi.mock('./pageCompile', async importOriginal => ({
  ...(await importOriginal<typeof import('./pageCompile')>()),
  compileInPage: mocks.compileInPage,
  listInPage: mocks.listInPage,
}))
// The engine's own test of WebGPU answers for the engine loaded.
vi.mock('@/engine/loadEngine', async importOriginal => {
  const { engineAskingWebGpu } = await import('@/testing/webGpu-fixtures')
  mocks.loadEngine.mockImplementation(async () => {
    if (!mocks.engine.loads) throw new Error('engine/engine.js: HTTP 404')
    return engineAskingWebGpu
  })
  return {
    ...(await importOriginal<typeof import('@/engine/loadEngine')>()),
    loadEngine: mocks.loadEngine,
  }
})
vi.mock('@/model/compiledModel', async importOriginal => {
  const original = await importOriginal<typeof import('@/model/compiledModel')>()
  return {
    ...original,
    placedModel: (...args: Parameters<typeof original.placedModel>) =>
      mocks.placed ?? original.placedModel(...args),
  }
})
vi.mock('@/runtime/assetRead', async importOriginal => ({
  ...(await importOriginal<typeof import('@/runtime/assetRead')>()),
  fetchBytes: mocks.fetchBytes,
}))

const SOURCE = 'Models/Robot.glb'
const TARGET = 'Models/Robot'
const MANIFEST = 'native/full/manifest.json'

/** Project B: its own model of the same name, compiled, with its settings. */
const projectB = () =>
  memoryFileSystem({
    [SOURCE]: 'b source',
    [`${TARGET}/${MANIFEST}`]: '{"b":true}',
    [`${TARGET}/native/full/page-0.bin`]: 'b page',
    [`${TARGET}/.compile.json`]: '{ "options": {} }',
  })

/** Every file of `fs`, with what it holds. */
async function contents(fs: FileSystem): Promise<Record<string, string>> {
  const files = await walkFiles(fs, '')
  const read = await Promise.all(
    files.map(async file => [file.path, decoder.decode(await fs.read(file.path))]),
  )
  return Object.fromEntries(read)
}

const finished = async (id: string) => {
  await vi.waitFor(() => {
    const job = jobById(id)
    expect(job && isFinal(job)).toBe(true)
  })
  return jobById(id)
}

beforeEach(() => {
  mocks.compileInPage.mockReset()
  mocks.listInPage.mockReset()
  mocks.fetchBytes.mockReset()
  mocks.link.send.mockReset()
  // Cleared, not reset: its answer is the module mock's own.
  mocks.loadEngine.mockClear()
  mocks.bridge.on = false
  mocks.engine.loads = true
  mocks.page = null
  mocks.duringStart = () => undefined
  mocks.placed = null
  useCompileStore.setState({ jobs: [] })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('', { status: 200 })),
  )
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: webGpu() })
})

afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'gpu')
})

describe('a compile that ends after another project opened', () => {
  it('writes nothing in the page into the project now open, nor removes anything there', async () => {
    const a = memoryFileSystem({ [SOURCE]: 'a source' })
    const b = projectB()
    openInStore(a, 'a')
    let end: () => void = () => undefined
    mocks.compileInPage.mockImplementation(
      () =>
        new Promise<BrowserCompilation>(resolve => {
          // `as`: the job reads the pointer, the files, the metrics and the triangles alone.
          end = () =>
            resolve({
              pointer: `/cache/${MANIFEST}`,
              files: new Map([[MANIFEST, new TextEncoder().encode('{"a":true}')]]),
              metrics: null,
              selectedTriangles: 1,
            } as unknown as BrowserCompilation)
        }),
    )
    const before = await contents(b)

    const job = await startCompile({ source: SOURCE, target: TARGET })
    await vi.waitFor(() => expect(mocks.compileInPage).toHaveBeenCalled())
    openInStore(b, 'b')
    end()

    const ended = await finished(job.id)
    expect(ended).toMatchObject({ state: 'failed', error: i18n.t('compile.projectChanged') })
    // An agent reads why in English, beside the person's words.
    expect(ended && jobSummary(ended)).toMatchObject({
      error: i18n.t('compile.projectChanged'),
      cause: 'the project was closed or changed during the compile: nothing more was written',
    })
    expect(await contents(b)).toEqual(before)
    // Nor into the project it was asked in: closed or left, it is no longer the person's to write.
    expect(await a.stat(TARGET)).toBeNull()
  })

  it('downloads nothing from the bridge into the project now open', async () => {
    const a = memoryFileSystem({ [SOURCE]: 'a source' })
    const b = projectB()
    openInStore(a, 'a')
    mocks.bridge.on = true
    const before = await contents(b)

    const job = await startCompile({ source: SOURCE, target: TARGET, runner: 'bridge' })
    await vi.waitFor(() => expect(mocks.link.send).toHaveBeenCalled())
    openInStore(b, 'b')
    mocks.bridge.told({
      type: 'compileDone',
      jobId: job.id,
      files: [{ path: MANIFEST, size: 10 }],
      manifest: MANIFEST,
      triangles: 1,
      ms: 1,
    })

    expect(await finished(job.id)).toMatchObject({
      state: 'failed',
      error: i18n.t('compile.projectChanged'),
    })
    expect(mocks.fetchBytes).not.toHaveBeenCalled()
    expect(await contents(b)).toEqual(before)
  })

  it('still writes its model when its project stays open', async () => {
    const a = memoryFileSystem({ [SOURCE]: 'a source' })
    openInStore(a, 'a')
    mocks.bridge.on = true
    mocks.fetchBytes.mockResolvedValue(new TextEncoder().encode('{"a":true}'))

    const job = await startCompile({ source: SOURCE, target: TARGET, runner: 'bridge' })
    await vi.waitFor(() => expect(mocks.link.send).toHaveBeenCalled())
    mocks.bridge.told({
      type: 'compileDone',
      jobId: job.id,
      files: [{ path: MANIFEST, size: 10 }],
      manifest: MANIFEST,
      triangles: 1,
      ms: 1,
    })

    expect(await finished(job.id)).toMatchObject({ state: 'done' })
    expect(await contents(a)).toMatchObject({ [`${TARGET}/${MANIFEST}`]: '{"a":true}' })
  })
  it('stops a bridge compile when another project opens, and tells the bridge', async () => {
    openInStore(memoryFileSystem({ [SOURCE]: 'a source' }), 'a')
    mocks.bridge.on = true

    const job = await startCompile({ source: SOURCE, target: TARGET, runner: 'bridge' })
    await vi.waitFor(() => expect(mocks.link.send).toHaveBeenCalled())
    openInStore(projectB(), 'b')

    // At once: the compile is not left to run minutes for a project gone.
    expect(jobById(job.id)).toMatchObject({
      state: 'failed',
      error: i18n.t('compile.projectChanged'),
    })
    expect(mocks.link.send).toHaveBeenLastCalledWith({ type: 'compileCancel', jobId: job.id })
  })

  it('sends nothing to the bridge for a page compile out of memory once its project closed', async () => {
    openInStore(memoryFileSystem({ [SOURCE]: 'a source' }), 'a')
    mocks.bridge.on = true
    let fail: () => void = () => undefined
    mocks.compileInPage.mockImplementation(
      () => new Promise((_, reject) => (fail = () => reject(new Error('out of memory')))),
    )

    const job = await startCompile({ source: SOURCE, target: TARGET })
    await vi.waitFor(() => expect(mocks.compileInPage).toHaveBeenCalled())
    openInStore(null)
    fail()

    expect(await finished(job.id)).toMatchObject({
      state: 'failed',
      error: i18n.t('compile.projectChanged'),
    })
    // No file of the closed project went up.
    expect(fetch).not.toHaveBeenCalled()
  })

  it('refuses to start once its project closes during its reads, writing nowhere', async () => {
    const a = memoryFileSystem({ [SOURCE]: 'a source' })
    const b = projectB()
    openInStore(a, 'a')
    const before = await contents(b)
    mocks.duringStart = () => openInStore(b, 'b')

    await expect(startCompile({ source: SOURCE, target: TARGET })).rejects.toThrow(
      i18n.t('compile.projectChanged'),
    )
    expect(useCompileStore.getState().jobs).toEqual([])
    expect(await contents(b)).toEqual(before)
    expect(await contents(a)).toEqual({ [SOURCE]: 'a source' })
  })

  it('keeps running through the same project opened again, and writes its model there', async () => {
    const a = memoryFileSystem({ [SOURCE]: 'a source' })
    openInStore(a, 'a')
    mocks.bridge.on = true
    mocks.fetchBytes.mockResolvedValue(new TextEncoder().encode('{"a":true}'))

    const job = await startCompile({ source: SOURCE, target: TARGET, runner: 'bridge' })
    await vi.waitFor(() => expect(mocks.link.send).toHaveBeenCalled())
    // Open Recent on the project already open: a new files object over the same files.
    openInStore({ ...a }, 'a')
    expect(jobById(job.id)?.state).not.toBe('failed')
    mocks.bridge.told({
      type: 'compileDone',
      jobId: job.id,
      files: [{ path: MANIFEST, size: 10 }],
      manifest: MANIFEST,
      triangles: 1,
      ms: 1,
    })

    expect(await finished(job.id)).toMatchObject({ state: 'done' })
    expect(await contents(a)).toMatchObject({ [`${TARGET}/${MANIFEST}`]: '{"a":true}' })
    expect(mocks.link.send).not.toHaveBeenCalledWith({ type: 'compileCancel', jobId: job.id })
  })
})

describe('a compile placed when it is done', () => {
  const FILM = 'Sequences/Film.seq.json'

  afterEach(() => {
    sequenceDocuments.forget(FILM)
    useFrontDocument.setState({ id: null })
    holdLevelCommands(() => null)
    closeLevelDocuments()
  })

  /**
   * A model compiled to be placed in the level edited, a Level Sequence's stage come in front
   * meanwhile, which holds the level's commands (as at start-up): the job, done.
   */
  async function compiledBehindStage() {
    holdLevelCommands(stageRefusal)
    mocks.bridge.on = true
    mocks.fetchBytes.mockResolvedValue(new TextEncoder().encode('{"a":true}'))
    const job = await startCompile({
      source: SOURCE,
      target: TARGET,
      runner: 'bridge',
      place: true,
    })
    sequenceDocuments.hold(FILM, emptySequence('custom', null))
    useFrontDocument.setState({ id: documentId('levelSequence', FILM) })
    await vi.waitFor(() => expect(mocks.link.send).toHaveBeenCalled())
    mocks.bridge.told({
      type: 'compileDone',
      jobId: job.id,
      files: [{ path: MANIFEST, size: 10 }],
      manifest: MANIFEST,
      triangles: 1,
      ms: 1,
    })
    expect(await finished(job.id)).toMatchObject({ state: 'done' })
    return job
  }

  // Asked for the scene: the stage does not turn it away, and it is selected there as
  // `level.addActor` selects what it adds.
  it('lands in the scene it was asked for behind a Level Sequence’s stage in front', async () => {
    openInStore(memoryFileSystem({ [SOURCE]: 'a source' }), 'a')
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))

    await compiledBehindStage()

    await vi.waitFor(() =>
      expect(levelDocumentState(SCENE_DOCUMENT)?.level?.actors).toContainEqual(
        expect.objectContaining({ kind: 'model', source: `${TARGET}/${MANIFEST}` }),
      ),
    )
    const placed = levelDocumentState(SCENE_DOCUMENT)?.level?.actors.at(-1)
    expect(useLevelStore.getState().selection).toEqual([placed?.id])
  })

  // It threw past the job, which said nothing: the level's own action warns in its log.
  it('warns in its log of a model it cannot make behind the stage', async () => {
    openInStore(memoryFileSystem({ [SOURCE]: 'a source' }), 'a')
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    mocks.placed = { kind: 'model', name: 'Robot', patch: { source: 42 } }

    const job = await compiledBehindStage()

    await vi.waitFor(() =>
      expect(jobById(job.id)?.log).toContainEqual(
        expect.objectContaining({ level: 'warning', text: expect.stringContaining('source') }),
      ),
    )
    expect(levelDocumentState(SCENE_DOCUMENT)?.level?.actors).toEqual([])
  })
})

describe('a job of another project than the open one', () => {
  it('is neither listed, retried, placed nor cleared until its project is open again', async () => {
    const a = memoryFileSystem({ [SOURCE]: 'a source' })
    openInStore(a, 'a')
    mocks.bridge.on = true
    mocks.fetchBytes.mockResolvedValue(new TextEncoder().encode('{"a":true}'))
    const job = await startCompile({ source: SOURCE, target: TARGET, runner: 'bridge' })
    await vi.waitFor(() => expect(mocks.link.send).toHaveBeenCalled())
    mocks.bridge.told({
      type: 'compileDone',
      jobId: job.id,
      files: [{ path: MANIFEST, size: 10 }],
      manifest: MANIFEST,
      triangles: 1,
      ms: 1,
    })
    expect(await finished(job.id)).toMatchObject({ state: 'done' })
    const listed = () => openProjectJobs(useCompileStore.getState().jobs).map(one => one.id)

    openInStore(projectB(), 'b')
    const done = jobById(job.id)
    expect(listed()).toEqual([])
    // Its manifest is A's: B's level is not offered it.
    expect(done && jobSummary(done)).not.toHaveProperty('use')
    // Its options are A's defaults and model settings, which would override B's.
    expect(() => retryCompile(job.id)).toThrow('another project')
    clearFinishedJobs()
    expect(useCompileStore.getState().jobs.map(one => one.id)).toEqual([job.id])

    openInStore({ ...a }, 'a')
    expect(listed()).toEqual([job.id])
    // The call an agent follows names the actor after its model's folder, as the window's button.
    expect(done && jobSummary(done).use).toBe(
      `level.addActor {"kind":"model","name":"Robot","patch":{"source":"${TARGET}/${MANIFEST}"}}`,
    )
  })
})

describe('a bridge compile writing its files when the bridge goes', () => {
  // The bridge leaves a writing job be (`onBridgeLink`): its download alone can tell.
  it('ends failed once its download breaks, as no fault of its model', async () => {
    const a = memoryFileSystem({ [SOURCE]: 'a source' })
    openInStore(a, 'a')
    mocks.bridge.on = true
    mocks.fetchBytes.mockImplementation(async () => {
      mocks.bridge.on = false
      throw new TypeError('Failed to fetch')
    })

    const job = await startCompile({ source: SOURCE, target: TARGET, runner: 'bridge' })
    await vi.waitFor(() => expect(mocks.link.send).toHaveBeenCalled())
    mocks.bridge.told({
      type: 'compileDone',
      jobId: job.id,
      files: [{ path: MANIFEST, size: 10 }],
      manifest: MANIFEST,
      triangles: 1,
      ms: 1,
    })

    expect(await finished(job.id)).toMatchObject({ state: 'failed', interrupted: true })
  })
})

describe('waiting on a job', () => {
  // As last seen, it would read as still running: compile.wait says it is gone instead.
  it('is refused, saying so, for a job that leaves the list unfinished', async () => {
    useCompileStore.setState({ jobs: [compileJob('crate', 'compiling')] })
    const waiting = waitForJob('crate')

    useCompileStore.setState({ jobs: [] })

    await expect(waiting).rejects.toThrow(/left the list before it finished/)
  })
})

describe('the page queue', () => {
  /** Each page compile asked, held until let go: what it compiles (`main`), then its end. */
  const held: { main: string; end: () => void }[] = []
  const compiled = {
    pointer: `/cache/${MANIFEST}`,
    files: new Map([[MANIFEST, new TextEncoder().encode('{}')]]),
    metrics: null,
    selectedTriangles: 1,
  }
  const mains = () => held.map(one => one.main)
  const sceneBuild = () =>
    startWorldCompile({
      scene: 'Scenes/Main.scene.json',
      world: worldFileOf([]),
      settings: '{}',
      extras: { files: new Map(), project: [] },
      target: 'Scenes/Main_HLOD',
      options: {},
    })

  beforeEach(() => {
    held.length = 0
    openInStore(memoryFileSystem({ [SOURCE]: 'a source' }), 'a')
    mocks.compileInPage.mockImplementation(
      (run: { main: string }) =>
        new Promise<BrowserCompilation>(resolve =>
          // `as`: the job reads the pointer, the files, the metrics and the triangles alone.
          held.push({
            main: run.main,
            end: () => resolve(compiled as unknown as BrowserCompilation),
          }),
        ),
    )
  })

  it('cancels the build of a scene that is moved, so it never writes the old folder', async () => {
    const fs = memoryFileSystem({ 'Scenes/Main.scene.json': '{}', [SOURCE]: 'a source' })
    openInStore(fs, 'a')
    // A compile that stops when its signal says so, as the engine's does: the queue then goes on.
    mocks.compileInPage.mockImplementationOnce(
      (run: { signal: AbortSignal }) =>
        new Promise<BrowserCompilation>((_, reject) =>
          run.signal.addEventListener('abort', () => reject(run.signal.reason)),
        ),
    )
    const building = await sceneBuild()
    await vi.waitFor(() => expect(mocks.compileInPage).toHaveBeenCalledTimes(1))

    await moveFiles(fs, [{ from: 'Scenes/Main.scene.json', to: 'Scenes/Town.scene.json' }])

    expect(await finished(building.id)).toMatchObject({ state: 'cancelled' })
    // It would write the old folder again: refused, the scene is built again.
    expect(() => retryCompile(building.id)).toThrow(/moved or trashed/)
  })

  // Each takes every core and up to 3.5 GB: two at once could end the tab.
  it('runs one compile at a time: a model waits for a scene’s build under way', async () => {
    const building = await sceneBuild()
    await vi.waitFor(() => expect(mains()).toEqual(['scene.t3dworld']))

    const model = await startCompile({ source: SOURCE, target: TARGET })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(mains()).toEqual(['scene.t3dworld'])
    expect(jobById(model.id)?.state).toBe('queued')
    held[0]?.end()

    expect(await finished(building.id)).toMatchObject({ state: 'done' })
    await vi.waitFor(() => expect(mains()).toEqual(['scene.t3dworld', 'Robot.glb']))
    held[1]?.end()
    expect(await finished(model.id)).toMatchObject({ state: 'done' })
  })

  // Its files, then its manifest, then the old ones removed: a game packed meanwhile would take
  // half of it — a scene's build or a model, one no scene names too.
  for (const [what, start] of [
    ['a scene’s build', sceneBuild],
    ['a model', () => startCompile({ source: SOURCE, target: TARGET })],
  ] satisfies [string, () => Promise<CompileJob>][])
    it(`writes nothing of ${what} while an export packs the game, parked meanwhile`, async () => {
      const release = holdPacking()
      const job = await start()
      await vi.waitFor(() => expect(mains()).toHaveLength(1))
      held[0]?.end()

      await vi.waitFor(() => expect(jobById(job.id)?.waitingToWrite).toBe(true))
      await new Promise(resolve => setTimeout(resolve, 10))
      expect(jobById(job.id)?.state).toBe('compiling')
      release()

      expect(await finished(job.id)).toMatchObject({ state: 'done', waitingToWrite: false })
    })

  // The hold taken in the very turn its compile ends: it writes after the game is packed.
  it('writes no scene’s build that ends its compile as an export takes the hold', async () => {
    const building = await sceneBuild()
    await vi.waitFor(() => expect(mains()).toEqual(['scene.t3dworld']))

    held[0]?.end()
    const release = holdPacking()

    await new Promise(resolve => setTimeout(resolve, 10))
    expect(jobById(building.id)).toMatchObject({ state: 'compiling', waitingToWrite: true })
    release()
    expect(await finished(building.id)).toMatchObject({ state: 'done' })
  })

  // A turn that fails is over, and the next one runs.
  it('goes on past a listing that fails', async () => {
    mocks.listInPage.mockRejectedValueOnce(new Error('no listing'))
    await expect(listSourceNodes(aimAtProject(), SOURCE, {})).rejects.toThrow('no listing')

    const model = await startCompile({ source: SOURCE, target: TARGET })
    await vi.waitFor(() => expect(mains()).toEqual(['Robot.glb']))
    held[0]?.end()
    expect(await finished(model.id)).toMatchObject({ state: 'done' })
  })

  it('starts a scene’s build once no model compile is queued or running', async () => {
    const first = await startCompile({ source: SOURCE, target: TARGET })
    await vi.waitFor(() => expect(mains()).toEqual(['Robot.glb']))
    const building = await sceneBuild()
    const second = await startCompile({ source: SOURCE, target: `${TARGET}2` })

    held[0]?.end()
    await finished(first.id)
    // The model asked after the build goes first.
    await vi.waitFor(() => expect(mains()).toEqual(['Robot.glb', 'Robot.glb']))
    expect(jobById(building.id)?.state).toBe('queued')
    held[1]?.end()
    await finished(second.id)

    await vi.waitFor(() => expect(mains()).toEqual(['Robot.glb', 'Robot.glb', 'scene.t3dworld']))
    held[2]?.end()
    expect(await finished(building.id)).toMatchObject({ state: 'done' })
  })
})

describe('a listing of a source', () => {
  it('runs no compiler once its project was left while it waited its turn', async () => {
    openInStore(memoryFileSystem({ [SOURCE]: 'a source' }), 'a')
    let fail: () => void = () => undefined
    mocks.compileInPage.mockImplementation(
      () => new Promise((_, reject) => (fail = () => reject(new Error('stopped')))),
    )
    // A page compile ahead of it holds the turn.
    const job = await startCompile({ source: SOURCE, target: TARGET })
    await vi.waitFor(() => expect(mocks.compileInPage).toHaveBeenCalled())
    const listed = listSourceNodes(aimAtProject(), SOURCE, {})

    openInStore(projectB(), 'b')
    fail()

    await expect(listed).rejects.toBeInstanceOf(ProjectChanged)
    // A listing writes nothing: its refusal says nothing was read.
    await expect(listed).rejects.toThrow(i18n.t('compile.listingProjectChanged'))
    expect(mocks.listInPage).not.toHaveBeenCalled()
    await finished(job.id)
  })
})

describe('a compile that bakes HLODs in a browser whose WebGPU the engine cannot draw with', () => {
  // WebGPU offered and an adapter granted, but a shader language the engine's programs need more
  // of: the page was said to have a GPU, and the bake was routed to it.
  it('is told the page has no GPU', async () => {
    vi.resetModules()
    Object.defineProperty(navigator, 'gpu', { configurable: true, value: webGpuLackingWgsl() })
    // Asked afresh: the answer is kept once per page.
    const { startCompile: start } = await import('./jobs')
    const { openInStore: open } = await import('@/testing/project-fixtures')
    open(memoryFileSystem({ [SOURCE]: 'a source' }), 'a')

    await expect(
      start({ source: SOURCE, target: TARGET, options: { hlod: { levels: 2 } } }),
    ).rejects.toThrow(PAGE_BLOCKS.noGpu)
  })
})

describe('a compile that bakes HLODs while the page’s engine does not load', () => {
  // The bridge's route never reads the page's GPU: the engine is not asked, nor its load said.
  const toBridge: [string, Runner | undefined, PageBlock | null][] = [
    ['asked of it', 'bridge', null],
    ['left to the editor, the page unable to compile', undefined, 'notIsolated'],
  ]
  it.each(toBridge)('goes to the bridge %s, the engine never asked', async (_, runner, page) => {
    mocks.engine.loads = false
    mocks.bridge.on = true
    mocks.page = page
    openInStore(memoryFileSystem({ [SOURCE]: 'a source' }), 'a')

    const job = await startCompile({
      source: SOURCE,
      target: TARGET,
      runner,
      options: { hlod: { levels: 2 } },
    })

    expect(job.runner).toBe('bridge')
    expect(mocks.loadEngine).not.toHaveBeenCalled()
    const said = useLogStore.getState().entries.filter(entry => entry.text.includes('HTTP 404'))
    expect(said).toEqual([])
  })

  // The page's GPU is read: a load that fails is that failure, not a browser without WebGPU.
  const cases: [string, Runner | undefined, boolean][] = [
    ['asked of the page', 'page', false],
    ['left to the editor, the bridge ready', undefined, true],
  ]
  it.each(cases)('%s, rejects with the load’s own error', async (_, runner, bridge) => {
    // No fresh modules: `webGpuRefusal` loads before it reads any answer it keeps.
    mocks.engine.loads = false
    mocks.bridge.on = bridge
    openInStore(memoryFileSystem({ [SOURCE]: 'a source' }), 'a')

    const started = startCompile({
      source: SOURCE,
      target: TARGET,
      runner,
      options: { hlod: { levels: 2 } },
    })

    await expect(started).rejects.toThrow('engine/engine.js: HTTP 404')
    await expect(started).rejects.not.toThrow(/WebGPU/)
  })
})
