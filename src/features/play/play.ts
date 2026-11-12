import { dilate } from '@/runtime/gameApi'
import type { GameLogLevel } from '@/runtime/contract'
import type { RunningGame } from '@/runtime/game'
import { listeners } from '@/helpers/listeners'
import { settledWithin } from '@/helpers/settledWithin'
import { NO_HLOD_VIEW, useEditorStore, writeLog } from '@/stores/editor'
import { openDocument } from '@/features/shell/documents'
import { useLevelStore } from '@/stores/level'

/**
 * Play mode: the editor's state says a game runs (`useEditorStore.play`), `PlayOverlay` builds it
 * over the level viewport from the level as it is now (unsaved edits included) and hands it here,
 * where the actions find it.
 */

type Run = {
  started: number
  game: RunningGame | null
  ready: boolean
  /** Built and started, or failed to: nothing more will come of waiting. */
  settled: boolean
  /** The last errors of the run, newest last, for `play.state`. */
  errors: string[]
}

const ERRORS_KEPT = 20
const FAULTS_KEPT = 200

let run: Run | null = null
const settling = listeners()

export const isPlaying = () => useEditorStore.getState().play === 'playing'

/** Play, or on a paused game, its resume (ADS's `startOrResumePlay`). */
export function startPlay(): void {
  if (isPlaying()) return void pausePlay(false)
  if (!useLevelStore.getState().level) throw new Error('No scene is open; open one with level.open')
  run = { started: Date.now(), game: null, ready: false, settled: false, errors: [] }
  // The stage an eye forced is let go: the game draws by its own distances.
  useEditorStore.setState({ play: 'playing', faults: [], hlodView: NO_HLOD_VIEW })
  // The game runs in the level's tab: brought forward from an interface or a script.
  const { path, level } = useLevelStore.getState()
  if (path && level) openDocument('level', path, level.name)
}

/** Back to editing; the overlay unmounts and disposes the game. */
export function stopPlay(): void {
  if (!isPlaying()) return
  useEditorStore.setState({ play: 'editing', playPaused: false, faults: [] })
  run = null
  settling.emit()
}

/** Pauses or resumes the running game; whether there was one to. */
export function pausePlay(paused: boolean): boolean {
  const game = run?.game
  if (!game) return false
  game.paused = paused
  return true
}

/** Sets the running game's time dilation; whether there was a game to. */
export function dilatePlay(dilation: number): boolean {
  const game = run?.game
  if (!game) return false
  dilate(game.world, dilation)
  return true
}

/** The game paused or resumed, by the editor or by a script: the bar and the actions follow. */
export function gamePaused(paused: boolean): void {
  useEditorStore.setState({ playPaused: paused })
}

/** The game's log lines in the Output Log: what scripts say, and what went wrong in them. */
export function gameLog(level: GameLogLevel, text: string): void {
  writeLog(level, 'game', text)
  if (level !== 'error' || !run) return
  run.errors = [...run.errors.slice(-(ERRORS_KEPT - 1)), text]
  // Its own ring, longer than `errors`: the snap bar names the FIRST ones, the cause before
  // what it caused, and a system throwing every step would push the cause out of twenty.
  useEditorStore.setState(state => ({ faults: [...state.faults, text].slice(-FAULTS_KEPT) }))
}

export function attachGame(game: RunningGame): void {
  if (run) run.game = game
}

/** The game is built and its scripts started, or it failed to: whoever waits may look now. */
export function gameSettled(ready: boolean): void {
  if (run) Object.assign(run, { ready, settled: true })
  settling.emit()
}

export function detachGame(game: RunningGame): void {
  if (run?.game === game) run.game = null
}

export const runningGame = (): RunningGame | null => run?.game ?? null

/** Resolves once the game is ready (or failed, or play stopped), or after `ms`. */
export async function untilSettled(ms: number): Promise<void> {
  await settledWithin(
    ms,
    settling.on,
    () => (!run || run.settled ? true : undefined),
    () => true,
  )
}

export function playState() {
  return {
    playing: isPlaying(),
    paused: run?.game?.paused ?? false,
    timeDilation: run?.game?.world.clock.timeDilation ?? 1,
    ready: run?.ready ?? false,
    elapsed: run ? Math.round((Date.now() - run.started) / 100) / 10 : 0,
    gameTime: Math.round((run?.game?.time ?? 0) * 10) / 10,
    errors: run?.errors ?? [],
  }
}
