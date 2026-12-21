import type { WorldLoading, WorldOptions } from 'trillion3d'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EDITOR_WORLD, editorWorldOptions } from '@/engine/engineSettings'
import type { SceneViewport } from '@/engine/viewport'
import { setOwnedView, type ViewportStatus } from '@/engine/viewportRegistry'
import type { Level } from '@/model/level'
import type { Project } from '@/model/project'
import { emptyLevel } from '@/model/factory'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { useLogStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { useFrontDocument } from './documents'
import {
  editorStarting,
  followEditorStart,
  PREPARATION_READ_MS,
  prepareEngineAtStart,
  showEditorNow,
  useEditorStart,
  WAY_OUT_AFTER_MS,
  WAY_OUT_UNKNOWN_AFTER_MS,
} from './editorStart'
import { editorHeld } from './editorHeld'

const open = vi.hoisted(() => ({ ids: [] as string[] }))
vi.mock('./documents', async importOriginal => ({
  ...(await importOriginal<typeof import('./documents')>()),
  openDocumentIds: () => open.ids,
}))

// Only the name is read here: the question is whether a project is open, not what it holds.
const PROJECT = { name: 'Test' } as Project
const SCENE = 'Scenes/Main.scene.json'

const OPENING: WorldLoading = {
  step: 'device',
  words: 'Asking for the graphics device',
  completed: null,
  total: null,
  waiting: true,
  opening: true,
  progress: 0,
  fault: null,
}

/** A scene's view as the start reads it: its world's loading, told as it changes, and its models'
 *  landing, settled by `land`. */
function sceneView(loading: Partial<WorldLoading> = {}) {
  let state: WorldLoading = { ...OPENING, ...loading }
  const hooks = new Set<(next: WorldLoading) => void>()
  // Every model asked so far landed, or not: an idle asked meanwhile settles as they land.
  let landed = false
  const pending: (() => void)[] = []
  const view = {
    world: {
      get loading() {
        return state
      },
      onLoading(hook: (next: WorldLoading) => void) {
        hooks.add(hook)
        return () => hooks.delete(hook)
      },
    },
    idle: () => (landed ? Promise.resolve() : new Promise<void>(done => pending.push(done))),
  }
  return {
    // What the start reads of a view, and nothing more: its world's loading and its models.
    viewport: view as unknown as SceneViewport,
    tell(next: Partial<WorldLoading>) {
      state = { ...state, ...next }
      for (const hook of hooks) hook(state)
    },
    land: async () => {
      landed = true
      for (const done of pending.splice(0)) done()
      await flush()
    },
    /** A model asked for after those landed: what the next idle waits for. */
    queue: () => {
      landed = false
    },
    heard: () => hooks.size,
  }
}

/** Every promise settled that can be now. */
const flush = () => new Promise<void>(done => setTimeout(done, 0))

const settle = (project: Project | null = null) =>
  useProjectStore.setState({ project, known: true, opening: false })
const prepared = () => useEditorStart.setState({ engine: 'prepared' })
const started = () => useEditorStart.getState().waiting === null
const lastLog = () => useLogStore.getState().entries[0]?.text ?? ''

/** A project reopened on its scene, its tab open in front. */
function sceneInFront(): void {
  useLevelStore.setState({ path: SCENE })
  open.ids = ['level']
  useFrontDocument.setState({ id: 'level' })
  settle(PROJECT)
}

let stop = () => {}

beforeEach(() => {
  useEditorStart.setState({
    engine: 'preparing',
    engineStep: { step: null, completed: null, total: null },
    waiting: { on: 'engine', step: null, completed: null, total: null },
    shownEarly: false,
  })
  stop = followEditorStart()
})

afterEach(() => {
  stop()
  open.ids = []
  setOwnedView('level', 'closed')
  useFrontDocument.setState({ id: null })
  useProjectStore.setState({ project: null, known: false, opening: false })
  useLevelStore.setState({ path: null, level: null })
  useLogStore.setState({ entries: [], unread: [], failures: 0 })
})

describe('the editor’s start', () => {
  it('with no project, waits for the engine once the project has settled, then leaves', () => {
    expect(editorStarting()?.on).toBe('project')
    settle()
    // The editor shows on an engine ready to draw, a project or none.
    expect(editorStarting()?.on).toBe('engine')
    prepared()
    expect(started()).toBe(true)
  })

  it('with no project, leaves once the engine could not be prepared', () => {
    settle()
    expect(started()).toBe(false)
    useEditorStart.setState({ engine: 'failed' })
    expect(started()).toBe(true)
  })

  it('with a scene, waits for the engine while it is prepared', () => {
    sceneInFront()
    expect(editorStarting()?.on).toBe('engine')
    prepared()
    expect(editorStarting()?.on).toBe('scene')
  })

  it('waits for the project while it reopens, the engine prepared', () => {
    prepared()
    expect(editorStarting()?.on).toBe('project')
    useProjectStore.setState({ known: true, opening: true })
    expect(started()).toBe(false)
    settle()
    expect(started()).toBe(true)
  })

  it('ends with no project once the engine is prepared and the project settled', () => {
    prepared()
    settle()
    expect(started()).toBe(true)
  })

  it('ends with a project that reopens on no scene', () => {
    prepared()
    settle(PROJECT)
    expect(started()).toBe(true)
  })

  it('waits for the scene until its world shows its first image, all its models in', async () => {
    prepared()
    // The project's opening reads its scene before it settles.
    useLevelStore.setState({ path: SCENE })
    settle(PROJECT)
    // Its tab not open yet: the scene is on its way.
    expect(editorStarting()?.on).toBe('scene')
    open.ids = ['level']
    useFrontDocument.setState({ id: 'level' })
    setOwnedView('level', 'starting')
    expect(editorStarting()).toEqual({
      on: 'scene',
      step: null,
      completed: null,
      total: null,
      wayOut: false,
    })

    const scene = sceneView({ step: 'fields', completed: 3, total: 12 })
    setOwnedView('level', 'ready', scene.viewport)
    expect(editorStarting()).toEqual({
      on: 'scene',
      step: 'fields',
      completed: 3,
      total: 12,
      wayOut: false,
    })

    scene.tell({ step: 'image', completed: null, total: null, opening: false, waiting: false })
    // The first image is shown, the models its level asked for not all in.
    expect(started()).toBe(false)
    await scene.land()
    expect(started()).toBe(true)
    expect(scene.heard()).toBe(0)
  })

  it('waits for a load the view still waits on after its first image', async () => {
    prepared()
    sceneInFront()
    const scene = sceneView({
      opening: false,
      waiting: true,
      step: 'models',
      completed: 1,
      total: 2,
    })
    setOwnedView('level', 'ready', scene.viewport)
    await scene.land()
    expect(editorStarting()).toEqual({
      on: 'scene',
      step: 'models',
      completed: 1,
      total: 2,
      wayOut: false,
    })
    scene.tell({ waiting: false, step: null })
    // The models asked again before it leaves, all in already.
    await flush()
    expect(started()).toBe(true)
  })

  it('says the step the engine’s loading is at, as it moves', () => {
    prepared()
    sceneInFront()
    const scene = sceneView()
    setOwnedView('level', 'ready', scene.viewport)
    expect(editorStarting()?.step).toBe('device')
    scene.tell({ step: 'lightingPrograms', completed: 2, total: 9 })
    expect(editorStarting()).toEqual({
      on: 'scene',
      step: 'lightingPrograms',
      completed: 2,
      total: 9,
      wayOut: false,
    })
  })

  it('does not wait for a scene whose tab stands behind another', () => {
    prepared()
    sceneInFront()
    expect(started()).toBe(false)
    useFrontDocument.setState({ id: 'code:Scripts/main.ts' })
    expect(started()).toBe(true)
  })

  it('does not wait for a scene whose tab stands behind a model’s, a world of its own', () => {
    prepared()
    sceneInFront()
    useFrontDocument.setState({ id: 'model:Models/Robot.glb' })
    expect(started()).toBe(true)
  })

  it('never comes back for a scene opened later', () => {
    prepared()
    settle(PROJECT)
    expect(started()).toBe(true)
    useProjectStore.setState({ opening: true })
    sceneInFront()
    setOwnedView('level', 'ready', sceneView().viewport)
    expect(started()).toBe(true)
    expect(editorStarting()).toBeNull()
  })
  it('asks for the models again before it leaves: a load queued since waits too', async () => {
    prepared()
    sceneInFront()
    const scene = sceneView()
    setOwnedView('level', 'ready', scene.viewport)
    await scene.land()
    // A model asked for after those landed, which the loading does not say it waits for.
    scene.queue()
    scene.tell({ step: null, completed: null, total: null, opening: false, waiting: false })
    await flush()
    expect(started()).toBe(false)
    await scene.land()
    expect(started()).toBe(true)
  })

  it('says it waits for the models once the first image is shown, not the last step', async () => {
    prepared()
    sceneInFront()
    const scene = sceneView({ step: 'lightingPrograms', completed: 9, total: 9 })
    setOwnedView('level', 'ready', scene.viewport)
    scene.tell({ step: null, completed: null, total: null, opening: false, waiting: false })
    expect(editorStarting()).toEqual({
      on: 'scene',
      step: 'models',
      completed: null,
      total: null,
      wayOut: false,
    })
    await scene.land()
    expect(started()).toBe(true)
  })

  it('asks for the models again once its world comes back from a step', async () => {
    prepared()
    sceneInFront()
    const scene = sceneView()
    setOwnedView('level', 'ready', scene.viewport)
    await scene.land()
    // The first image, its models asked again — then a step again before the answer is heard.
    scene.tell({ step: null, completed: null, total: null, opening: false, waiting: false })
    scene.tell({ step: 'textures', waiting: true })
    await flush()
    expect(started()).toBe(false)
    // A model asked for meanwhile: its world back to its image, the start waits for it still.
    scene.queue()
    scene.tell({ step: null, waiting: false })
    await flush()
    expect(started()).toBe(false)
    await scene.land()
    expect(started()).toBe(true)
  })

  it('leaves once its first image is shown when the engine waits on the network', () => {
    prepared()
    sceneInFront()
    const scene = sceneView()
    setOwnedView('level', 'ready', scene.viewport)
    // Before the first image, a read held by the network is still the scene opening.
    scene.tell({ step: 'network' })
    expect(editorStarting()?.step).toBe('network')
    // Its models never land: the host they are read from does not answer.
    scene.tell({ step: 'network', opening: false, waiting: true })
    expect(started()).toBe(true)
    expect(scene.heard()).toBe(0)
  })

  it('stays ended when a change is told while it reads one', () => {
    prepared()
    sceneInFront()
    const scene = sceneView({ fault: { code: 'SCENE_UNREADABLE', message: 'Not valid' } })
    // A world that tells its loading as it is heard: the start ends inside its own reading.
    const heard = scene.viewport.world.onLoading.bind(scene.viewport.world)
    Object.assign(scene.viewport.world, {
      onLoading(hook: (next: WorldLoading) => void) {
        const stop = heard(hook)
        hook(scene.viewport.world.loading)
        return stop
      },
    })
    setOwnedView('level', 'ready', scene.viewport)
    expect(started()).toBe(true)
    // Its fault is its view's to say (`sayWorldFaults`), never the start's as well.
    expect(useLogStore.getState().entries).toHaveLength(0)
    expect(scene.heard()).toBe(0)
  })
})

describe('a Level Sequence’s tab in front of the scene', () => {
  const INTRO = 'Sequences/Intro.seq.json'
  const TAB = `levelSequence:${INTRO}`

  /** The sequence read, working with the scene `levelId`, or none: its tab then shows a stage. */
  const read = (levelId: string | null) =>
    sequenceDocuments.useEntries.setState({
      // `as`: what the start reads of a held sequence, its working scene alone.
      entries: { [INTRO]: { value: { levelId } } as never },
    })

  /** The project reopened on its scene, the sequence's tab brought back in front. */
  function sequenceInFront(): Level {
    const level = emptyLevel('Main')
    useLevelStore.setState({ path: SCENE, level })
    open.ids = ['level', TAB]
    useFrontDocument.setState({ id: TAB })
    return level
  }

  afterEach(() => sequenceDocuments.useEntries.setState({ entries: {}, unreadable: {} }))

  it('working with the scene, waits for the scene’s world its view draws', async () => {
    prepared()
    read(sequenceInFront().id)
    settle(PROJECT)
    expect(editorStarting()?.on).toBe('scene')
    const scene = sceneView()
    setOwnedView('level', 'ready', scene.viewport)
    scene.tell({ step: 'fields', completed: 1, total: 4 })
    expect(editorStarting()).toMatchObject({ on: 'scene', step: 'fields' })
    scene.tell({ step: null, completed: null, total: null, opening: false, waiting: false })
    await scene.land()
    expect(started()).toBe(true)
  })

  it('on a stage of its own, draws nothing of the scene: the start does not wait for it', () => {
    prepared()
    sequenceInFront()
    read(null)
    settle(PROJECT)
    expect(started()).toBe(true)
  })

  it('not read yet, waits — then leaves once it is read on a stage of its own', () => {
    prepared()
    sequenceInFront()
    settle(PROJECT)
    expect(started()).toBe(false)
    read(null)
    expect(started()).toBe(true)
  })
})

describe('the way out of the start screen', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('is offered once the screen has stood a while, and nothing ends the wait by itself', () => {
    // Followed again under the fake clock.
    stop()
    stop = followEditorStart()
    prepared()
    sceneInFront()
    const scene = sceneView({ step: 'models', completed: 1, total: 9 })
    setOwnedView('level', 'ready', scene.viewport)
    vi.advanceTimersByTime(WAY_OUT_AFTER_MS - 1)
    expect(editorStarting()?.wayOut).toBe(false)
    vi.advanceTimersByTime(1)
    expect(editorStarting()).toMatchObject({ on: 'scene', step: 'models', wayOut: true })
    vi.advanceTimersByTime(10 * 60_000)
    expect(started()).toBe(false)
  })

  // The reopening known, the editor shows the project or the start page at once.
  it('waits for the last project’s reopening to be known, while it is not stuck', () => {
    stop()
    stop = followEditorStart()
    vi.advanceTimersByTime(WAY_OUT_AFTER_MS * 2)
    expect(editorStarting()).toMatchObject({ on: 'project', wayOut: false })
    showEditorNow()
    expect(started()).toBe(false)
    useProjectStore.setState({ known: true, opening: true })
    expect(editorStarting()?.wayOut).toBe(true)
    showEditorNow()
    expect(started()).toBe(true)
  })

  // A read of the browser's storage that never answers: the person is never left without a way.
  it('offers the way out of a reopening stuck past its own wait, onto the start page', () => {
    stop()
    stop = followEditorStart()
    vi.advanceTimersByTime(WAY_OUT_UNKNOWN_AFTER_MS - 1)
    expect(editorStarting()).toMatchObject({ on: 'project', wayOut: false })
    vi.advanceTimersByTime(1)
    expect(editorStarting()).toMatchObject({ on: 'project', wayOut: true })
    showEditorNow()
    expect(started()).toBe(true)
    // The centre is the start page, its ways to a project, never an empty centre.
    expect(editorHeld()).toBe('noProject')
    // The reopening lands at last: its project shows.
    settle(PROJECT)
    expect(editorHeld()).toBeNull()
  })

  it('shows the editor at once, for good, what loads going on under the view', () => {
    prepared()
    sceneInFront()
    const scene = sceneView()
    setOwnedView('level', 'ready', scene.viewport)
    showEditorNow()
    expect(started()).toBe(true)
    expect(scene.heard()).toBe(0)
    scene.tell({ step: 'fields' })
    expect(started()).toBe(true)
  })
})

