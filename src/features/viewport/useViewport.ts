import { useEffect, useRef, useState, type RefObject } from 'react'
import { sameOrder } from '@shared/collections'
import { act } from '@/core/actions/registry'
import { loadEngine } from '@/engine/loadEngine'
import type { ScreenBox } from '@/engine/marqueeSelection'
import { createViewport, type Viewport } from '@/engine/viewport'
import { onSkyChange } from '@/features/skybox/onSkyChange'
import { currentViewport, setViewportStatus, type ViewportStatus } from '@/engine/viewportRegistry'
import {
  editLevel,
  isPawnDocument,
  levelDocumentState,
  SCENE_DOCUMENT,
  selectActors,
  useLevelStore,
} from '@/stores/level'
import { duplicateActors, setTransforms } from '@/model/edits'
import { EDITOR_LOOK } from '@/model/factory'
import { NOTHING_ISOLATED } from '@/engines/scene/isolation'
import { useSettings } from '@/stores/appearance'
import { NO_HLOD_VIEW, useEditorStore, writeLog } from '@/stores/editor'
import { editorAssets } from '@/vfs/projectUrls'
import { attachViewportEffects } from '@/features/particles/viewportEffects'
import { attachViewportAnimation } from '@/features/animation/viewportAnimation'
import { attachViewportSounds } from '@/features/sound/viewportSounds'
import { attachViewportLoading } from '@/features/level/viewportLoading'
import { followBuiltWorld, useBuiltWorld } from '@/features/level/builtWorld'
import { gizmoSnap } from './snapping'
import { applyEngineSettings, mergedSettings } from '@/engine/engineSettings'
import { loadEngineSchema } from '@/engine/engineSchema'
import { isCompiledManifest } from '@/model/compiledModel'
import { onPictureLook, PAINTED_SKIES } from '@/stores/livePictures'
import { onFileChange, openGameMode, useProjectStore } from '@/stores/project'
import {
  onPawnPreview,
  PAWN_LOOK,
  pawnPreviewRead,
  previewedLevel,
  previewStartOf,
} from '@/features/pawn/pawnPreview'
import { unhungMoves } from '@/model/pawnParts'
import type { Level } from '@/model/level'
import { sameValues } from '@/helpers/objects'
import type { GameMode } from '@/model/gameMode'
import { messageOf } from '@shared/guards'
import { loadedIn } from '@/runtime/animation/modelAnimator'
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

/** How long a model still loading is waited for before the view is left framed as it is. */
const LANDING_MS = 20_000

/**
 * Frames the whole of `level` again once every model it holds has landed — its size unknown
 * before, a frame taken at its opening fits what drew first (a pawn's camera, its body still
 * loading) — unless the eye was moved meanwhile. Answers how to stop waiting.
 */
function framedWhenLanded(viewport: Viewport, level: Level): () => void {
  const models = level.actors.filter(actor => actor.kind === 'model').map(actor => actor.id)
  if (models.length === 0) return () => {}
  const framed = viewport.cameraPose()
  const since = performance.now()
  const stop = viewport.world.onFrame(() => {
    const landed = models.every(id => {
      const object = viewport.objectOf(id)
      return !object || loadedIn(object) !== null
    })
    if (!landed && performance.now() - since < LANDING_MS) return viewport.world.invalidate()
    stop()
    if (sameValues(viewport.cameraPose(), framed)) viewport.frame([])
  })
  viewport.world.invalidate()
  return stop
}

/**
 * Mounts the engine's viewport on a canvas and keeps it in step with the stores: the level and
 * selection of `document` — the scene, or a model open as one — flow in, picks and moves flow back
 * out as edits. Its view is the one the actions reach while its document is edited.
 */
