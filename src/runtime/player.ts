/**
 * An exported game's entry (`player/player.js`, `pnpm player:build`): reads the project and its
 * start level from `game/`, loads the engine from `engine/`, and runs the level with the same
 * runtime as the editor's play mode. No editor code ships here: only `runtime/`, the models and
 * the export's layout.
 */
import { loadEngine } from '@/engine/loadEngine'
import { webGpuRefusal } from '@/engine/webGpuRefusal'
import { ENGINE_SCHEMA_PATH, SettingsSchema } from '@/engine/engineSchema'
import {
  DOCUMENT_INDEXES,
  ENGINE_DIR,
  GAME_DIR,
  GAME_MANIFEST,
  PAGE,
  scriptModulePath,
  urlPath,
} from '@/features/export/layout'
import ar from '@/i18n/ar/export.json'
import de from '@/i18n/de/export.json'
import en from '@/i18n/en/export.json'
import es from '@/i18n/es/export.json'
import fr from '@/i18n/fr/export.json'
import hi from '@/i18n/hi/export.json'
import id from '@/i18n/id/export.json'
import it from '@/i18n/it/export.json'
import ja from '@/i18n/ja/export.json'
import ko from '@/i18n/ko/export.json'
import pt from '@/i18n/pt/export.json'
import ru from '@/i18n/ru/export.json'
import tr from '@/i18n/tr/export.json'
import vi from '@/i18n/vi/export.json'
import zh from '@/i18n/zh/export.json'
import { parseLevel, type Level } from '@/model/level'
import { FONTS_DIR } from '@shared/domain/font'
import { messageOf } from '@shared/guards'
import { LANGUAGES, preferredLanguage, type Language } from '@shared/i18n/languages'
import { keptOnce, orElse } from '@shared/promises'
import { Project } from '@/model/project'
import { fetchedDocument } from './assetRead'
import type { AssetSource, DocumentSource } from './build'
import type { GameLogLevel, SceneSource, ScriptModule, ScriptSource } from './contract'
import { createGame } from './game'
import { gameSaveKey, readGameSave, savedSceneOf, type SavedScene } from './gameSave'
import { installGameModule } from './scripting'

/** The loader's words, in the visitor's language — the same fifteen as the editor's. */
const PLAYER_WORDS: Record<Language, typeof fr.export.player> = {
  ar: ar.export.player,
  de: de.export.player,
  en: en.export.player,
  es: es.export.player,
  fr: fr.export.player,
  hi: hi.export.player,
  id: id.export.player,
  it: it.export.player,
  ja: ja.export.player,
  ko: ko.export.player,
  pt: pt.export.player,
  ru: ru.export.player,
  tr: tr.export.player,
  vi: vi.export.player,
  zh: zh.export.player,
}
const spoken = preferredLanguage(
  navigator.languages.length > 0 ? navigator.languages : [navigator.language],
)
const words = PLAYER_WORDS[spoken]
document.documentElement.lang = spoken
document.documentElement.dir = LANGUAGES.find(one => one.code === spoken)?.direction ?? 'ltr'

/** The game's folder: `player.js` sits in `player/`, one level below it. */
const ROOT = new URL('../', import.meta.url)
const gameUrl = (path: string) => new URL(`${GAME_DIR}/${urlPath(path)}`, ROOT).href

function element<T extends HTMLElement>(id: string, kind: { new (): T }): T {
  const found = document.getElementById(id)
  if (found instanceof kind) return found
  const made = new kind()
  made.id = id
  document.body.append(made)
  return made
}

const say = (text: string) => {
  element(PAGE.message, HTMLParagraphElement).textContent = text
}

function fail(title: string, text: string) {
  const loader = element(PAGE.loader, HTMLDivElement)
  loader.classList.add('error')
  loader.classList.remove('done')
  const heading = loader.querySelector('h1')
  if (heading) heading.textContent = title
  say(text)
}

/** A file of `game/` at its project path, read as its loader takes it: JSON parsed, a document
 *  under the names its kind holds now (`documentOfText`), as the editor reads it. */
const readGame = (path: string) => fetchedDocument(gameUrl(path), path, `${GAME_DIR}/${path}`)

async function readLevel(path: string): Promise<Level> {
  const parsed = parseLevel(await readGame(path))
  if (!parsed.ok) throw new Error(`${path} is not a valid scene: ${parsed.error}`)
  return parsed.level
}

const scripts: ScriptSource = {
  async load(path) {
    const loaded: unknown = await import(/* @vite-ignore */ gameUrl(scriptModulePath(path)))
    // A compiled script module: its default export is what `defineScript` returned.
    return loaded as ScriptModule
  },
}

const assets: AssetSource = { url: async path => gameUrl(path), read: readGame }

/** The project paths an index of the export lists. */
const pathsIn = (listed: unknown): string[] =>
  Array.isArray(listed) ? listed.filter(path => typeof path === 'string') : []

/**
 * The documents of a kind the export listed. A game exported before that kind lists none: no
 * interface, no sequence, ADS's built-in control maps.
 */
