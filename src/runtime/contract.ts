import type { ScriptDefinition } from '@game'
import type { SettingsSchema } from '@/engine/engineSchema'
import type { Engine } from '@/engine/loadEngine'
import type { ProjectModules } from '@/engine/projectModules'
import type { Level } from '@/model/level'
import type { Project } from '@/model/project'
import type { AssetSource, DocumentSource } from './build'
import type { StoredSave } from './gameSave'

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
  /**
   * `false` where the page says the game's loading itself: the editor's Play
   * (`usePlayGame.ts`). Left out, the engine's loading indicator shows over the canvas
   * (`WorldOptions.loadingIndicator`), as the exported player's page, which has no other, wants.
   */
  loadingIndicator?: false
  /** The element the HUD texts and messages are drawn into, laid over the canvas. */
  overlay: HTMLElement
  /** The scene the game starts on. */
  level: Level
  /** Its project path, which `game.restart()` reads again. Absent: restarted as it was given. */
  levelPath?: string
  /** The label of the Player Start it begins at, over the one it names: a visit resumed. */
  start?: string
  /** Every scene of the game, which `game.loadScene` finds by name or path. */
  scenes: SceneSource
  assets: AssetSource
  scripts: ScriptSource
  log(level: GameLogLevel, text: string): void
  /**
   * `game.saved` as the page's storage holds it (`readGameSave` of `gameSaveKey`), read once by
   * the caller: the editor's Play and the exported game each their own. Absent: for as long as
   * the game runs.
   */
  save?: StoredSave
  /**
   * The exported game's: it keeps the scene the player is in with `game.saved`, which the next
   * visit begins on (`savedSceneOf`, read by `player.ts`). The editor's Play keeps none: it
   * always begins on the scene being edited.
   */
  resume?: boolean
  /**
   * The engine's settings surface, read when a scene the game changes to sets the engine otherwise
   * than the running one: its settings are written on the running world (`applyEngineSettings`).
   */
  engineSchema(): Promise<SettingsSchema>
  /** The project's manifest, whole: the game takes what it applies of it (`gameSettings`). A
   *  caller that picked fields once shipped exported games without Project Settings › Engine. */
  project: Project
  /**
   * The project's word on the modules as it stands, read as each scene is entered — its landscape
   * built or not (`playedLevel`): the editor's open project's (`projectModules`), which a switch
   * during Play changes. Absent, the project's own (`project.modules`), the exported game's.
   */
  modules?: () => ProjectModules
  /** The game's interfaces (`.ui.json`). Absent: `game.ui.open` finds none. */
  guis?: DocumentSource
  /** The project's control maps (`Controls/*.input.json`). Absent, or for a context none
   *  declares: the character, vehicle and flight maps ADS ships. */
  controls?: DocumentSource
  /** Where the interfaces' embedded faces are served (`fonts/`). */
  fonts?: string
  /** The game's Level Sequences (`.seq.json`). Absent: `game.sequence` finds none. */
  sequences?: DocumentSource
  /** The game's data tables (`.table.json`). Absent: `game.data.table` finds none. */
  dataTables?: DocumentSource
  /** The plain JSON files of its `data` role. Absent: `game.data.json` finds none. */
  dataFiles?: DocumentSource
  /** Told each time the game pauses or resumes, whoever asked: a script, the host. */
  onPause?(paused: boolean): void
}

/** The scenes of a game, listed by project path as any document, each read as a level. */
export type SceneSource = Omit<DocumentSource, 'read'> & { read(path: string): Promise<Level> }

export type GameHandle = {
  /** Settles once the level is built and the scripts started. */
  ready: Promise<void>
  restart(): Promise<void>
  /** Stops the scripts and the loop and releases the world. */
  dispose(): void
}
