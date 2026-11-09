import type { PathChange } from '@shared/domain/fileOp'
import { inBatches } from '@shared/collections'
import { isAtOrUnder, isUnder } from '@shared/domain/folder'
import { INDEX_FOLDER } from '@shared/domain/project'
import { isRecord } from '@shared/guards'
import { eachJsonString, parsedJson } from '@shared/text'
import { isInCompiledCache, MODEL_SETTINGS_FILE } from '@/model/compiledModel'
import { isMaterialPath } from '@/model/materialAsset'
import { followMaterialText, materialEditorState } from '@/model/materialMtlx'
import {
  assetKindOf,
  DOCUMENT_EXTENSIONS,
  isScriptPath,
  LEGACY_PROJECT_FILE,
  moveSkyboxFolder,
  PROJECT_FILE,
} from '@/model/project'
import { SEQUENCE_EXTENSION } from '@/model/sequence'
import { followSkyText, skySourceIn } from '@/model/skybox'
import { isInTrash } from '@/features/content/fileOps'
import { COLLECTIONS_FILE } from '@/project/collections'
import { followRemoteAssets } from '@/project/remoteAssets'
import { PROFILES_FILE } from '@/runtime/animation/retargetProfile'
import { basename, walkFiles, type FileSystem } from '@/vfs/types'

/**
 * The paths a project's documents store, rewritten where they point somewhere else now: after a
 * move (`followStoredPaths`, ADS's `pathsChanged`), after the layout migration, and in a template
 * laid into a project whose role folders were renamed. A document names a file by its project
 * path in any string field — an actor's model, a script's source, a clip's asset, an interface's
 * picture — so every string is offered, and `follow` answers the new path or `undefined` to leave
 * it.
 */

export type Follow = (text: string) => string | undefined

/** Every string of a JSON value, replaced by what `follow` answers. */
export function rewriteJsonStrings(
  value: unknown,
  follow: Follow,
): { value: unknown; changed: boolean } {
  let changed = false
  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const next = follow(node)
      if (next === undefined || next === node) return node
      changed = true
      return next
    }
    if (Array.isArray(node)) return node.map(walk)
    if (isRecord(node))
      return Object.fromEntries(Object.entries(node).map(([key, field]) => [key, walk(field)]))
    return node
  }
  const rewritten = walk(value)
  return { value: rewritten, changed }
}

/**
 * `rewriteJsonStrings` over a document held in memory, plain JSON as its file is: the same value
 * when nothing follows, a new one of the same shape when something does.
 */
function followStrings<T>(value: T, follow: Follow): T {
  const { value: next, changed } = rewriteJsonStrings(value, follow)
  // `as`: only strings were replaced, each by a string, in a value of plain JSON — its shape is T's.
  return changed ? (next as T) : value
}

/**
 * The quoted literals of a script — `game.ui.open('GUI/Pause.ui.json')` — replaced by what
 * `follow` answers. A literal holding a quote, an escape or a `${` is left as it is: none of them
 * is a path the editor ever wrote.
 */
