import { EMBEDDED_FONTS, FONTS_DIR } from '@shared/domain/font'
import { inBatches } from '@shared/collections'
import { messageOf } from '@shared/guards'
import { ENGINE_SCHEMA_PATH, loadEngineSchema } from '@/engine/engineSchema'
import { editorUrl, servedFolder } from '@/engine/loadEngine'
import type { ProjectModules } from '@/engine/projectModules'
import { listEntries } from '@/features/content/fileOps'
import { namedDocument } from '@/model/documentNames'
import {
  LEGACY_PROJECT_FILE,
  PROJECT_FILE,
  Project,
  isScriptPath,
  manifestPathIn,
} from '@/model/project'
import { fetchBytes, fetchedDocument } from '@/runtime/assetRead'
import { compileScript } from '@/runtime/compile'
import { formatCompileErrors } from '@/runtime/compileErrors'
import { isGameDataFile } from '@/runtime/gameData'
import { i18n } from '@/i18n/i18n'
import { writeLog } from '@/stores/editor'
import { projectFs, useProjectStore } from '@/stores/project'
import { decoder, encoder } from '@/vfs/types'
import { engineFilesOf, ModuleFiles } from './engineFiles'
import {
  DOCUMENT_INDEXES,
  ENGINE_DIR,
  GAME_DIR,
  GAME_MANIFEST,
  MODULE_FILE_LIST,
  PLAYER_DIR,
  scriptModulePath,
} from './layout'
import { HEADERS_FILE, SERVE_JSON, indexHtml, readme } from './page'
import { libraryClipsFor } from '@/features/character/exportClips'

/**
 * The files of a playable web game, built from the open project: the page, the engine and the
 * player as this editor serves them, the project's content, and every script compiled. A script
 * that does not compile stops the export, with its file and line.
 */

export type GameBuild = {
  files: Map<string, Uint8Array>
  scripts: string[]
  content: number
  runtime: number
  /** What the export's answer says of how the game was built, for an agent: none, mostly. */
  notes: string[]
}

const FETCH_AT_ONCE = 8

/** Why a runtime folder of the editor could not be read, and the build that writes it. */
const unbuilt = (build: string) => (error: unknown) => {
  throw new Error(
    `${messageOf(error)}: run \`${build}\` (\`pnpm dev\` runs it), then export again.`,
  )
}

/**
 * A runtime folder of the editor (`engine/`, `player/`), read from its `files.json`: the files
 * `kept` keeps of it, every one by default.
 */
async function runtimeFolder(
  dir: string,
  build: string,
  kept: (names: string[]) => string[] = names => names,
): Promise<Map<string, Uint8Array>> {
  const listed = await servedFolder(dir).catch(unbuilt(build))
  // Source maps stay home: they weigh more than the code and only a debugger reads them.
  const names = kept(listed).filter(name => !name.endsWith('.map'))
  const bytes = await inBatches(names, FETCH_AT_ONCE, name =>
    fetchBytes(editorUrl(`${dir}/${name}`)),
  )
  return new Map(names.map((name, index): [string, Uint8Array] => [`${dir}/${name}`, bytes[index]]))
}

/** The faces interfaces are set in, and their licences, as the editor serves them. */
async function uiFonts(): Promise<Map<string, Uint8Array>> {
  const names = [...EMBEDDED_FONTS.map(font => font.file), ...FONT_LICENCES]
  const bytes = await Promise.all(names.map(name => fetchBytes(editorUrl(`${FONTS_DIR}/${name}`))))
  return new Map(
    names.map((name, index) => [`${FONTS_DIR}/${name}`, bytes[index] ?? new Uint8Array()]),
  )
}

const FONT_LICENCES = ['Lato-OFL.txt', 'IBMPlex-OFL.txt']

/** Where the engine's build lists the files only modules ask. */
const MODULE_FILES_PATH = `${ENGINE_DIR}/${MODULE_FILE_LIST}`

/**
 * The files only modules ask, as the engine's build lists them. A list that cannot be read — an
 * engine built before it was written, which a dev server answers with its page — lists none, and
 * says why (`unread`): the game carries the whole engine, which runs as well, only heavier.
 */
async function moduleFilesOf(): Promise<{ listed: ModuleFiles; unread: string | null }> {
  try {
    const document = await fetchedDocument(editorUrl(MODULE_FILES_PATH), MODULE_FILES_PATH)
    return { listed: ModuleFiles.parse(document), unread: null }
  } catch (error) {
    return { listed: {}, unread: messageOf(error) }
  }
}

/**
 * The engine's folder a game carries, the files only the modules `modulesOff` switches off ask
 * left home — none of them is ever asked —, and why the list of those could not be read, if so.
 */
async function engineFolder(
  modulesOff: ProjectModules,
): Promise<{ folder: Map<string, Uint8Array>; unread: string | null }> {
  const [{ listed, unread }, { modules }] = await Promise.all([moduleFilesOf(), loadEngineSchema()])
  const folder = await runtimeFolder(ENGINE_DIR, 'pnpm engine:build', names =>
    engineFilesOf(names, listed, modulesOff, modules),
  )
  return { folder, unread }
}

