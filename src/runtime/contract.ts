import type { ScriptDefinition } from '@game'
import type { Engine } from '@/engine/loadEngine'
import type { Level } from '@/model/level'
import type { Project } from '@/model/project'
import type { AssetSource, DocumentSource } from './build'

/**
 * The game runtime's contract: what the editor's play mode and every exported game hand it, and
 * what it hands back. `runtime/game.ts` implements `createGame`; `features/play` (in the editor)
 * and `runtime/player.ts` (in an exported game) call it. Nothing here imports React or the editor.
 */

/** A compiled script module: its default export is what `defineScript` returned. */
export type ScriptModule = { default?: ScriptDefinition }

/** Where scripts come from: the project's `.ts` compiled on the fly in the editor, the exported
 *  game's precompiled `.js` files in a build. Paths are project paths (`Scripts/X.ts`). */
export type ScriptSource = {
  load(path: string): Promise<ScriptModule>
}

export type GameLogLevel = 'info' | 'warning' | 'error'

export type GameOptions = {
  engine: Engine
  canvas: HTMLCanvasElement
  /** The element the HUD texts and messages are drawn into, laid over the canvas. */
  overlay: HTMLElement
  level: Level
  assets: AssetSource
  scripts: ScriptSource
  log(level: GameLogLevel, text: string): void
  /** Reads a level again from its file, for `game.restart()`. Absent: the level given is reused. */
  reloadLevel?(): Promise<Level>
  /** The project's manifest, whole: the game takes what it applies of it (`gameSettings`). A
   *  caller that picked fields once shipped exported games without Project Settings › Engine. */
  project: Project
  /** The game's interfaces (`.ui.json`). Absent: `game.ui.open` finds none. */
  guis?: DocumentSource
  /** The project's control maps (`Controls/*.input.json`). Absent, or for a context none
   *  declares: the character, vehicle and flight maps ADS ships. */
  controls?: DocumentSource
  /** Where the interfaces' embedded faces are served (`fonts/`). */
  fonts?: string
  /** The game's Level Sequences (`.otio`). Absent: `game.sequence` finds none. */
  sequences?: DocumentSource
  /** The game's data tables (`.table.json`). Absent: `game.data.table` finds none. */
  dataTables?: DocumentSource
  /** The plain JSON files of its `data` role. Absent: `game.data.json` finds none. */
  dataFiles?: DocumentSource
  /** Told each time the game pauses or resumes, whoever asked: a script, the host. */
  onPause?(paused: boolean): void
}

export type GameHandle = {
  /** Settles once the level is built and the scripts started. */
  ready: Promise<void>
  restart(): Promise<void>
  /** Stops the scripts and the loop and releases the world. */
  dispose(): void
}