describe('a step that fails lets the editor show', () => {
  it('the engine not prepared, no scene to draw: said in the Output Log', async () => {
    settle()
    await prepareEngineAtStart(() => Promise.reject(new Error('no engine bundle')))
    expect(useEditorStart.getState().engine).toBe('failed')
    expect(started()).toBe(true)
    expect(lastLog()).toBe('The engine could not be prepared: no engine bundle')
  })

  it('the engine not prepared, a scene to draw: said once, by the scene’s view', async () => {
    sceneInFront()
    await prepareEngineAtStart(() => Promise.reject(new Error('no engine bundle')))
    expect(useEditorStart.getState().engine).toBe('failed')
    expect(useLogStore.getState().entries).toHaveLength(0)
  })
})

describe('the engine’s preparation', () => {
  const preparer = () => {
    let ready = () => {}
    const preparation = new Promise<void>(done => (ready = done))
    // The step the preparation is at, as its world's loading says it: read, never told.
    const state = { loading: null as WorldLoading | null }
    const prepare = vi.fn((_options?: WorldOptions) => ({
      ready: preparation,
      get loading() {
        return state.loading
      },
    }))
    const load = () => Promise.resolve({ prepareEngine: prepare })
    return { prepare, load, ready, state }
  }

  it('is asked once the reopened project is known, with what its world opens with', async () => {
    const { prepare, load } = preparer()
    const preparing = prepareEngineAtStart(load)
    await flush()
    // Asked before, it would compile programs the world will not draw with: it prepares once.
    expect(prepare).not.toHaveBeenCalled()
    const project = { name: 'Fine', engine: { quality: { preset: 'fine' } } } as Project
    useLevelStore.setState({ path: SCENE, level: emptyLevel('Main') })
    open.ids = ['level']
    useFrontDocument.setState({ id: 'level' })
    settle(project)
    await flush()
    expect(prepare).toHaveBeenCalledOnce()
    expect(prepare.mock.calls[0]?.[0]).toEqual({
      ...EDITOR_WORLD,
      quality: { preset: 'fine', groups: {} },
    })
    void preparing
  })

  it('with no project, is asked with what a new scene opens with', async () => {
    const { prepare, load } = preparer()
    void prepareEngineAtStart(load)
    settle()
    await flush()
    expect(prepare.mock.calls[0]?.[0]).toEqual(editorWorldOptions({ project: null, level: null }))
  })

  it('with a scene to draw, holds the start until it is done', async () => {
    const { prepare, load, ready } = preparer()
    const preparing = prepareEngineAtStart(load)
    sceneInFront()
    await flush()
    expect(prepare).toHaveBeenCalledOnce()
    expect(editorStarting()?.on).toBe('engine')
    ready()
    await preparing
    expect(editorStarting()?.on).toBe('scene')
  })

  it('with a project and no scene, holds the start until it is done', async () => {
    const { prepare, load, ready } = preparer()
    const preparing = prepareEngineAtStart(load)
    settle(PROJECT)
    await flush()
    expect(prepare).toHaveBeenCalledOnce()
    expect(editorStarting()?.on).toBe('engine')
    ready()
    await preparing
    expect(useEditorStart.getState().engine).toBe('prepared')
    expect(started()).toBe(true)
  })

  it('with no project, holds the start on the step it is at, as it moves', async () => {
    vi.useFakeTimers()
    try {
      const { load, ready, state } = preparer()
      const preparing = prepareEngineAtStart(load)
      settle()
      await vi.advanceTimersByTimeAsync(0)
      expect(editorStarting()).toMatchObject({ on: 'engine', step: null })
      state.loading = { ...OPENING, step: 'lightingPrograms', completed: 2, total: 9 }
      await vi.advanceTimersByTimeAsync(PREPARATION_READ_MS)
      expect(editorStarting()).toMatchObject({
        on: 'engine',
        step: 'lightingPrograms',
        completed: 2,
        total: 9,
      })
      ready()
      await preparing
      expect(started()).toBe(true)
      // Nothing more read once it is done.
      expect(useEditorStart.getState().engineStep.step).toBeNull()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('never done, lets the editor show at once, and is read no more from then', async () => {
    vi.useFakeTimers()
    try {
      const { load, state } = preparer()
      void prepareEngineAtStart(load)
      settle()
      await vi.advanceTimersByTimeAsync(PREPARATION_READ_MS)
      expect(editorStarting()?.on).toBe('engine')
      showEditorNow()
      expect(started()).toBe(true)
      state.loading = { ...OPENING, step: 'lightingPrograms', completed: 2, total: 9 }
      await vi.advanceTimersByTimeAsync(PREPARATION_READ_MS)
      // The start is over: no reading left running for a screen that is gone.
      expect(vi.getTimerCount()).toBe(0)
      expect(useEditorStart.getState().engineStep.step).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a step that fails lets the editor show, still', () => {
  it('the project not reopened: settled with none', () => {
    prepared()
    useProjectStore.setState({ known: true, opening: true })
    expect(started()).toBe(false)
    // `restoreLastProject` refused: `main.tsx` says why, and the project settles with none.
    useProjectStore.setState({ project: null, opening: false })
    expect(started()).toBe(true)
  })

  it.each<ViewportStatus>(['unsupported', 'failed'])(
    'the view %s: its own message says it',
    status => {
      prepared()
      sceneInFront()
      expect(started()).toBe(false)
      setOwnedView('level', status)
      expect(started()).toBe(true)
    },
  )

  it('the scene not read: ends at once, its fault said once, by its view', () => {
    prepared()
    sceneInFront()
    const scene = sceneView()
    setOwnedView('level', 'ready', scene.viewport)
    scene.tell({ fault: { code: 'SCENE_UNREADABLE', message: 'The scene file is not valid' } })
    expect(started()).toBe(true)
    // The view says it (`sayWorldFaults`): the start writes nothing of its own.
    expect(useLogStore.getState().entries).toHaveLength(0)
  })
})
