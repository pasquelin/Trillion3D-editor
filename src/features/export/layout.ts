/**
 * How an exported game folder is laid out. Shared by the export (which writes it) and the player
 * (`runtime/player.ts`, which reads it): pure, no editor import, since it ships in the player.
 *
 *   index.html        the page: canvas, HUD overlay, loader
 *   engine/           the Trillion3D engine, as the editor loads it
 *   player/player.js  the game runtime (`pnpm player:build`)
 *   game/project.json, game/Scenes/…   the manifest, the project's files, scripts left out
 *   game/scripts/Scripts/X.js   each script, compiled
 *   game/scenes.json  the scenes (`.scene.json`) `game.loadScene` finds and a visit resumes on
 *   game/gui.json     the interfaces (`.ui.json`) the game holds, which `game.ui.open` finds
 *   game/controls.json  the control maps (`.input.json`) the game reads its named actions from
 *   game/sequences.json  the sequences (`.seq.json`) `game.sequence` and the Sequence Players find
 *   game/tables.json  the data tables (`.table.json`) `game.data.table` finds
 *   game/data.json    the plain JSON files of the `data` role `game.data.json` finds
 *   fonts/           the faces an interface is set in (`public/fonts/`)
 */

export const ENGINE_DIR = 'engine'
export const PLAYER_DIR = 'player'
export const GAME_DIR = 'game'
/**
 * The project's manifest in the game, under `game/`: undotted, where the project's own is
 * `.project.json`, because static hosts refuse to serve a dotted file.
 */
export const GAME_MANIFEST = 'project.json'
/**
 * The documents a game finds by asset kind, each kind's listed under `game/` as project paths: the
 * scenes `game.loadScene` finds, the interfaces `game.ui.open` finds, the control maps it reads its
 * named actions from, the Level Sequences `game.sequence` and the Sequence Players find, what
 * `game.data` reads.
 */
export const DOCUMENT_INDEXES = {
  level: 'scenes.json',
  gui: 'gui.json',
  inputMap: 'controls.json',
  levelSequence: 'sequences.json',
  dataTable: 'tables.json',
  data: 'data.json',
}
/** Every runtime folder lists its files here (`scripts/build-engine.ts`, `build-player.ts`). */
export const FILE_LIST = 'files.json'
/**
 * Beside the engine (`scripts/build-engine.ts`), the files of its build only modules ask, each
 * with the modules that ask it: what the export leaves out of a project's game. No game reads it.
 */
export const MODULE_FILE_LIST = 'modules.json'

/** Where a project script's compiled module lives, under `game/`. */
export const scriptModulePath = (projectPath: string) =>
  `scripts/${projectPath.replace(/\.(ts|js)$/i, '')}.js`

/** The ids `index.html` gives the player. */
export const PAGE = {
  canvas: 't3d-canvas',
  overlay: 't3d-hud',
  loader: 't3d-loader',
  message: 't3d-message',
}

/** A project path as a URL path: every segment escaped, the separators kept. */
export const urlPath = (path: string) => path.split('/').map(encodeURIComponent).join('/')
