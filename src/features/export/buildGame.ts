import { EMBEDDED_FONTS, FONTS_DIR } from '@shared/domain/font'
import { inBatches } from '@shared/collections'
import { messageOf } from '@shared/guards'
import { ENGINE_SCHEMA_PATH } from '@/engine/engineSchema'
import { editorUrl, servedFolder } from '@/engine/loadEngine'
import { listEntries } from '@/features/content/fileOps'
import { LEGACY_PROJECT_FILE, PROJECT_FILE, isScriptPath, manifestPathIn } from '@/model/project'
import { fetchBytes } from '@/runtime/assetRead'
import { compileScript } from '@/runtime/compile'
import { formatCompileErrors } from '@/runtime/compileErrors'
import { isGameDataFile } from '@/runtime/gameData'
import { projectFs, useProjectStore } from '@/stores/project'
import { decoder, encoder } from '@/vfs/types'
import {
  DOCUMENT_INDEXES,
  ENGINE_DIR,
  GAME_DIR,
  GAME_MANIFEST,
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
}

const FETCH_AT_ONCE = 8

/** A runtime folder of the editor (`engine/`, `player/`), read from its `files.json`. */
async function runtimeFolder(dir: string, build: string): Promise<Map<string, Uint8Array>> {
  const listed = await servedFolder(dir).catch((error: unknown) => {
    throw new Error(
      `${messageOf(error)}: run \`${build}\` (\`pnpm dev\` runs it), then export again.`,
    )
  })
  // Source maps stay home: they weigh more than the code and only a debugger reads them.
  const names = listed.filter(name => !name.endsWith('.map'))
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

export async function buildGame(): Promise<GameBuild> {
  const fs = projectFs()
  const project = useProjectStore.getState().project
  if (!project) throw new Error('No project is open')

  const files = new Map<string, Uint8Array>()
  const [engine, player, fonts, schema] = await Promise.all([
    runtimeFolder(ENGINE_DIR, 'pnpm engine:build'),
    runtimeFolder(PLAYER_DIR, 'pnpm player:build'),
    uiFonts(),
    // What a scene changed to writes its engine settings by (`GameOptions.engineSchema`): the
    // engine's bundle lists its code, not its schema.
    fetchBytes(editorUrl(ENGINE_SCHEMA_PATH)),
  ])
  for (const [path, bytes] of [...engine, ...player]) files.set(path, bytes)
  files.set(ENGINE_SCHEMA_PATH, schema)
  const runtime = files.size

  const manifest = (await manifestPathIn(fs)) ?? PROJECT_FILE
  files.set(`${GAME_DIR}/${GAME_MANIFEST}`, await fs.read(manifest))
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
  return { files, scripts, content, runtime }
}
