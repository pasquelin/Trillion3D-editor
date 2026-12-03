import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { sameOrder } from '@shared/collections'
import { act } from '@/core/actions/registry'
import { loadEngine } from '@/engine/loadEngine'
import { refusalLine, webGpuRefusal } from '@/engine/webGpuRefusal'
import type { ScreenBox } from '@/engine/marqueeSelection'
import {
  createViewport,
  type BorrowedViewport,
  type SceneViewport,
  type Viewport,
  type ViewportEvents,
} from '@/engine/viewport'
import { onSkyChange } from '@/features/skybox/onSkyChange'
import { moveSpawn } from '@/features/sequenceEditor/autoKey'
import { pickSpawnAt } from '@/features/sequenceEditor/pickedSpawn'
import {
  currentViewport,
  ownedView,
  setOwnedView,
  setViewportStatus,
  watchViewport,
  type ViewportStatus,
} from '@/engine/viewportRegistry'
import { documentIdParts, isSequenceTab, openDocumentIds } from '@/features/shell/documents'
import {
  editLevel,
  isModelDocument,
  isAvatarDocument,
  levelDocumentState,
  SCENE_DOCUMENT,
  selectActors,
  useLevelStore,
} from '@/stores/level'
import { setTransforms } from '@/model/edits'
import { EDITOR_LOOK } from '@/model/factory'
import { useSettings } from '@/stores/appearance'
import { NO_HLOD_VIEW, resetLooking, useEditorStore, writeLog, writeLogOnce } from '@/stores/editor'
import { editorAssets } from '@/vfs/projectUrls'
import { attachViewportEffects } from '@/features/particles/viewportEffects'
import { attachViewportAnimation } from '@/features/animation/viewportAnimation'
import { attachViewportSounds } from '@/features/sound/viewportSounds'
import { attachViewportLoading } from '@/features/level/viewportLoading'
import { followBuiltWorld, useBuiltWorld } from '@/features/level/builtWorld'
import { duplicateDragged } from '@/features/level/duplicateDrag'
import { gizmoSnap } from './snapping'
import { useEditedTab } from './frontDocument'
import { applyEngineSettings, mergedSettings, writtenOn } from '@/engine/engineSettings'
import { loadEngineSchema } from '@/engine/engineSchema'
import { isCompiledManifest } from '@/model/compiledModel'
import { onPictureLook, PAINTED_SKIES } from '@/stores/livePictures'
import { onFileChange, openGameMode, useProjectStore } from '@/stores/project'
import { onAvatarPreview, AVATAR_LOOK, previewedLevel } from '@/features/avatar/avatarPreview'
import { startOfSpawned } from '@/model/avatar'
import type { Level } from '@/model/level'
import { sameValues } from '@/helpers/objects'
import type { GameMode } from '@/model/gameMode'
import { messageOf } from '@shared/guards'
import { listeners } from '@/helpers/listeners'

/**
 * What the scene draws that changed: a picture's look, and a compiled model's manifest written —
 * the last file of its compile, in this tab or another —, which a model named before it existed
 * waits for.
 */
function drawnFiles(listen: (path: string, live: boolean) => void): () => void {
  const pictures = onPictureLook(listen)
  const models = onFileChange(({ path, kind }) => {
    if (kind === 'write' && isCompiledManifest(path)) listen(path, false)
  })
  return () => {
    pictures()
    models()
  }
}

/**
 * The rectangle being dragged over the canvas, in its CSS pixels, or `null`. Read through
 * `useSyncExternalStore` by the rectangle alone: it moves every frame of a drag, and held as the
 * viewport's state it redrew the tab with both its bars each time.
 */
export type MarqueeSource = {
  get: () => ScreenBox | null
  subscribe: (listener: () => void) => () => void
}

function marqueeSource(): MarqueeSource & { set: (box: ScreenBox | null) => void } {
  let box: ScreenBox | null = null
  const moved = listeners()
  return {
    get: () => box,
    set: next => {
      box = next
      moved.emit()
    },
    subscribe: moved.on,
  }
}

