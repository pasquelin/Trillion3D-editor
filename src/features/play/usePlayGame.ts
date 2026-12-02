import { useEffect, useState, type RefObject } from 'react'
import { loadEngineSchema } from '@/engine/engineSchema'
import { loadEngine } from '@/engine/loadEngine'
import { projectScriptSource } from '@/features/code/projectScripts'
import { followEngineStats, watchFrames } from '@/engine/frameReadout'
import { followProjectModules, projectModules } from '@/engine/openProjectModules'
import { readyOrFault } from '@/engine/worldFaults'
import { readLevelFile } from '@/project/levelFiles'
import type { RunningGame } from '@/runtime/game'
import { gameSaveKey, readGameSave } from '@/runtime/gameSave'
import { EDITOR_FONTS } from '@shared/domain/font'
import { messageOf } from '@shared/guards'
import { writeLog } from '@/stores/editor'
import { scenePathOf, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { editorAssets } from '@/vfs/projectUrls'
import { attachGame, detachGame, gameLog, gamePaused, gameSettled, stopPlay } from './play'
import { projectDataFiles, projectDocuments } from './projectDocuments'

export type PlayPhase = 'starting' | 'running' | 'failed'

/** A pointer lock let go this recently was let go by that Escape: the same key does not also stop. */
const UNLOCK_GRACE = 300

/** The game of play mode on `canvas`, its HUD in `overlay`, for as long as the component lives. */
export function usePlayGame(
  canvas: RefObject<HTMLCanvasElement | null>,
  overlay: RefObject<HTMLDivElement | null>,
) {
  const [phase, setPhase] = useState<PlayPhase>('starting')
  const [locked, setLocked] = useState(false)

  useEffect(() => {
    const surface = canvas.current
    const hud = overlay.current
    const level = useLevelStore.getState().level
    const edited = scenePathOf(useLevelStore.getState())
    const project = useProjectStore.getState().project
    if (!surface || !hud || !level || !project) return
    let game: RunningGame | null = null
    let cancelled = false
    // The Play button kept the focus: Space would press it again instead of jumping.
    surface.focus()

    let stopFollowing = () => {}
    const start = async () => {
      try {
        // The game's runtime comes with the first Play, beside the engine, not at start-up.
        // A lens put on air is the film camera's, which the game awaits at each scene (`game.ts`).
        const [engine, { createGame }] = await Promise.all([loadEngine(), import('@/runtime/game')])
        if (cancelled) return
        game = createGame({
          engine,
          canvas: surface,
          overlay: hud,
          level: structuredClone(level),
          ...(edited && { levelPath: edited }),
          // The scene being edited as Play found it, unsaved edits included; the others as saved.
          // The editor keeps its scene open: only the game goes to another.
          scenes: {
            list: () => projectDocuments('level').list(),
            read: async path => (path === edited ? structuredClone(level) : readLevelFile(path)),
          },
          save: readGameSave(gameSaveKey(project.id, 'play')),
          engineSchema: loadEngineSchema,
          assets: editorAssets,
          scripts: projectScriptSource,
          log: gameLog,
          // The editor says its Play starting (`PlayOverlay`): the engine's indicator is a page's.
          loadingIndicator: false,
          project,
          // A module switched during Play: the next scene entered is built by the word then.
          modules: projectModules,
          guis: projectDocuments('gui'),
          controls: projectDocuments('inputMap'),
          sequences: projectDocuments('levelSequence'),
          dataTables: projectDocuments('dataTable'),
          dataFiles: projectDataFiles(),
          fonts: EDITOR_FONTS,
          onPause: gamePaused,
        })
        attachGame(game)
        const stopWatching = watchFrames(game.world, engine)
        // A module switched on or off in Edit › Modules while the game plays: the game was made on
        // `project`'s word.
        const stopModules = followProjectModules(game.world, { applied: project.modules })
        const stats = followEngineStats(game.world)
        // A vehicle or a ragdoll edited in Details while the game plays takes the change in place.
        const running = game
        const stopTuning = useLevelStore.subscribe((state, before) => {
          const actors = state.level?.actors
          if (actors && actors !== before.level?.actors && scenePathOf(state) === edited)
            running.tune(actors)
        })
        // A fault that stops its world's loading: the game's `ready` waits while it stands, and no
        // engine indicator says it over the canvas — Play has failed, its fault in the Output Log
        // already (`sayWorldFaults`, `game.ts`).
        const started = readyOrFault(game.world, game.ready)
        stopFollowing = () => {
          stopWatching()
          stopModules()
          stats.stop()
          stopTuning()
          started.stop()
        }
        const outcome = await started.outcome
        if (cancelled) return
        if (outcome === 'fault') {
          setPhase('failed')
          gameSettled(false)
          return
        }
        setPhase('running')
        gameSettled(true)
      } catch (error) {
        writeLog('error', 'play', `The game could not start: ${messageOf(error)}`)
        if (!cancelled) setPhase('failed')
        gameSettled(false)
      }
    }
    void start()
    return () => {
      cancelled = true
      stopFollowing()
      if (!game) return
      detachGame(game)
      game.dispose()
    }
  }, [canvas, overlay])

  useEffect(() => {
    const owner = canvas.current?.ownerDocument ?? document
    let unlockedAt = 0
    const onLock = () => {
      const now = owner.pointerLockElement === canvas.current
      if (!now) unlockedAt = performance.now()
      setLocked(now)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || owner.pointerLockElement) return
      if (performance.now() - unlockedAt < UNLOCK_GRACE && !event.shiftKey) return
      event.preventDefault()
      stopPlay()
    }
    owner.addEventListener('pointerlockchange', onLock)
    owner.addEventListener('keydown', onKey)
    return () => {
      owner.removeEventListener('pointerlockchange', onLock)
      owner.removeEventListener('keydown', onKey)
    }
  }, [canvas])

  return { phase, locked }
}
