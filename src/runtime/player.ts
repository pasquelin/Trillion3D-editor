/**
 * An exported game's entry (`player/player.js`, `pnpm player:build`): reads the project and its
 * start level from `game/`, loads the engine from `engine/`, and runs the level with the same
 * runtime as the editor's play mode. No editor code ships here: only `runtime/`, the models and
 * the export's layout.
 */
import { loadEngine } from '@/engine/loadEngine'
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
import { orElse } from '@shared/promises'
import { Project } from '@/model/project'
import { fetchedDocument } from './assetRead'
import type { AssetSource, DocumentSource } from './build'
import type { GameLogLevel, ScriptModule, ScriptSource } from './contract'
import { createGame } from './game'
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

/** A file of `game/`, read as its loader takes it: JSON parsed. */
const readGame = (path: string) => fetchedDocument(gameUrl(path), `${GAME_DIR}/${path}`)

async function readLevel(path: string): Promise<Level> {
  const parsed = parseLevel(await readGame(path))
  if (!parsed.ok) throw new Error(`${path} is not a valid scene: ${parsed.error}`)
  return parsed.level
}

async function hasWebGpu(): Promise<boolean> {
  if (!('gpu' in navigator) || !navigator.gpu) return false
  try {
    return (await navigator.gpu.requestAdapter()) !== null
  } catch (error) {
    console.warn('[trillion3d] no WebGPU adapter', error)
    return false
  }
}

const scripts: ScriptSource = {
  async load(path) {
    const loaded: unknown = await import(/* @vite-ignore */ gameUrl(scriptModulePath(path)))
    // A compiled script module: its default export is what `defineScript` returned.
    return loaded as ScriptModule
  },
}

const assets: AssetSource = { url: async path => gameUrl(path), read: readGame }

/**
 * The documents of a kind the export listed. A game exported before that kind lists none: no
 * interface, no sequence, ADS's built-in control maps.
 */
const listedDocuments = (index: string): DocumentSource => ({
  async list() {
    const listed = await orElse(readGame(index), [])
    return Array.isArray(listed) ? listed.filter(path => typeof path === 'string') : []
  },
  read: readGame,
})

const LOG: Record<GameLogLevel, (...values: unknown[]) => void> = {
  info: console.info,
  warning: console.warn,
  error: console.error,
}

async function play() {
  if (location.protocol === 'file:') return fail(words.fileProtocolTitle, words.fileProtocol)
  say(words.loading)
  if (!(await hasWebGpu())) return fail(words.noWebGpuTitle, words.noWebGpu)

  const project = Project.parse(await readGame(GAME_MANIFEST))
  document.title = project.name
  const [level, engine] = await Promise.all([
    readLevel(project.startLevel),
    loadEngine(new URL(`${ENGINE_DIR}/engine.js`, ROOT).href),
  ])
  // Compiled scripts read `@game` from `globalThis` (`runtime/compile.ts` rewrites the import).
  installGameModule()

  say(words.starting)
  const game = createGame({
    engine,
    canvas: element(PAGE.canvas, HTMLCanvasElement),
    overlay: element(PAGE.overlay, HTMLDivElement),
    level,
    assets,
    scripts,
    log: (kind, text) => LOG[kind](`[game] ${text}`),
    reloadLevel: () => readLevel(project.startLevel),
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