export function useViewport(
  canvas: RefObject<HTMLCanvasElement | null>,
  document: string,
): {
  viewport: Viewport | null
  status: ViewportStatus
  marquee: MarqueeSource
} {
  const [viewport, setViewport] = useState<Viewport | null>(null)
  const [status, setStatus] = useState<ViewportStatus>('starting')
  const [marquee] = useState(marqueeSource)
  const placed = useRef<string | null>(null)
  const edited = useLevelStore(state => state.document === document)

  useEffect(() => {
    const target = canvas.current
    if (!target) return
    const say = (next: ViewportStatus, made: Viewport | null = null) => {
      if (isEdited(document)) setViewportStatus(next, made)
    }
    if (!('gpu' in navigator)) {
      setStatus('unsupported')
      say('unsupported')
      return
    }
    say('starting')
    let disposed = false
    let made: Viewport | null = null
    const start = async () => {
      try {
        const engine = await loadEngine()
        if (disposed) return
        made = createViewport(engine, target, editorAssets, {
          // A pawn shown at a start is the start's: it is edited in its own tab.
          onPick: (id, additive) =>
            selectActors(id ? [previewStartOf(id) ?? id] : [], additive ? 'toggle' : 'replace'),
          // The view's places are its objects': under a spring arm, at its socket.
          onMove: (moves, gesture) =>
            editLevel(gesture, level => setTransforms(level, unhungMoves(level, moves))),
          heldAxes: id => useLevelStore.getState().lockedAxes.filter(lock => lock.actorId === id),
          onMarquee: marquee.set,
          // Through the action, like an agent selects: a rectangle ADDS when extending, where a
          // click toggles — a second sweep must not take back what the first one took.
          onMarqueeSelect: (ids, additive) =>
            act('level.select', { ids, mode: additive ? 'add' : 'replace' }, 'ui'),
          // Under the drag's own id, so the copies and the move are one ⌘Z.
          onDuplicateDrag: (ids, gesture) =>
            editLevel(gesture, level => duplicateActors(level, ids).level),
          watchSky: onSkyChange,
          paintedSkies: PAINTED_SKIES,
          watchFiles: drawnFiles,
        })
        if (document !== SCENE_DOCUMENT) made.lightAsStudio()
        // Its document edited, it is the actions' view: the takeover below says so.
        setViewport(made)
        setStatus('ready')
      } catch (error) {
        writeLog('error', 'viewport', messageOf(error))
        setStatus('failed')
        say('failed')
      }
    }
    void start()
    return () => {
      disposed = true
      // Another document's view, the one edited now, stays the actions'.
      if (made && currentViewport() === made) setViewportStatus('closed')
      made?.dispose()
    }
  }, [canvas, document])

  // The view the actions reach is the edited document's: it takes over as its tab comes forward.
  useEffect(() => {
    if (viewport && edited && currentViewport() !== viewport) setViewportStatus('ready', viewport)
  }, [viewport, edited])

  useEffect(() => {
    if (!viewport) return
    type Synced = { level: Level; selection: readonly string[]; game: unknown; pawns: unknown }
    let synced: Synced | null = null
    const sync = () => {
      const state = levelDocumentState(document)
      if (!state?.level) return
      const { level, selection, path } = state
      const game = openGameMode()
      const pawns = pawnPreviewRead()
      // The store also holds the padlocks and the history: the view follows the level alone, and
      // the pawn its starts show (`pawnPreview.ts`).
      if (
        synced?.level === level &&
        synced.selection === selection &&
        synced.game === game &&
        synced.pawns === pawns &&
        path === placed.current
      )
        return
      synced = { level, selection, game, pawns }
      viewport.sync(previewedLevel(level, game), selection)
      // A level just opened puts the camera where it was saved, and shows all of itself.
      if (path !== placed.current) {
        placed.current = path
        const editor = useEditorStore.getState()
        const flat = editor.projection !== 'perspective'
        const looking =
          editor.isolation !== NOTHING_ISOLATED || editor.following || editor.piloting !== null
        if (looking || flat || editor.hlodView !== NO_HLOD_VIEW)
          useEditorStore.setState({
            isolation: NOTHING_ISOLATED,
            following: false,
            piloting: null,
            projection: 'perspective',
            hlodView: NO_HLOD_VIEW,
          })
        // One with no eye of its own — a model open as a scene, a pawn — is framed whole from a
        // new scene's three-quarter view, a pawn from before it (`PAWN_LOOK`), never from wherever
        // the engine's eye starts: as F frames its root, framed again once its models have landed
        // (`framedWhenLanded`).
        const look = level.editorCamera ?? (isPawnDocument(document) ? PAWN_LOOK : EDITOR_LOOK)
        viewport.placeCamera(look.position, look.target)
        stopLanding()
        if (!level.editorCamera) {
          viewport.frame([])
          stopLanding = framedWhenLanded(viewport, level)
        }
      }
    }
    let stopLanding = () => {}
    sync()
    const offPawn = onPawnPreview(sync)
    const offProject = useProjectStore.subscribe(sync)
    const offLevel = useLevelStore.subscribe(sync)
    return () => {
      stopLanding()
      offPawn()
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

  useEffect(() => {
    if (!viewport) return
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
        state.lens,
        state.following,
        state.piloting,
        state.projection,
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
      viewport.setIsolation(state.isolation)
      viewport.setShowFlags(state.showFlags)
      viewport.setEditorGameView(state.gameView)
      viewport.setLens(state.lens.fov, state.lens.near)
      viewport.setFollowing(state.following)
      viewport.setPilot(state.piloting)
      viewport.setProjection(state.projection)
      viewport.setHlodView(state.hlodView)
      // What each view shows first, so four views open already aimed. A game is played in one.
      viewport.setPaneViews(state.panes)
      viewport.setLayout(state.quad && state.play !== 'playing' ? 'quad' : 'single')
      // While a game runs over it, the level's world draws a frame now and then instead of at the
      // display's rate: the game has the GPU (`world.maxFrameRate`, live).
      viewport.world.maxFrameRate = state.play === 'playing' ? 2 : Number.POSITIVE_INFINITY
    }
    apply()
    return useEditorStore.subscribe(apply)
  }, [viewport])

  // What follows the level edited lives only while this view's document is the one edited: a model
  // edited beside the scene neither stops nor restarts the scene's effects, sounds and motions.
  const live = edited ? viewport : null
  // The level's particle effects, played live in the editor's viewport.
  useEffect(() => (live ? attachViewportEffects(live) : undefined), [live])
  // The models' animations, ticked live in the editor's viewport.
  useEffect(() => (live ? attachViewportAnimation(live) : undefined), [live])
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
  useEffect(() => {
    if (!viewport) return
    let applied = ''
    let sources: unknown[] | null = null
    let left = false
    const apply = async () => {
      const project = useProjectStore.getState().project
      const level = levelDocumentState(document)?.level ?? null
      // Each edit of the level or the project lands here: only a new settings object is read.
      const next = [project?.engine, level?.settings.engine]
      if (sources && sameOrder(sources, next)) return
      sources = next
      const settings = mergedSettings(project, level)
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
  }, [viewport, document])

  return { viewport, status, marquee }
}