const listedDocuments = (index: string): DocumentSource => ({
  async list() {
    return pathsIn(await orElse(readGame(index), []))
  },
  read: readGame,
})

const LOG: Record<GameLogLevel, (...values: unknown[]) => void> = {
  info: console.info,
  warning: console.warn,
  error: console.error,
}

/** The game's scenes, as the export listed them. */
const sceneIndex = keptOnce(async () => pathsIn(await readGame(DOCUMENT_INDEXES.level)))

/** A game exported before lists none: it finds no scene but the one it starts on. */
const scenes: SceneSource = { list: () => orElse(sceneIndex(), []), read: readLevel }

/**
 * What the game writes a scene's engine settings by, read from the schema the export ships beside
 * the engine when a scene changes: checked, so a file cut short or of another kind refuses, and
 * the game keeps the settings it has.
 */
const engineSchema = keptOnce(async () =>
  SettingsSchema.parse(
    await fetchedDocument(new URL(ENGINE_SCHEMA_PATH, ROOT).href, ENGINE_SCHEMA_PATH),
  ),
)

/**
 * The scene a visit begins on: the one the last visit was in (`savedSceneOf`), entered by the
 * start it came in by, while the game still holds it; else the project's start scene. The start
 * scene is read once either way.
 */
async function firstScene(
  project: Project,
  saved: SavedScene | null,
): Promise<{ level: Level; path: string; start?: string }> {
  if (saved && saved.path !== project.startLevel) {
    const [listed, level] = await Promise.all([scenes.list(), orElse(readLevel(saved.path), null)])
    if (level && listed.includes(saved.path)) return { ...saved, level }
  }
  const start = saved?.path === project.startLevel ? saved.start : undefined
  return {
    level: await readLevel(project.startLevel),
    path: project.startLevel,
    ...(start && { start }),
  }
}

/** The game's manifest, its save and the scene the visit begins on. */
async function readStart() {
  // Under the names it holds now, as the editor read it: the export carries it as it was saved.
  const project = Project.parse(await readGame(GAME_MANIFEST))
  // Read once: the scene the visit begins on comes from it, and the game's save starts from it.
  const save = readGameSave(gameSaveKey(project.id, 'game'))
  // The world is made with the settings of the scene the visit begins on.
  return { project, save, first: await firstScene(project, savedSceneOf(save)) }
}

async function play() {
  if (location.protocol === 'file:') return fail(words.fileProtocolTitle, words.fileProtocol)
  say(words.loading)
  // The engine says whether it can draw here, loaded while the game's files are read; its answer
  // is looked at first, so a game file that cannot be read never hides that WebGPU is missing.
  const engineUrl = new URL(`${ENGINE_DIR}/engine.js`, ROOT).href
  const reading = readStart()
  // Handled here so it is no unhandled rejection while the engine answers; awaited below.
  void reading.catch(() => undefined)
  const refusal = await webGpuRefusal(engineUrl)
  if (refusal) {
    console.warn('[trillion3d] no WebGPU:', refusal)
    return fail(words.noWebGpuTitle, words.noWebGpu)
  }
  const { project, save, first } = await reading
  document.title = project.name
  const engine = await loadEngine(engineUrl)
  // Compiled scripts read `@game` from `globalThis` (`runtime/compile.ts` rewrites the import).
  installGameModule()

  say(words.starting)
  const game = createGame({
    engine,
    canvas: element(PAGE.canvas, HTMLCanvasElement),
    overlay: element(PAGE.overlay, HTMLDivElement),
    level: first.level,
    levelPath: first.path,
    ...(first.start && { start: first.start }),
    scenes,
    // A new visit goes on where the last one was (`gameSave.ts`).
    resume: true,
    save,
    engineSchema,
    assets,
    scripts,
    log: (kind, text) => LOG[kind](`[game] ${text}`),
    guis: listedDocuments(DOCUMENT_INDEXES.gui),
    controls: listedDocuments(DOCUMENT_INDEXES.inputMap),
    sequences: listedDocuments(DOCUMENT_INDEXES.levelSequence),
    dataTables: listedDocuments(DOCUMENT_INDEXES.dataTable),
    dataFiles: listedDocuments(DOCUMENT_INDEXES.data),
    project,
    fonts: new URL(`${FONTS_DIR}/`, ROOT).href,
  })
  // A hidden tab draws no frame but would go on sounding: it pauses the game until shown again,
  // unless the game was paused already, by a script's pause menu.
  let pausedByHiding = false
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !game.paused) {
      pausedByHiding = true
      game.paused = true
    } else if (!document.hidden && pausedByHiding) {
      pausedByHiding = false
      game.paused = false
    }
  })
  await game.ready
  element(PAGE.loader, HTMLDivElement).classList.add('done')
  element(PAGE.canvas, HTMLCanvasElement).focus()
}

try {
  await play()
} catch (error) {
  console.error('[trillion3d] the game could not start', error)
  fail(words.failed, messageOf(error))
}