/** Whether `document` is the one edited now: the one whose viewport the actions reach. */
const isEdited = (document: string): boolean => useLevelStore.getState().document === document

/**
 * Frames the whole of `level` again once every model it holds has landed or failed — its size
 * unknown before, a frame taken at its opening fits what drew first (an avatar's camera, its body
 * still loading) — unless the eye was moved meanwhile. Waits on the view's loads, drawing nothing
 * meanwhile. Answers how to stop waiting.
 */
function framedWhenLanded(viewport: Viewport, level: Level): () => void {
  if (!level.actors.some(actor => actor.kind === 'model')) return () => {}
  const framed = viewport.cameraPose()
  let waiting = true
  void viewport.idle().then(() => {
    if (waiting && sameValues(viewport.cameraPose(), framed)) viewport.frame([])
  })
  return () => {
    waiting = false
  }
}

/** What a view not made yet is heard by: nothing. */
const NO_VIEW = () => () => {}

/** The actor a pick selects: an avatar shown at a start is the start's, edited in its own tab. */
const pickedActor = (id: string): string => startOfSpawned(id) ?? id

/**
 * What every world of the editor hears, whichever document it shows: a stand-in clicked where an
 * eye draws one is the previewed sequence's own, picked (`levelSequence.selectSpawn`), and a drag
 * of the handles on it keys what it moved, or moves its place at rest with Auto Key off
 * (`moveSpawn`).
 */
const WORLD_EVENTS = {
  watchSky: onSkyChange,
  paintedSkies: PAINTED_SKIES,
  watchFiles: drawnFiles,
  onPickSpawn: pickSpawnAt,
  onMoveSpawn: moveSpawn,
}

/** What a world is told of its own document, beside what every world hears (`WORLD_EVENTS`). */
type WorldEvents = Omit<ViewportEvents, keyof typeof WORLD_EVENTS>

/**
 * A world of its own made in `target` once the engine has loaded (`createViewport`), with the open
 * project's settings and those of the level `level` reads then: `ready` once it stands,
 * `unsupported` — the engine's reason said in the log — where the engine cannot draw with WebGPU,
 * `failed` — said in the log — when it cannot. Answers how to let it go: `leaving` is told what
 * stands, if anything, before it goes.
 */
function startWorld(
  target: HTMLCanvasElement,
  events: WorldEvents,
  level: () => Level | null,
  told: {
    ready: (made: SceneViewport) => void
    stopped: (status: 'unsupported' | 'failed') => void
    leaving: (made: SceneViewport | null) => void
  },
): () => void {
  let disposed = false
  let made: SceneViewport | null = null
  const start = async () => {
    try {
      const refusal = await webGpuRefusal()
      if (disposed) return
      if (refusal) {
        // A fact of the engine on this page, said once between every view that meets it.
        writeLogOnce('warning', 'engine', refusalLine(refusal))
        told.stopped('unsupported')
        return
      }
      const engine = await loadEngine()
      if (disposed) return
      made = createViewport(
        engine,
        target,
        editorAssets,
        { ...WORLD_EVENTS, ...events },
        { project: useProjectStore.getState().project, level: level() },
      )
      told.ready(made)
    } catch (error) {
      writeLog('error', 'viewport', messageOf(error))
      // Let go meanwhile: its going said 'closed', which a late failure must not overwrite.
      if (!disposed) told.stopped('failed')
    }
  }
  void start()
  return () => {
    disposed = true
    told.leaving(made)
    made?.dispose()
  }
}

/**
 * What a view takes of the editor's way of looking — its lens, its projection, the selection it
 * follows — and, while it is the view the actions reach, the actor its camera carries: two views
 * of one scene would otherwise both carry it, each to its own eye.
 */