function rewriteScriptStrings(
  source: string,
  follow: Follow,
): { source: string; changed: boolean } {
  let changed = false
  const rewritten = source.replace(
    /(['"`])([^'"`\n\\$]+)\1/g,
    (literal, quote: string, text: string) => {
      const next = follow(text)
      if (next === undefined || next === text) return literal
      changed = true
      return `${quote}${next}${quote}`
    },
  )
  return { source: rewritten, changed }
}

/**
 * Whether a string of a document can be a path at all — one line, short — so a script's whole
 * text or a picture's base64 is never taken for one.
 */
export const isPathLike = (text: string): boolean => text.length <= 1024 && !text.includes('\n')

/**
 * What a file of the project is, as far as its stored paths go — `null` for everything a move
 * only carries, byte for byte. The editor's own documents and scripts, nothing else: a compiled
 * model's cache (`native/`) holds JSON whose size and hash its manifest announces, and a file of a
 * user's data is theirs to word. A script is one the game runs (`isScriptPath`), as Play and the
 * export take it: `.ts` or `.js`, never a declaration file.
 */
export function documentKind(
  path: string,
  extensions: readonly string[] = DOCUMENT_EXTENSIONS,
): 'json' | 'script' | 'material' | 'skybox' | null {
  // The compiler's cache: never opened, only moved.
  if (isInCompiledCache(path)) return null
  // A sky names its picture relative to its own folder: no string of it is a project path.
  if (assetKindOf(path) === 'skybox') return 'skybox'
  const lower = path.toLowerCase()
  // A material is MaterialX: its state is rewritten, then its links written again from its folder.
  if (isMaterialPath(lower)) return 'material'
  // The collections name files by path too: a moved file stays in its collections; a skeleton
  // profile names the motion it was read from.
  const own = [PROJECT_FILE, LEGACY_PROJECT_FILE, COLLECTIONS_FILE, PROFILES_FILE].includes(path)
  const settings = basename(path) === MODEL_SETTINGS_FILE
  // A Level Sequence is OpenTimelineIO, JSON naming its sounds, motions and sub-sequences.
  const sequence = lower.endsWith(SEQUENCE_EXTENSION)
  if (own || settings || sequence || extensions.some(one => lower.endsWith(one))) return 'json'
  return isScriptPath(path) ? 'script' : null
}

/**
 * How a format stores paths, read and followed one way wherever they are: in its file after a
 * move (`rewriteStoredPaths`), by the references (`documentStrings`), and in what the editor holds
 * of it (`followOpenDocuments`), so a moved file is never named in one place and lost in another.
 * The readers' two take the strings without writing anything back.
 */
type StoredPathCodec = {
  /**
   * The file's text, its paths followed; null when none followed or the text does not read.
   * `formerPath` is where the file stood before the move: what a link relative to it is read from.
   */
  followText(text: string, path: string, follow: Follow, formerPath: string): string | null
  /** What the editor holds of such a document, its paths followed: itself when none followed. */
  followHeld<T>(held: T, follow: Follow): T
  /** Each string the file's text stores, at `path`; none when the text does not read. */
  readText(text: string, visit: (text: string) => void, path: string): void
  /** Each string what the editor holds of such a document stores. */
  readHeld(held: unknown, visit: (text: string) => void): void
}

/**
 * A JSON document: a path in any of its strings. A text that is not JSON after all reads as
 * `undefined`, which stores no path: nothing follows, nothing is written.
 */
const JSON_PATHS: StoredPathCodec = {
  followText(text, _path, follow) {
    const { value, changed } = rewriteJsonStrings(parsedJson(text), follow)
    return changed ? `${JSON.stringify(value, null, 2)}\n` : null
  },
  followHeld: followStrings,
  readText: (text, visit) => eachJsonString(parsedJson(text), visit),
  readHeld: eachJsonString,
}

/** A follower that answers nothing: a script's literals read through the rewriter's own match. */
const keeping =
  (visit: (text: string) => void): Follow =>
  text => {
    visit(text)
    return undefined
  }

const SCRIPT_PATHS: StoredPathCodec = {
  followText(text, _path, follow) {
    const { source, changed } = rewriteScriptStrings(text, follow)
    return changed ? source : null
  },
  followHeld(held, follow) {
    if (typeof held !== 'string') return held
    const { source, changed } = rewriteScriptStrings(held, follow)
    // `as`: a script is held as its text, and a text with its literals replaced is still one.
    return changed ? (source as typeof held) : held
  },
  readText: (text, visit) => void rewriteScriptStrings(text, keeping(visit)),
  readHeld: (held, visit) => {
    if (typeof held === 'string') rewriteScriptStrings(held, keeping(visit))
  },
}

/** MaterialX: its editor state rewritten, then its links written again from its folder. */
const MATERIAL_PATHS: StoredPathCodec = {
  followText(text, path, follow) {
    const next = followMaterialText(text, path, value => rewriteJsonStrings(value, follow).value)
    return next === text ? null : next
  },
  followHeld: followStrings,
  readText(text, visit) {
    let state: unknown
    try {
      state = materialEditorState(text)
    } catch {
      // A file that does not read stores no path the editor follows.
      return
    }
    eachJsonString(state, visit)
  },
  readHeld: eachJsonString,
}

/**
 * A sky's `.gltf`, ADS's own: one link, relative to the file, so a move of the file rewrites it as
 * a move of its picture does. Held, it is a project path like any other.
 */
const SKYBOX_PATHS: StoredPathCodec = {
  followText: (text, path, follow, formerPath) => followSkyText(text, path, formerPath, follow),
  followHeld: followStrings,
  readText(text, visit, path) {
    const source = skySourceIn(text, path)
    if (source !== null) visit(source)
  },
  readHeld: eachJsonString,
}

const CODECS: Record<NonNullable<ReturnType<typeof documentKind>>, StoredPathCodec> = {
  json: JSON_PATHS,
  script: SCRIPT_PATHS,
  material: MATERIAL_PATHS,
  skybox: SKYBOX_PATHS,
}

/** The codec of the format `path` is, or null for a file that stores no path the editor follows. */
export function storedPathCodec(
  path: string,
  extensions: readonly string[] = DOCUMENT_EXTENSIONS,
): StoredPathCodec | null {
  const kind = documentKind(path, extensions)
  return kind ? CODECS[kind] : null
}

/** UTF-8 that refuses a byte it cannot read, so a binary file is never decoded and written back. */
const strictText = new TextDecoder('utf-8', { fatal: true })

/** How many documents are read at once: never hundreds of files open together. */
export const READ_AT_ONCE = 8

/** Bytes as text, or null for bytes that are not text after all. */
export function strictTextOf(bytes: Uint8Array): string | null {
  try {
    return strictText.decode(bytes)
  } catch {
    return null
  }
}

/** A document's text, or null for a file that is not text after all. */
export async function readStrictText(fs: FileSystem, path: string): Promise<string | null> {
  const bytes = await fs.read(path).catch(() => null)
  return bytes && strictTextOf(bytes)
}

/**
 * Rewrites the stored paths of the documents among `paths`; answers the documents it changed.
 * `extensions` are the documents' own, the old layout's scenes added by the migration; `formerPathOf`
 * says where a document stood before the changes, when it has moved with them.
 */
export async function rewriteStoredPaths(
  fs: FileSystem,
  paths: readonly string[],
  follow: Follow,
  extensions: readonly string[] = DOCUMENT_EXTENSIONS,
  formerPathOf: (path: string) => string = path => path,
): Promise<string[]> {
  const documents = paths.flatMap(path => {
    // Its old place too: a sky carried out of the skyboxes folder still holds its link to rewrite.
    const codec =
      storedPathCodec(path, extensions) ?? storedPathCodec(formerPathOf(path), extensions)
    return codec ? [{ path, codec }] : []
  })
  // A batch at a time: a move waits for each batch, not for each document in turn.
  const rewritten = await inBatches(documents, READ_AT_ONCE, async ({ path, codec }) => {
    // Not text after all: moved as it was, never rewritten.
    const text = await readStrictText(fs, path)
    const next = text === null ? null : codec.followText(text, path, follow, formerPathOf(path))
    if (next === null) return null
    await fs.write(path, next)
    return path
  })
  return rewritten.filter(path => path !== null)
}

/**
 * What a document's string becomes after `changes`, or `null` when nothing is to follow. A moved
 * file is followed by its path, a moved folder by what lies inside it — never by its bare name,
 * which a label (« Audio ») may happen to spell. A file thrown away is forgotten, as ADS forgets a
 * script that went: what named it keeps the name, so a restore finds it named again.
 */
export async function followerOf(
  fs: FileSystem,
  changes: readonly PathChange[],
): Promise<Follow | null> {
  const kept = changes.filter(({ from, to }) => from && to && (!isInTrash(to) || isInTrash(from)))
  const landed = await Promise.all(kept.map(change => fs.stat(change.to)))
  const files = new Map<string, string>()
  const folders: PathChange[] = []
  kept.forEach((change, at) => {
    const kind = landed[at]?.kind
    if (kind === 'file') files.set(change.from, change.to)
    else if (kind === 'folder') folders.push(change)
  })
  if (!files.size && !folders.length) return null
  // The deepest first, so a folder moved out of a moved folder answers for what it holds.
  folders.sort((one, other) => other.from.length - one.from.length)

  return text => {
    if (!isPathLike(text)) return undefined
    const clean = text.replace(/^\/+/, '')
    const file = files.get(clean)
    if (file !== undefined) return file
    const folder = folders.find(({ from }) => isUnder(clean, from))
    return folder ? `${folder.to}${clean.slice(folder.from.length)}` : undefined
  }
}

/**
 * Where a document stood before `changes`, itself when they left it. Back from the trash it answers
 * itself too: the trash rewrites nothing, so its links still read from where it stands again.
 */
function formerPathIn(changes: readonly PathChange[]): (path: string) => string {
  const moved = changes
    .filter(({ from, to }) => from && to && !isInTrash(from))
    .sort((one, other) => other.to.length - one.to.length)
  return path => {
    const change = moved.find(({ to }) => isAtOrUnder(path, to))
    return change ? `${change.from}${path.slice(change.to.length)}` : path
  }
}

/**
 * ADS's `pathsChanged`, which keeps `game.json` with its scripts: here every document of the
 * project stores paths — scenes, interfaces, control maps, graphs, Level Sequences, materials,
 * particle systems, foliage types, skies, the manifest, the collections, the skeleton profiles, a model's
 * compile settings, the quoted literals of scripts, the trash's too, so a restore brings back a
 * document that still works, and the index of the cloud's assets the project holds — and each one
 * follows. Answers the documents rewritten.
 */
export async function followStoredPaths(
  fs: FileSystem,
  changes: readonly PathChange[],
): Promise<string[]> {
  moveSkyboxFolder(changes)
  const follow = await followerOf(fs, changes)
  if (!follow) return []
  const rewritten = await rewriteDocuments(fs, changes, follow)
  // Under `.index/`, which the walk leaves out: the machine's file, not a document.
  await followRemoteAssets(fs, follow)
  return rewritten
}

/**
 * Every document of the project naming a path of `changes` made to name where it went (`follow`)
 * — and nothing else: no sky folder moved, no download record followed. What a move asks, and a
 * picture saved beside its source (`repoint`), which stays, and so does what the cloud says of it.
 */
export async function rewriteDocuments(
  fs: FileSystem,
  changes: readonly PathChange[],
  follow: Follow,
): Promise<string[]> {
  // Neither the thumbnails nor a compiled model's cache hold a document: not even listed.
  const walked = await walkFiles(
    fs,
    '',
    folder => folder.path !== INDEX_FOLDER && !isInCompiledCache(folder.path),
  )
  return rewriteStoredPaths(
    fs,
    walked.map(entry => entry.path),
    follow,
    DOCUMENT_EXTENSIONS,
    formerPathIn(changes),
  )
}
