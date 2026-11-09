import { useEffect, useRef, useState, type RefObject } from 'react'
import { sameOrder } from '@shared/collections'
import { act } from '@/core/actions/registry'
import { loadEngine } from '@/engine/loadEngine'
import type { ScreenBox } from '@/engine/marqueeSelection'
import { createViewport, type Viewport } from '@/engine/viewport'
import { onSkyChange } from '@/features/skybox/onSkyChange'
import { setViewportStatus, type ViewportStatus } from '@/engine/viewportRegistry'
import { editLevel, selectActors, useLevelStore } from '@/stores/level'
import { duplicateActors, setTransforms } from '@/model/edits'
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
import { onFileChange, useProjectStore } from '@/stores/project'
import type { Level } from '@/model/level'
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

/**
 * Mounts the engine's viewport on a canvas and keeps it in step with the stores: the level and
 * selection flow in, picks and moves flow back out as edits.
 */
export function useViewport(canvas: RefObject<HTMLCanvasElement | null>): {
  viewport: Viewport | null
  status: ViewportStatus
  marquee: MarqueeSource
} {
  const [viewport, setViewport] = useState<Viewport | null>(null)
  const [status, setStatus] = useState<ViewportStatus>('starting')
  const [marquee] = useState(marqueeSource)
  const placed = useRef<string | null>(null)

  useEffect(() => {
    const target = canvas.current
    if (!target) return
    if (!('gpu' in navigator)) {
      setStatus('unsupported')
      setViewportStatus('unsupported')
      return
    }
    setViewportStatus('starting')
    let disposed = false
    let made: Viewport | null = null
    const start = async () => {
      try {
        const engine = await loadEngine()
        if (disposed) return
        made = createViewport(engine, target, editorAssets, {
          onPick: (id, additive) => selectActors(id ? [id] : [], additive ? 'toggle' : 'replace'),
          onMove: (moves, gesture) => editLevel(gesture, level => setTransforms(level, moves)),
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
        setViewportStatus('ready', made)
        setViewport(made)
        setStatus('ready')
      } catch (error) {
        writeLog('error', 'viewport', messageOf(error))
        setStatus('failed')
        setViewportStatus('failed')
      }
    }
    void start()
    return () => {
      disposed = true
      setViewportStatus('closed')
      made?.dispose()
    }
  }, [canvas])

  useEffect(() => {
    if (!viewport) return
    let synced: { level: Level; selection: readonly string[] } | null = null
    const sync = () => {
      const { level, selection, path } = useLevelStore.getState()
      if (!level) return
      // The store also holds the padlocks and the history: the view follows the level alone.
      if (synced?.level === level && synced.selection === selection && path === placed.current)
        return
      synced = { level, selection }
      viewport.sync(level, selection)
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
        if (level.editorCamera)
          viewport.placeCamera(level.editorCamera.position, level.editorCamera.target)
        else viewport.frame([])
      }
    }
    sync()
    return useLevelStore.subscribe(sync)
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

  // The level's particle effects, played live in the editor's viewport.
  useEffect(() => (viewport ? attachViewportEffects(viewport) : undefined), [viewport])
  // The models' animations, ticked live in the editor's viewport.
  useEffect(() => (viewport ? attachViewportAnimation(viewport) : undefined), [viewport])
  // The selected sound's attenuation, and the scene's sounds while real-time audio is on.
  useEffect(() => (viewport ? attachViewportSounds(viewport) : undefined), [viewport])
  // The selected object's loading distance, a level circle at its height.
  useEffect(() => (viewport ? attachViewportLoading(viewport) : undefined), [viewport])
  // The scene's built HLOD, drawn in place of its model actors while none of them changed since.
  useEffect(() => {
    if (!viewport) return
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
  }, [viewport])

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
      const level = useLevelStore.getState().level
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
  }, [viewport])

  return { viewport, status, marquee }
}