function followLooking(viewport: Viewport): () => void {
  let shown: unknown[] | null = null
  const apply = () => {
    const state = useEditorStore.getState()
    const reached = currentViewport() === viewport
    const fields = [state.lens, state.following, state.piloting, state.projection, reached]
    if (shown && sameOrder(shown, fields)) return
    shown = fields
    viewport.setLens(state.lens.fov, state.lens.near)
    viewport.setFollowing(state.following)
    viewport.setPilot(reached ? state.piloting : null)
    viewport.setProjection(state.projection)
  }
  apply()
  const offEditor = useEditorStore.subscribe(apply)
  const offViews = watchViewport(apply)
  return () => {
    offEditor()
    offViews()
  }
}

/**
 * The view the actions reach is the edited tab's: `viewport` takes over as its tab comes forward
 * (`takes`), and follows the editor's way of looking (`followLooking`).
 */
function useReachedView(viewport: Viewport | null, takes: boolean): void {
  useEffect(() => {
    if (viewport && takes && currentViewport() !== viewport) setViewportStatus('ready', viewport)
  }, [viewport, takes])

  useEffect(() => (viewport ? followLooking(viewport) : undefined), [viewport])
}

/**
 * Mounts the engine's viewport on a canvas and keeps it in step with the stores: the level and
 * selection of `document` — the scene, or a model open as one — flow in, picks and moves flow back
 * out as edits. Its view is the one the actions reach while its document is edited — the scene's
 * own tab rather than one of its sequences' (`useBorrowedViewport`).
 */
