/**
 * A project's files, wherever they live. Paths are relative to the project root, `/`-separated,
 * with no leading slash: `Scenes/Main.scene.json`. The root itself is `''`.
 */

import type { FileKind } from '@/shared/domain/folder'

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

export async function readJson(fs: FileSystem, path: string): Promise<unknown> {
  return JSON.parse(await readText(fs, path))
}

export async function writeJson(fs: FileSystem, path: string, value: unknown): Promise<void> {
  await fs.write(path, `${JSON.stringify(value, null, 2)}\n`)
}

/** Every file and folder under `dir`, recursively, hidden ones included, by path. */
export async function walkEntries(
  fs: FileSystem,
  dir = '',
  enters: (folder: FileEntry) => boolean = () => true,
): Promise<FileEntry[]> {
  const entries: FileEntry[] = []
  // One depth at a time, its folders listed together rather than one after the other.
  let level = [dir]
  while (level.length) {
    const listed = await Promise.all(level.map(folder => fs.list(folder)))
    level = []
    for (const entry of listed.flat()) {
      entries.push(entry)
      if (entry.kind === 'folder' && enters(entry)) level.push(entry.path)
    }
  }
  return entries.sort((a, b) => a.path.localeCompare(b.path))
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
