import type { WorldLoadingStep } from 'trillion3d'
import { create } from 'zustand'
import { editorWorldOptions } from '@/engine/engineSettings'
import { loadEngine, type Engine } from '@/engine/loadEngine'
import type { SceneViewport } from '@/engine/viewport'
import { levelViewUnavailable, ownedView, watchViewport } from '@/engine/viewportRegistry'
import { sameValues } from '@/helpers/objects'
import { writeLog } from '@/stores/editor'
import { levelDocumentState, SCENE_DOCUMENT, scenePathOf, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { messageOf } from '@shared/guards'
import { waitUntil } from '@shared/promises'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { stageInFront } from '@/features/sequenceEditor/workingScene'
import { frontKind, useFrontDocument } from './documents'
import { followSceneComing, sceneComing } from './sceneComing'

/**
 * What the editor's start waits for now, the first still pending in the order a person reads them:
 * the last project reopened, then — when it reopens on a scene — the engine prepared and that
 * scene drawn; for the scene, the step its world's loading is at and that step's count, as the
 * engine says them.
 */
export type StartWait = {
  on: 'engine' | 'project' | 'scene'
  step: WorldLoadingStep | null
  completed: number | null
  total: number | null
}

/** Every step the engine's loading names (`LOADING_WORDS`), held whole by its type. */
const STEPS: Record<WorldLoadingStep, true> = {
  device: true,
  models: true,
  meshes: true,
  opening: true,
  cache: true,
  scene: true,
  pages: true,
  fields: true,
  textures: true,
  blendResources: true,
  visibilityPrograms: true,
  transparentCompaction: true,
  lightingPrograms: true,
  directLights: true,
  shadowPipelines: true,
  globalPasses: true,
  gpuCut: true,
  coverageBootstrap: true,
  firstImagePrograms: true,
  image: true,
  network: true,
}

/**
 * The steps the start screen says in the editor's words (`editorStart.steps`): one an engine
 * newer than its types names is said as the scene's opening, without its step.
 */
export const START_STEPS: ReadonlySet<string> = new Set(Object.keys(STEPS))

/** Where the engine's preparation (`prepareEngine`) stands. */
type Preparation = 'preparing' | 'prepared' | 'failed'

/**
 * How long the start screen stands before it offers to show the editor at once: a load slow but
 * moving is never cut by a timer, the person or an agent decides (`showEditorNow`).
 */
export const WAY_OUT_AFTER_MS = 10_000

type EditorStart = {
  engine: Preparation
  /**
   * What the start waits for now; null once nothing is: the start screen has left, once and for
   * good, and a scene opened later loads in the editor. Null too before the start is followed
   * (`followEditorStart`, at the page's start, before its first frame): a page that follows none
   * — a test — has no start screen.
   */
  waiting: StartWait | null
  /** Whether the screen offers to show the editor at once: it has stood `WAY_OUT_AFTER_MS`. */
  wayOut: boolean
}

const waitOn = (on: StartWait['on']): StartWait => ({
  on,
  step: null,
  completed: null,
  total: null,
})

/** The scene's first image shown, its models still landing (`viewport.idle`): no count told. */
const MODELS: StartWait = { ...waitOn('scene'), step: 'models' }

export const useEditorStart = create<EditorStart>(() => ({
  engine: 'preparing',
  waiting: null,
  wayOut: false,
}))

/**
 * What the start waits for now and whether the editor can be shown at once (`wayOut`), null once
 * the editor has started: what an agent reads.
 */
export function editorStarting(): (StartWait & { wayOut: boolean }) | null {
  const { waiting, wayOut } = useEditorStart.getState()
  return waiting && { ...waiting, wayOut }
}

/**
 * Shows the editor at once, the start screen gone for good: what still loads goes on under the
 * view's own indicator. Nothing to do once it has started.
 */
export function showEditorNow(): void {
  if (useEditorStart.getState().waiting !== null) useEditorStart.setState({ waiting: null })
}

/** Whether the project's reopening has settled, a project or none. */
const projectSettled = (): boolean => {
  const { known, opening } = useProjectStore.getState()
  return known && !opening
}

/** Settles once the project's reopening has (`projectSettled`). */
const whenProjectSettled = (): Promise<void> =>
  waitUntil(projectSettled, [wake => useProjectStore.subscribe(wake)])

/** Whether the project reopens on a scene, read or on its way. */
const sceneOpen = (): boolean =>
  useProjectStore.getState().project !== null && scenePathOf(useLevelStore.getState()) !== null

/**
 * Prepares the engine at the page's start (`prepareEngine`): its bundle fetched at once, its
 * device asked and the programs of a world's first image compiled once the project that reopens
 * is known — with the options the scene's world opens with (`editorWorldOptions`), as the engine
 * asks: it prepares once. A failure is said in the Output Log where no scene's view says it as it
 * starts, and stops the wait.
 */
export async function prepareEngineAtStart(
  load: () => Promise<Pick<Engine, 'prepareEngine'>> = loadEngine,
): Promise<void> {
  try {
    const [engine] = await Promise.all([load(), whenProjectSettled()])
    const { project } = useProjectStore.getState()
    const level = levelDocumentState(SCENE_DOCUMENT)?.level ?? null
    await engine.prepareEngine(editorWorldOptions({ project, level })).ready
    useEditorStart.setState({ engine: 'prepared' })
  } catch (error) {
    await whenProjectSettled()
    if (!sceneOpen())
      writeLog('error', 'engine', `The engine could not be prepared: ${messageOf(error)}`)
    useEditorStart.setState({ engine: 'failed' })
  }
}

/**
 * The scene's world followed, and where its models stand (`viewport.idle`): asked once it is
 * followed, then once more when its loading says nothing more is waited for — a load queued
 * since rests on no loading the world says —, settled when that second answer has come;
 * `pending` while an answer is awaited, `ask` the one heard. A step its loading says again sets
 * them back to `landed`, the answer awaited dropped: asked again once the step is over.
 */
type Followed = {
  viewport: SceneViewport
  models: 'pending' | 'landed' | 'settled'
  ask: object | null
  stop: () => void
}

/**
 * Whether the tab in front draws the scene's world: the scene's own, or a Level Sequence's working
 * with that scene (`useBorrowedViewport`) — one not read yet may. Any other draws nothing of it: a
 * file's editor, a sequence's own stage, a model or an avatar, each a world of its own.
 */
function frontDrawsScene(): boolean {
  const front = useFrontDocument.getState().id
  if (front === null || front === SCENE_DOCUMENT) return true
  return frontKind() === 'levelSequence' && stageInFront() === null
}

/**
 * The scene's own view while the start waits for it (null while its tab is not open yet), else
 * null: a project open on a scene whose world the tab in front draws (`frontDrawsScene`) — a tab
 * that draws none of it leaves nothing to wait for. Read once the project has settled.
 */
function awaitedScene(): { viewport: SceneViewport | null } | null {
  if (!sceneOpen()) return null
  if (sceneComing()) return { viewport: null }
  if (!frontDrawsScene()) return null
  // No WebGPU, a world that failed, a view that threw as it mounted: its own message says it.
  if (levelViewUnavailable(SCENE_DOCUMENT, true) !== null) return null
  return { viewport: ownedView(SCENE_DOCUMENT).viewport }
}

/**
 * What the scene's world still asks to wait for: its step, else `drawn` once its first image
 * stands and nothing more is waited for, else null — a fault, or a read the network holds once
 * the first image is shown (the engine's step `network`): an outage, not the editor loading, which
 * the view's own indicator goes on saying.
 */
function sceneWait({ viewport }: Followed): StartWait | 'drawn' | null {
  const { loading } = viewport.world
  if (loading.fault) return null
  if (!loading.opening && loading.step === 'network') return null
  if (!loading.opening && !loading.waiting) return 'drawn'
  return { on: 'scene', step: loading.step, completed: loading.completed, total: loading.total }
}

/**
 * Follows the editor's start until it is over (`useEditorStart`): the last project's reopening
 * settled and — when that project reopens on a scene whose world the tab in front draws — the
 * engine prepared (`prepareEngineAtStart`) and that scene's world showing its first image, the
 * models its level asked for landed and nothing more waited for. A step refused or failed ends its
 * wait at once, its fault said in the Output Log or over the view; a slow one keeps it, but the
 * screen offers to show the editor at once after `WAY_OUT_AFTER_MS` (`showEditorNow`). Answers how
 * to stop following.
 */
export function followEditorStart(): () => void {
  let done = false
  let followed: Followed | null = null
  /** Asks whether every model asked for has landed; `then` once they have. */
  const land = (held: Followed, then: 'landed' | 'settled') => {
    const ask = {}
    held.ask = ask
    held.models = 'pending'
    void held.viewport.idle().then(() => {
      if (held.ask !== ask) return
      held.models = then
      if (followed === held) check()
    })
  }
  const follow = (viewport: SceneViewport | null): void => {
    if (followed?.viewport === viewport) return
    followed?.stop()
    followed = null
    if (!viewport) return
    const held: Followed = { viewport, models: 'pending', ask: null, stop: () => {} }
    // Held before it is heard: a change told at once finds it followed already.
    followed = held
    const unhear = viewport.world.onLoading(check)
    // Let go already, by a change told as it was heard.
    if (followed !== held) return unhear()
    held.stop = unhear
    land(held, 'landed')
  }

  const waitNow = (): StartWait | null => {
    if (!projectSettled()) return waitOn('project')
    const scene = awaitedScene()
    follow(scene?.viewport ?? null)
    if (!scene) return null
    if (useEditorStart.getState().engine === 'preparing') return waitOn('engine')
    if (!followed) return waitOn('scene')
    const wait = sceneWait(followed)
    if (wait !== 'drawn') {
      // A step again: models queued meanwhile are asked for once it is over.
      if (wait) {
        followed.models = 'landed'
        followed.ask = null
      }
      return wait
    }
    if (followed.models === 'settled') return null
    // A model asked for since the first answer rests on no loading the world says: asked again.
    if (followed.models === 'landed') land(followed, 'settled')
    return MODELS
  }

  const check = (): void => {
    if (done) return
    const waiting = waitNow()
    // Ended while it read: a world that tells its loading as it is heard.
    if (done) return
    if (waiting) {
      if (!sameValues(waiting, useEditorStart.getState().waiting))
        useEditorStart.setState({ waiting })
      return
    }
    const fault = followed?.viewport.world.loading.fault
    if (fault)
      writeLog('error', 'viewport', `The scene could not open: ${fault.message} (${fault.code})`)
    stop()
    useEditorStart.setState({ waiting: null })
  }

  useEditorStart.setState({ waiting: waitOn('project'), wayOut: false })
  const wayOut = setTimeout(() => useEditorStart.setState({ wayOut: true }), WAY_OUT_AFTER_MS)
  const stops = [
    () => clearTimeout(wayOut),
    useEditorStart.subscribe((state, previous) => {
      // Shown at once (`showEditorNow`): nothing more is followed.
      if (state.waiting === null) stop()
      else if (state.engine !== previous.engine) check()
    }),
    // The project's and the level's facts the wait reads, not each edit of the level.
    followSceneComing(check),
    useFrontDocument.subscribe(check),
    // A sequence's tab in front, read: whether it draws the scene's world or a stage of its own.
    sequenceDocuments.useEntries.subscribe(check),
    watchViewport(check),
  ]
  const stop = (): void => {
    done = true
    for (const one of stops.splice(0)) one()
    follow(null)
  }
  check()
  return stop
}