export function useViewport(
  canvas: RefObject<HTMLCanvasElement | null>,
  document: string,
): {
  viewport: Viewport | null
  status: ViewportStatus
  marquee: MarqueeSource
} {
  const [viewport, setViewport] = useState<SceneViewport | null>(null)
  const [status, setStatus] = useState<ViewportStatus>('starting')
  const [marquee] = useState(marqueeSource)
  const placed = useRef<string | null>(null)
  const edited = useLevelStore(state => state.document === document)
  // A sequence's tab edits the scene too, through its own view of the scene's world.
  const takes = useEditedTab(state => edited && !isSequenceTab(state.id))

  useEffect(() => {
    const target = canvas.current
    if (!target) return
    const say = (next: ViewportStatus, made: Viewport | null = null) => {
      if (isEdited(document)) setViewportStatus(next, made)
    }
    setOwnedView(document, 'starting')
    say('starting')
    const events: WorldEvents = {
      onPick: (id, additive) =>
        selectActors(id ? [pickedActor(id)] : [], additive ? 'toggle' : 'replace'),
      // The view's places are its objects', each in its parent's frame — on a rig's mount, its own.
      onMove: (moves, gesture) => editLevel(gesture, level => setTransforms(level, moves)),
      heldAxes: id => useLevelStore.getState().lockedAxes.filter(lock => lock.actorId === id),
      onMarquee: marquee.set,
      // Through the action, like an agent selects: a rectangle ADDS when extending, where a click
      // toggles — a second sweep must not take back what the first one took. An avatar's parts swept
      // are its start, once.
      onMarqueeSelect: (ids, additive) =>
        act(
          'level.select',
          { ids: [...new Set(ids.map(pickedActor))], mode: additive ? 'add' : 'replace' },
          'ui',
        ),
      // Under the drag's own id, so the copies and the move are one ⌘Z.
      onDuplicateDrag: duplicateDragged,
      avatar: isAvatarDocument(document),
      model: isModelDocument(document),
      document,
    }
    return startWorld(target, events, () => levelDocumentState(document)?.level ?? null, {
      ready: made => {
        if (document !== SCENE_DOCUMENT) made.lightAsStudio()
        // Its document edited, it is the actions' view: the takeover below says so. Lent to
        // other views once its eye stands where the level was saved (the sync below).
        setViewport(made)
        setStatus('ready')
      },
      stopped: status => {
        setStatus(status)
        setOwnedView(document, status)
        say(status)
      },
      leaving: made => {
        // Gone before its world: a view borrowing it finds none from now on — nor, its tab gone,
        // one that could not start (a model's tab opened and closed).
        setOwnedView(document, 'closed')
        // Another document's view, the one edited now, stays the actions'.
        if (made && currentViewport() === made) setViewportStatus('closed')
      },
    })
  }, [canvas, document])

  useReachedView(viewport, takes)

  useEffect(() => {
    if (!viewport) return
    type Synced = { shown: Level; selection: readonly string[] }
    let synced: Synced | null = null
    let lent = false
    const sync = () => {
      const state = levelDocumentState(document)
      if (!state?.level) return
      const { level, selection, path } = state
      // The store also holds the padlocks and the history: the view follows the level alone, with
      // the avatar its start shows (`avatarPreview.ts`) — the same object while neither changed.
      const shown = previewedLevel(level, openGameMode())
      if (synced?.shown === shown && synced.selection === selection && path === placed.current)
        return
      synced = { shown, selection }
      viewport.sync(shown, selection)
      // A level just opened puts the camera where it was saved, and shows all of itself.
      if (path !== placed.current) {
        placed.current = path
        resetLooking(true)
        // One with no eye of its own — a model open as a scene, an avatar — is framed whole from a
        // new scene's three-quarter view, an avatar from before it (`AVATAR_LOOK`), never from wherever
        // the engine's eye starts: as F frames its root, framed again once its models have landed
        // (`framedWhenLanded`).
        const look = level.editorCamera ?? (isAvatarDocument(document) ? AVATAR_LOOK : EDITOR_LOOK)
        viewport.placeCamera(look.position, look.target)
        stopLanding()
        if (!level.editorCamera) {
          viewport.frame([])
          stopLanding = framedWhenLanded(viewport, level)
        }
      }
      // Its eye placed, it is lent: a sequence's view opens where it stands (`addView`), and a save
      // reads it (`saveLevel`) — before, both read the engine's first eye.
      if (!lent) {
        lent = true
        setOwnedView(document, 'ready', viewport)
      }
    }
    let stopLanding = () => {}
    sync()
    const offAvatar = onAvatarPreview(sync)
    const offProject = useProjectStore.subscribe(sync)
    const offLevel = useLevelStore.subscribe(sync)
    return () => {
      stopLanding()
      offAvatar()
      offProject()
      offLevel()
    }
  }, [viewport, document])

  // The project's game mode: a scene naming no mode of its own draws its project's rig. Compared
  // by value, as every write of the project's file gives it anew.
  useEffect(() => {
    if (!viewport) return
    let shown: GameMode | undefined
    const follow = () => {
      const game = openGameMode()
      if (sameValues(game, shown)) return
      shown = game
      viewport.setGameMode(game)
    }
    follow()
    return useProjectStore.subscribe(follow)
  }, [viewport])

  useEffect(() => (viewport ? followEditorView(viewport, { stage: false }) : undefined), [viewport])
  useEffect(() => (viewport ? followWorldRate(viewport, true) : undefined), [viewport])

  // What follows the level edited lives only while this view's document is the one edited: a model
  // edited beside the scene neither stops nor restarts the scene's sounds and loading circles.
  const live = edited ? viewport : null
  // A sequence's tab on screen draws this world too, in another group of tabs while a model is
  // edited: the scene's effects play on in it, and its Skeletal Animation tracks on the models'
  // animators (`sequenceViewportModel`).
  const lent = useSyncExternalStore(
    viewport?.onViewSeen ?? NO_VIEW,
    () => viewport?.viewSeen() ?? false,
  )
  const moving = edited || lent ? viewport : null
  // The level's particle effects, played live in the editor's viewport and the sequences' views of it.
  useEffect(() => (moving ? attachViewportEffects(moving) : undefined), [moving])
  // The models' animations, ticked live in the editor's viewport and the sequences' views of it.
  useEffect(() => (moving ? attachViewportAnimation(moving) : undefined), [moving])
  // The selected sound's attenuation, and the scene's sounds while real-time audio is on.
  useEffect(() => (live ? attachViewportSounds(live) : undefined), [live])
  // The selected object's loading distance, a level circle at its height.
  useEffect(() => (live ? attachViewportLoading(live) : undefined), [live])
  // The scene's built HLOD, drawn in place of its model actors while none of them changed since.
  // It follows the scene, edited or not (`followBuiltWorld`); a model has none.
  useEffect(() => {
    if (!viewport || document !== SCENE_DOCUMENT) return
    const stopFollowing = followBuiltWorld()
    const apply = () => {
      const { built } = useBuiltWorld.getState()
      const shown = built && built.stale.length === 0 ? built : null
      viewport.showBuiltWorld(shown)
      // An actor's stand-in is the built world's: gone with it, its eye is let go.
      if (!shown && useEditorStore.getState().hlodView.actor !== null)
        useEditorStore.setState({ hlodView: NO_HLOD_VIEW })
    }
    apply()
    const stopBuilt = useBuiltWorld.subscribe(apply)
    return () => {
      stopBuilt()
      stopFollowing()
      useBuiltWorld.setState({ built: null })
    }
  }, [viewport, document])

  // ADS's « Taille des poignées », taken at once, as ADS's `configure` does.
  useEffect(() => {
    if (!viewport) return
    const apply = () => viewport.setHandleSize(useSettings.getState().settings.three.gizmoSize)
    apply()
    return useSettings.subscribe(apply)
  }, [viewport])

  // ADS's surface snap: its switch is the visit's, how it lands is the person's preference.
  useEffect(() => {
    if (!viewport) return
    const apply = () => {
      const { snapSurfaceAlign, snapSurfaceOffset } = useSettings.getState().settings.three
      const editor = useEditorStore.getState()
      viewport.setSurfaceSnap(
        editor.snapping && editor.snaps.surface,
        snapSurfaceAlign,
        snapSurfaceOffset,
      )
    }
    apply()
    const offSettings = useSettings.subscribe(apply)
    const offEditor = useEditorStore.subscribe(apply)
    return () => {
      offSettings()
      offEditor()
    }
  }, [viewport])

  // Project and level engine settings, written on the world whenever they change.
  useEffect(
    () =>
      viewport
        ? followEngineSettings(viewport, () => levelDocumentState(document)?.level ?? null)
        : undefined,
    [viewport, document],
  )

  return { viewport, status, marquee }
}