/** What the game reads of its manifest to know its modules (`player.ts` parses it whole). */
const ManifestModules = Project.pick({ modules: true })

/** The modules the manifest at `path`, `bytes`, switches off, as the game will read them. */
function modulesOfManifest(path: string, bytes: Uint8Array): ProjectModules {
  try {
    // Under the names it holds now, as the game reads it (`player.ts`): a module switched off under
    // its earlier name leaves its files home too.
    return ManifestModules.parse(namedDocument(path, JSON.parse(decoder.decode(bytes)))).modules
  } catch (error) {
    const why = messageOf(error)
    throw new Error(`The game was not exported: its manifest ${path} cannot be read: ${why}`)
  }
}

export async function buildGame(): Promise<GameBuild> {
  const fs = projectFs()
  const project = useProjectStore.getState().project
  if (!project) throw new Error('No project is open')

  // The manifest read once, first: the game carries these very bytes, and the engine's files it
  // carries follow the modules they switch off — a switch made while the export runs (an agent,
  // Edit › Modules) changes neither, so the two always agree.
  const manifestPath = (await manifestPathIn(fs)) ?? PROJECT_FILE
  const manifest = await fs.read(manifestPath)
  const modulesOff = modulesOfManifest(manifestPath, manifest)

  const files = new Map<string, Uint8Array>()
  // Every read started at once, the engine's folder alone waiting for what says which of its files
  // stay home. One `Promise.all` holds them all from the start: the first refusal is the export's,
  // and one after it is no unhandled rejection.
  const [engine, player, fonts, schema] = await Promise.all([
    engineFolder(modulesOff),
    runtimeFolder(PLAYER_DIR, 'pnpm player:build'),
    uiFonts(),
    // What a scene changed to writes its engine settings by (`GameOptions.engineSchema`): the
    // engine's bundle lists its code, not its schema.
    fetchBytes(editorUrl(ENGINE_SCHEMA_PATH)),
  ])
  for (const [path, bytes] of [...engine.folder, ...player]) files.set(path, bytes)
  files.set(ENGINE_SCHEMA_PATH, schema)
  const runtime = files.size

  files.set(`${GAME_DIR}/${GAME_MANIFEST}`, manifest)
  const scripts: string[] = []
  const listed = new Map(
    Object.keys(DOCUMENT_INDEXES).map((kind): [string, string[]] => [kind, []]),
  )
  let content = 0
  const failures: string[] = []
  // Everything beside the manifest, the trash and the editor's own dotted files left out — an
  // older `project.json` the migration could not move too: the game has its own, above.
  const entries = (await listEntries(fs, '', { recursive: true })).filter(
    entry =>
      entry.kind === 'file' && entry.path !== LEGACY_PROJECT_FILE && !entry.path.endsWith('.d.ts'),
  )
  const read = await inBatches(entries, FETCH_AT_ONCE, entry => fs.read(entry.path))
  for (const [index, entry] of entries.entries()) {
    const bytes = read[index]
    if (!isScriptPath(entry.path)) {
      files.set(`${GAME_DIR}/${entry.path}`, bytes)
      // A plain JSON file anywhere else is some tool's, and no data of the game.
      if (entry.asset !== 'data' || isGameDataFile(entry.path, useProjectStore.getState().roles))
        listed.get(entry.asset)?.push(entry.path)
      content++
      continue
    }
    const compiled = compileScript(decoder.decode(bytes), entry.path)
    if (!compiled.ok) {
      failures.push(formatCompileErrors(entry.path, compiled.errors))
      continue
    }
    files.set(`${GAME_DIR}/${scriptModulePath(entry.path)}`, encoder.encode(compiled.code))
    scripts.push(entry.path)
  }
  if (failures.length)
    throw new Error(
      `The game was not exported: ${failures.length} script(s) do not compile.\n${failures.join('\n')}`,
    )

  for (const [kind, index] of Object.entries(DOCUMENT_INDEXES))
    files.set(`${GAME_DIR}/${index}`, encoder.encode(JSON.stringify(listed.get(kind) ?? [])))
  for (const [path, bytes] of fonts) files.set(path, bytes)
  // The animation library's clips a graph or a script names, which the game reads beside it.
  for (const [path, bytes] of await libraryClipsFor(files, GAME_DIR)) files.set(path, bytes)

  const language = document.documentElement.lang || 'en'
  files.set('index.html', encoder.encode(indexHtml(project.name, language)))
  files.set('README.txt', encoder.encode(readme(project.name, new Date())))
  files.set('serve.json', encoder.encode(SERVE_JSON))
  files.set('_headers', encoder.encode(HEADERS_FILE))
  const notes: string[] = []
  // Said once the game is built: a refused export carries no engine at all.
  if (engine.unread !== null) {
    writeLog('warning', 'export', i18n.t('export.engineWhole'))
    notes.push(
      `The engine's list of the files only modules ask (${MODULE_FILES_PATH}) could not be read (${engine.unread}): the game carries the whole engine, the files of the modules switched off included. pnpm engine:build writes the list.`,
    )
  }
  return { files, scripts, content, runtime, notes }
}
