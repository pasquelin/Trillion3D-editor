import { z } from 'zod'
import { isAtOrUnder } from '@shared/domain/folder'
import { normalizePath, type FileSystem } from '@/vfs/types'
import { readJsonFile } from './jsonFile'

/**
 * The project's collections and favourite folders, which ADS has neither of. One dotted file at
 * the root, hidden from every list as the manifest is, and among the documents
 * `followStoredPaths` rewrites: a file moved stays in its collections.
 */
export const COLLECTIONS_FILE = '.collections.json'

/**
 * A favourite is kept as its folder path with a trailing `/`. The rewriter follows a folder by
 * what lies under it and never by its bare name (a label may spell « Audio »), and `Images/Trees/`
 * is under `Images/Trees`: the trailing slash is what lets a renamed favourite follow its folder.
 */
const FOLDER_MARK = '/'

const Collection = z.object({
  name: z.string().min(1),
  /** Project paths of files — a compiled model by its manifest, the path a scene stores. */
  paths: z.array(z.string()).default([]),
})
type Collection = z.infer<typeof Collection>

const CollectionsFile = z.object({
  favorites: z.array(z.string()).default([]),
  collections: z.array(Collection).default([]),
})
export type CollectionsFile = z.infer<typeof CollectionsFile>

export const NO_COLLECTIONS: CollectionsFile = { favorites: [], collections: [] }

/** A favourite folder as the file stores it. */
const favoriteKey = (folder: string): string => `${normalizePath(folder)}${FOLDER_MARK}`

/** The favourite folders, as plain project paths. */
export const favoriteFolders = (file: CollectionsFile): string[] =>
  file.favorites.map(stored => normalizePath(stored))

export const isFavorite = (file: CollectionsFile, folder: string): boolean =>
  file.favorites.includes(favoriteKey(folder))

/** The file as written, or none; a file nobody can read is an error that names it. */
export async function readCollections(fs: FileSystem): Promise<CollectionsFile> {
  return collectionsFileOf(await readJsonFile(COLLECTIONS_FILE, { fs }))
}

/** What the file's JSON says, none when there is no file; refused, naming it, when it is wrong. */
export function collectionsFileOf(raw: unknown): CollectionsFile {
  if (raw === undefined) return NO_COLLECTIONS
  const read = CollectionsFile.safeParse(raw)
  if (!read.success) throw new Error(`${COLLECTIONS_FILE}: ${z.prettifyError(read.error)}`)
  return read.data
}

/** Case-blind: « Rochers » and « rochers » are one. */
export const sameCollectionName = (one: string, other: string): boolean =>
  one.localeCompare(other, undefined, { sensitivity: 'accent' }) === 0

export const collectionNamed = (file: CollectionsFile, name: string): Collection | undefined =>
  file.collections.find(one => sameCollectionName(one.name, name))

function named(file: CollectionsFile, name: string): Collection {
  const found = collectionNamed(file, name)
  if (!found) throw new Error(`No collection named « ${name} ». content.collections lists them.`)
  return found
}

/** `name` itself when free, else `name 2`, `name 3`… */
export function freeCollectionName(file: CollectionsFile, name: string): string {
  if (!collectionNamed(file, name)) return name
  for (let count = 2; ; count += 1) {
    const candidate = `${name} ${count}`
    if (!collectionNamed(file, candidate)) return candidate
  }
}

export function withFavorite(
  file: CollectionsFile,
  folder: string,
  favorite: boolean,
): CollectionsFile {
  const key = favoriteKey(folder)
  if (key === FOLDER_MARK) throw new Error('The project root is always shown: it is no favourite')
  const others = file.favorites.filter(stored => stored !== key)
  return { ...file, favorites: favorite ? [...others, key] : others }
}

export function withCollection(
  file: CollectionsFile,
  name: string,
  paths: readonly string[] = [],
): CollectionsFile {
  const clean = name.trim()
  if (!clean) throw new Error('A collection needs a name')
  if (collectionNamed(file, clean)) throw new Error(`A collection is already named « ${clean} »`)
  const created = { name: clean, paths: [...new Set(paths.map(normalizePath))] }
  return { ...file, collections: [...file.collections, created] }
}

export function renamedCollection(
  file: CollectionsFile,
  name: string,
  to: string,
): CollectionsFile {
  const held = named(file, name)
  const clean = to.trim()
  if (!clean) throw new Error('A collection needs a name')
  const taken = collectionNamed(file, clean)
  if (taken && taken !== held) throw new Error(`A collection is already named « ${clean} »`)
  return {
    ...file,
    collections: file.collections.map(one => (one === held ? { ...one, name: clean } : one)),
  }
}

export function withoutCollection(file: CollectionsFile, name: string): CollectionsFile {
  const held = named(file, name)
  return { ...file, collections: file.collections.filter(one => one !== held) }
}

/** Added after what it holds, each path once. */
export function withPaths(
  file: CollectionsFile,
  name: string,
  paths: readonly string[],
): CollectionsFile {
  const held = named(file, name)
  const next = [...new Set([...held.paths, ...paths.map(normalizePath)])]
  return {
    ...file,
    collections: file.collections.map(one => (one === held ? { ...one, paths: next } : one)),
  }
}

/** Taken out, each path given with what is held under it: a folder takes out what it holds. */
export function withoutPaths(
  file: CollectionsFile,
  name: string,
  paths: readonly string[],
): CollectionsFile {
  const held = named(file, name)
  // The root is dropped: taking it out would take everything, and it has always taken nothing.
  const gone = paths.map(normalizePath).filter(Boolean)
  const stays = (path: string) => !gone.some(one => isAtOrUnder(path, one))
  return {
    ...file,
    collections: file.collections.map(one =>
      one === held ? { ...one, paths: one.paths.filter(stays) } : one,
    ),
  }
}