/**
 * What a view takes of the editor's tools and looks — the handles' mode and snaps, the grid, the
 * display and debug views, isolation, show flags — and the quad layout and what each of its views
 * shows. A game is played in one view. A sequence's `stage` takes neither the layout, drawing one
 * view, nor the isolation, the scene's way of looking at its own actors, none of which stands on a
 * stage.
 */
function followEditorView(viewport: SceneViewport, { stage }: { stage: boolean }): () => void {
  let shown: unknown[] | null = null
  const apply = () => {
    const state = useEditorStore.getState()
    const fields = [
      state.gizmoMode,
      state.gizmoSpace,
      state.snapping,
      state.snaps,
      state.snapSteps,
      state.gridVisible,
      state.displayMode,
      state.diagnosticView,
      state.engineStats,
      state.engineDebug,
      state.play,
      state.quad,
      state.panes,
      state.isolation,
      state.gameView,
      state.showFlags,
      state.hlodView,
    ]
    // The store also holds the log and the agent's activity: a line written redraws nothing.
    if (shown && sameOrder(shown, fields)) return
    shown = fields
    viewport.setDiagnostic(state.diagnosticView ?? 'beauty')
    viewport.setDisplay(state.displayMode)
    viewport.setDebug(state.engineStats, state.engineDebug)
    viewport.setMode(state.gizmoMode)
    viewport.setSpace(state.gizmoSpace)
    viewport.setSnap(gizmoSnap(state, state.snapSteps))
    viewport.setGridVisible(state.gridVisible)
    if (!stage) viewport.setIsolation(state.isolation)
    viewport.setShowFlags(state.showFlags)
    viewport.setEditorGameView(state.gameView)
    viewport.setHlodView(state.hlodView)
    // What each view shows first, so four views open already aimed. A game is played in one.
    viewport.setPaneViews(state.panes)
    viewport.setLayout(!stage && state.quad && state.play !== 'playing' ? 'quad' : 'single')
  }
  apply()
  return useEditorStore.subscribe(apply)
}

