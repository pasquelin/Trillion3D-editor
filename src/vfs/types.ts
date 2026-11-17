/**
 * A project's files, wherever they live. Paths are relative to the project root, `/`-separated,
 * with no leading slash: `Scenes/Main.scene.json`. The root itself is `''`.
 */

import type { FileKind } from '@/shared/domain/folder'
import { withCurrentNames } from '@/shared/legacyNames'

export type { FileKind }

export type FileEntry = {
  path: string
  name: string
  kind: FileKind
  /** Bytes; 0 for a folder. */
  size: number
  /** Milliseconds since the epoch; 0 where the store keeps none (folders). */
  modified: number
}

/** Where a project is stored: the browser's private storage, a folder of the user's disk, or
 *  memory (tests and throwaway projects). */
export type StorageKind = 'opfs' | 'folder' | 'memory'

export type FileSystem = {
  readonly storage: StorageKind
  list(dir: string): Promise<FileEntry[]>
  stat(path: string): Promise<FileEntry | null>
  read(path: string): Promise<Uint8Array>
  /** Creates the parent folders it needs. */
  write(path: string, data: Uint8Array | string): Promise<void>
  mkdir(path: string): Promise<void>
  /** Files and folders alike, recursively. */
  remove(path: string): Promise<void>
}

export const decoder = new TextDecoder()
export const encoder = new TextEncoder()

export function joinPath(...parts: string[]): string {
  return normalizePath(parts.filter(Boolean).join('/'))
}

/** `a//b/./c/` → `a/b/c`; refuses to climb above the root. */
export function normalizePath(path: string): string {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!out.length) throw new Error(`Path ${path} climbs above the project`)
      out.pop()
    } else out.push(part)
  }
  return out.join('/')
}

/** `path` cleaned as the project names it; null for none: empty, or climbing above the project. */
export function projectPathOf(path: string): string | null {
  try {
    return normalizePath(path) || null
  } catch {
    return null
  }
}

/** `../Images/rock.png` for `Images/rock.png` read from `Materials/`: how ADS names a picture. */
export function linkFrom(folder: string, path: string): string {
  const from = folder ? normalizePath(folder).split('/') : []
  const to = normalizePath(path).split('/')
  let shared = 0
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared++
  return [...from.slice(shared).map(() => '..'), ...to.slice(shared)].join('/')
}

/** The project path a link written in `folder` names; `null` for one that climbs out of it. */
export const pathFrom = (folder: string, link: string): string | null =>
  projectPathOf(`${folder}/${link}`)

// Unlike `parentOf` (shared/domain/folder): normalises first and answers '' at the root, not null.
export const dirname = (path: string) => normalizePath(path).split('/').slice(0, -1).join('/')
// Unlike `nameOf` (shared/domain/folder): normalises first, so `a/b/` is `b`, not ''.
export const basename = (path: string) => normalizePath(path).split('/').at(-1) ?? ''

/** The extension with its dot, lower case, the last one only: `.json` for `a.scene.json`. */
export function extname(path: string): string {
  const name = basename(path)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot).toLowerCase() : ''
}

/** Reads a file as text. */
export async function readText(fs: FileSystem, path: string): Promise<string> {
  return decoder.decode(await fs.read(path))
}

/** A project's JSON file, read under the names it is written with now (`withCurrentNames`). */
export async function readJson(fs: FileSystem, path: string): Promise<unknown> {
  return withCurrentNames(JSON.parse(await readText(fs, path)))
}

export async function writeJson(fs: FileSystem, path: string, value: unknown): Promise<void> {
  await fs.write(path, `${JSON.stringify(value, null, 2)}\n`)
}

/**
 * Whether `error`, a read's failure, says that what it asked for is not there: a file or a folder
 * gone — removed, or moved — between finding it and reading it. Every store says it as a handle
 * does (`NotFoundError`).
 */
export const isGone = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'NotFoundError'

/** `null` for an entry gone between finding it and reading it (`isGone`); any other failure stays. */
export function goneOrThrow(error: unknown): null {
  if (isGone(error)) return null
  throw error
}

/**
 * Whether `error`, a read in a folder a walk found, says it is no longer one: gone (`isGone`) — a
 * move under way, a copy whose last step takes the old folder, a delete —, or a file now standing
 * where it was (`TypeMismatchError`).
 */
export const isNoFolder = (error: unknown): boolean =>
  isGone(error) || (error instanceof DOMException && error.name === 'TypeMismatchError')

/** `null` for a folder a walk found that is no longer one (`isNoFolder`); any other failure stays. */
export function noFolderOrThrow(error: unknown): null {
  if (isNoFolder(error)) return null
  throw error
}

/** A folder of a depth of a walk, with what its listing held — null for one no longer there. */
type Listed<F> = { folder: F; children: FileEntry[] | null }

/**
 * `root` walked breadth first, each depth's folders listed together rather than one after the
 * other: `visit` is handed a depth's folders with their listings, and answers those to list next.
 * The folder asked for is listed or the walk fails; one the walk found that is no longer a folder
 * when listed is null (`noFolderOrThrow`), left out rather than failing it all, as `list` leaves out
 * a file gone between its listing and its read (`goneOrThrow`): the change that took it has the
 * walk read again.
 */
export async function walkLevels<F extends { path: string }>(
  fs: FileSystem,
  root: F,
  visit: (level: readonly Listed<F>[]) => readonly F[] | Promise<readonly F[]>,
): Promise<void> {
  let level: readonly Listed<F>[] = [{ folder: root, children: await fs.list(root.path) }]
  while (level.length > 0) {
    const next = await visit(level)
    const listed = await Promise.all(
      next.map(folder => fs.list(folder.path).catch(noFolderOrThrow)),
    )
    level = next.map((folder, at) => ({ folder, children: listed[at] ?? null }))
  }
}

/**
 * Every file and folder under `dir`, recursively, hidden ones included, by path; a folder gone
 * while it was walked left out, with what it held (`walkLevels`).
 */
export async function walkEntries(
  fs: FileSystem,
  dir = '',
  enters: (folder: FileEntry) => boolean = () => true,
): Promise<FileEntry[]> {
  const entries: FileEntry[] = []
  const gone = new Set<string>()
  await walkLevels<{ path: string }>(fs, { path: dir }, level =>
    level.flatMap(({ folder, children }) => {
      if (!children) {
        gone.add(folder.path)
        return []
      }
      // One at a time: a folder of a few hundred thousand files is past what a call's arguments
      // hold.
      for (const entry of children) entries.push(entry)
      return children.filter(entry => entry.kind === 'folder' && enters(entry))
    }),
  )
  return entries.filter(entry => !gone.has(entry.path)).sort((a, b) => a.path.localeCompare(b.path))
}

/** Every file under `dir`, recursively, folders left out, in the folders `enters` lets in. */
export async function walkFiles(
  fs: FileSystem,
  dir = '',
  enters?: (folder: FileEntry) => boolean,
): Promise<FileEntry[]> {
  return (await walkEntries(fs, dir, enters)).filter(entry => entry.kind === 'file')
}

/** Copies a file or a whole folder from `from` to `to` within one file system. */
export async function copyPath(fs: FileSystem, from: string, to: string): Promise<void> {
  const entry = await fs.stat(from)
  if (!entry) throw new Error(`Nothing at ${from}`)
  if (entry.kind === 'file') return fs.write(to, await fs.read(from))
  await fs.mkdir(to)
  const children = await fs.list(from)
  await Promise.all(children.map(child => copyPath(fs, child.path, joinPath(to, child.name))))
}