/**
 * How often the view's world draws: at the display's rate while `drawn`, never otherwise (the
 * least rate there is, as a hidden added view: `setDrawn`). While a game runs over it, a frame now
 * and then: the game has the GPU (`world.maxFrameRate`, live).
 */
function followWorldRate(viewport: SceneViewport, drawn: boolean): () => void {
  const apply = () => {
    const playing = useEditorStore.getState().play === 'playing'
    const rate = !drawn ? Number.MIN_VALUE : playing ? 2 : Number.POSITIVE_INFINITY
    if (viewport.world.maxFrameRate === rate) return
    viewport.world.maxFrameRate = rate
    if (rate === Number.POSITIVE_INFINITY) viewport.world.invalidate()
  }
  apply()
  return useEditorStore.subscribe(apply)
}

/**
 * The project's engine settings and `level`'s, written on the view's world whenever they change:
 * those it was made with (`openEditorWorld`) are not written again.
 */
function followEngineSettings(viewport: Viewport, level: () => Level | null): () => void {
  const made = writtenOn(viewport.world)
  let applied = made ? JSON.stringify(made) : ''
  // The edit view's streaming goes over those it was made with, as over any written.
  if (made) viewport.settingsApplied(made.values ?? {})
  let sources: unknown[] | null = null
  let left = false
  const apply = async () => {
    const project = useProjectStore.getState().project
    const shown = level()
    // Each edit of the level or the project lands here: only a new settings object is read.
    const next = [project?.engine, shown?.settings.engine]
    if (sources && sameOrder(sources, next)) return
    sources = next
    const settings = mergedSettings(project, shown)
    const key = JSON.stringify(settings)
    if (key === applied) return
    applied = key
    const schema = await loadEngineSchema()
    // A project opened meanwhile has disposed this world; the next viewport applies its own.
    if (left) return
    const refused = applyEngineSettings(viewport.world, schema, settings)
    for (const reason of refused) writeLog('warning', 'engine', reason)
    viewport.settingsApplied(settings.values ?? {})
  }
  void apply()
  const offLevel = useLevelStore.subscribe(() => void apply())
  const offProject = useProjectStore.subscribe(() => void apply())
  return () => {
    left = true
    offLevel()
    offProject()
  }
}

/** What a borrowed view says while it has none yet: the scene's own view's state, still starting. */
const borrowedStatus = (scene: ViewportStatus): ViewportStatus =>
  scene === 'unsupported' || scene === 'failed' ? scene : 'starting'

/**
 * A view of the scene's world drawn into `canvas`, for the tab `tab` (a sequence's): it borrows
 * the world of the scene's own view (`SceneViewport.addView`) and makes none — one scene, one level
 * synced, one world on the GPU. Its eye, its navigation, its handles and the pointer over it are
 * its own, its lens and projection the editor's as every view takes them; it is the view the
 * actions reach while its tab is the edited one, and drawn only while its tab is `seen`. It waits
 * for the scene's own view, and says so.
 */
export function useBorrowedViewport(
  canvas: RefObject<HTMLCanvasElement | null>,
  tab: string,
  seen: boolean,
): {
  viewport: BorrowedViewport | null
  status: ViewportStatus
  marquee: MarqueeSource
} {
  const [viewport, setViewport] = useState<BorrowedViewport | null>(null)
  const [marquee] = useState(marqueeSource)
  const scene = useSyncExternalStore(watchViewport, () => ownedView(SCENE_DOCUMENT))
  const owner = scene.viewport

  useEffect(() => {
    const target = canvas.current
    if (!target || !owner) return
    const made = owner.addView(target, marquee.set)
    setViewport(made)
    return () => {
      setViewport(null)
      handBack(made)
      made.dispose()
    }
  }, [canvas, owner, marquee])

  // A hidden tab stays in the page: its view would be drawn on every frame of the world.
  useEffect(() => viewport?.setDrawn(seen), [viewport, seen])

  useSequenceTabView(viewport, tab)

  return { viewport, status: viewport ? 'ready' : borrowedStatus(scene.status), marquee }
}

/** A view of a sequence's tab gone: the actions go back to the scene's own view where it stands. */
function handBack(view: Viewport): void {
  if (currentViewport() !== view) return
  const scene = ownedView(SCENE_DOCUMENT).viewport
  setViewportStatus(scene ? 'ready' : 'closed', scene)
}

/**
 * A sequence's tab's view, of the scene's world or a stage of its own: the view the actions reach
 * while its tab is the edited one. Its tab gone, it is no longer the edited one: the scene's own
 * view takes the actions back. Gone from the centre, not only unmounted: React's second mount in
 * development unmounts it first, and nothing would make it the edited tab again until another tab
 * comes forward.
 */
function useSequenceTabView(viewport: Viewport | null, tab: string): void {
  const takes = useEditedTab(state => state.id === tab)
  useEffect(
    () => () => {
      if (useEditedTab.getState().id === tab && !openDocumentIds().includes(tab))
        useEditedTab.setState({ id: null })
    },
    [tab],
  )
  useReachedView(viewport, takes)
}

/** A stage holds no selection: nothing on it is the scene's. */
const NOTHING_PICKED: readonly string[] = []

/**
 * A sequence's own stage, for the tab `tab`: a world of its own in `canvas` (`createViewport`, as
 * a stage), drawing `level` — a new scene's: the engine's own sky, its sun lighting it — and the
 * sequence's stand-ins its preview builds, none of a scene's actors: what a sequence's tab shows
 * when it works with no scene, or with one that is not open. Its eye, navigation and lens as any
 * view's; the view the actions reach while its tab is the edited one; drawn only while `seen`.
 * Nothing on it is moved, and a click picks only a stand-in, as the sequence's own (`onPickSpawn`),
 * or lets it go on nothing. Its world, and all it hears, go with it.
 */
export function useStageViewport(
  canvas: RefObject<HTMLCanvasElement | null>,
  tab: string,
  seen: boolean,
  level: Level,
): {
  viewport: SceneViewport | null
  status: ViewportStatus
  marquee: MarqueeSource
} {
  const [viewport, setViewport] = useState<SceneViewport | null>(null)
  const [status, setStatus] = useState<ViewportStatus>('starting')
  const [marquee] = useState(marqueeSource)

  useEffect(() => {
    const target = canvas.current
    if (!target) return
    const ignore = () => {}
    const path = documentIdParts(tab)?.path
    const events: WorldEvents = {
      // A click on nothing lets go of the stand-in its sequence picked; the stage's own sky and
      // lights are no one's to pick.
      onPick: id => {
        if (id === null && path) act('levelSequence.selectSpawn', { path, actorId: null }, 'ui')
      },
      onMove: ignore,
      heldAxes: () => [],
      onMarquee: marquee.set,
      onMarqueeSelect: ignore,
      onDuplicateDrag: ignore,
      avatar: false,
      model: false,
      document: tab,
      stage: true,
    }
    return startWorld(target, events, () => level, {
      ready: made => {
        made.sync(level, NOTHING_PICKED)
        const look = level.editorCamera ?? EDITOR_LOOK
        made.placeCamera(look.position, look.target)
        setViewport(made)
        setStatus('ready')
      },
      stopped: setStatus,
      leaving: made => {
        setViewport(null)
        if (made) handBack(made)
      },
    })
  }, [canvas, tab, level, marquee])

  useEffect(() => (viewport ? followEditorView(viewport, { stage: true }) : undefined), [viewport])
  // A hidden tab stays in the page: its world would be drawn on every frame.
  useEffect(() => (viewport ? followWorldRate(viewport, seen) : undefined), [viewport, seen])
  useEffect(
    () => (viewport ? followEngineSettings(viewport, () => level) : undefined),
    [viewport, level],
  )

  useSequenceTabView(viewport, tab)

  return { viewport, status, marquee }
}
