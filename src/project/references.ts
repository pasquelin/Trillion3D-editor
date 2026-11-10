import { isUnder } from '@shared/domain/folder'
import { INDEX_FOLDER } from '@shared/domain/project'
import { inBatches } from '@shared/collections'
import { eachJsonString } from '@shared/text'
import { cachedOn } from '@/engines/core/cachedOn'
import { isInTrash } from '@/features/content/fileOps'
import { isCompiledManifest, isInCompiledCache, modelFolderOfManifest } from '@/model/compiledModel'
import { assetKindOf, LEGACY_PROJECT_FILE, PROJECT_FILE, type AssetKind } from '@/model/project'
import { fileRevision, isWatchedFileSystem } from '@/stores/project'
import type { FileEntry, FileSystem } from '@/vfs/types'
import {
  documentKind,
  isPathLike,
  READ_AT_ONCE,
  readStrictText,
  storedPathCodec,
} from './storedPaths'
import { projectFiles, untilFilesChange } from './untilFilesChange'

/**
 * Which file of the project cites which, read from what the move rewriter knows
 * (`storedPaths.ts`): the same documents, the same strings, offered to a reader that keeps them
 * instead of a follower that replaces them. A compiled model is one asset here as
 * in the Content Browser: its manifest, its cache and its compile settings all stand for its folder.
 */

/** What a cited asset is: a kind of file, or the project's own manifest. */
export type ReferenceKind = AssetKind | 'project'

/** The project's files as the references see them: every file, and the folders that are models. */
export type ProjectAssets = {
  files: ReadonlyMap<string, FileEntry>
  /** Compiled models' folders, the outermost first. */
  models: readonly string[]
}

export type ReferenceIndex = {
  /** What each asset cites, in the order its document names them. */
  uses: ReadonlyMap<string, readonly string[]>
  /** Who cites each asset, sorted by path. */
  usedBy: ReadonlyMap<string, readonly string[]>
}

const inTrashOrIndex = (path: string): boolean => isInTrash(path) || isUnder(path, INDEX_FOLDER)

/**
 * The model folder a compiled manifest stands for, or null for any other file: compiledModel's
 * rule, the file field's, so a model weighs what the field shows — in a compiled cache only, as a
 * scene's models are read (`namedModels`), since any file may be called manifest.json.
 */
const modelFolderOf = (path: string): string | null =>
  isInCompiledCache(path) && isCompiledManifest(path) ? modelFolderOfManifest(path) : null

export function projectAssets(entries: readonly FileEntry[]): ProjectAssets {
  const files = new Map<string, FileEntry>()
  const models = new Set<string>()
  for (const entry of entries) {
    if (entry.kind !== 'file' || inTrashOrIndex(entry.path)) continue
    files.set(entry.path, entry)
    const model = modelFolderOf(entry.path)
    if (model) models.add(model)
  }
  return { files, models: [...models].sort((one, other) => one.length - other.length) }
}

const assetsOf = new WeakMap<readonly FileEntry[], ProjectAssets>()

/** The project's assets as its files stand: one answer per walk, File Info and agents alike. */
export async function projectAssetsNow(fs: FileSystem): Promise<ProjectAssets> {
  const files = await projectFiles(fs)
  return cachedOn(assetsOf, files, () => projectAssets(files))
}

/**
 * The asset a cited string or a file stands for: the model whose folder holds it, the file it
 * names, or null — a folder of no model, a word, a file that is not there.
 */
export function assetOf(assets: ProjectAssets, text: string): string | null {
  if (!isPathLike(text)) return null
  const clean = text.replace(/^\/+/, '')
  if (!clean) return null
  const model = assets.models.find(folder => clean === folder || isUnder(clean, folder))
  if (model) return model
  return assets.files.has(clean) ? clean : null
}

export function referenceKindOf(assets: ProjectAssets, asset: string): ReferenceKind {
  if (asset === PROJECT_FILE || asset === LEGACY_PROJECT_FILE) return 'project'
  return assets.models.includes(asset) ? 'model' : assetKindOf(asset)
}

/**
 * An asset's weight on disk: a file's bytes, or everything a model's folder holds — the model
 * named by its folder, or by its manifest as a scene names it.
 */
export function assetBytes(assets: ProjectAssets, asset: string): number {
  const model = modelFolderOf(asset) ?? asset
  if (!assets.models.includes(model)) return assets.files.get(asset)?.size ?? 0
  let total = 0
  for (const [path, entry] of assets.files) if (isUnder(path, model)) total += entry.size
  return total
}

/** Every string a JSON value holds, in document order. */
export function jsonStrings(value: unknown): string[] {
  const found: string[] = []
  eachJsonString(value, text => void found.push(text))
  return found
}

/** The strings a document stores, by its format: what `rewriteStoredPaths` would offer to follow. */
export function documentStrings(path: string, text: string): string[] {
  const found: string[] = []
  storedPathCodec(path)?.readText(text, one => void found.push(one), path)
  return found
}

/** The strings what the editor holds of a document stores, read as its file's would be. */
function heldStrings(path: string, held: unknown): string[] {
  const found: string[] = []
  storedPathCodec(path)?.readHeld(held, one => void found.push(one))
  return found
}

/**
 * The assets `strings` name, each once, in their order, `from` itself left out — a model's
 * settings name its own source, and an asset does not use itself.
 */
function citedAssets(assets: ProjectAssets, from: string, strings: readonly string[]): string[] {
  const cited: string[] = []
  for (const text of strings) {
    const to = assetOf(assets, text)
    if (to && to !== from && !cited.includes(to)) cited.push(to)
  }
  return cited
}

/** A document's strings as last read, null for a file that is not text, and the read's stamp. */
type Filed = { stamp: string; strings: readonly string[] | null }

/**
 * Per project, each document's strings as last read: a texture imported or a compile's pages
 * written read no document again, and a document saved reads itself alone.
 */
const filedStrings = new WeakMap<FileSystem, ReadonlyMap<string, Filed>>()

/** Which file a document's strings were read from: its size, its date, the editor's writes. */
const stampOf = (entry: FileEntry): string =>
  `${entry.size}:${entry.modified}:${fileRevision(entry.path)}`

/**
 * What each document file of the project cites, resolved once per change of its files: File Info
 * asks again at every edit of the open scene, which changes no file.
 */
const filedCitations = untilFilesChange(async fs => {
  const assets = await projectAssetsNow(fs)
  const documents = [...assets.files.values()].filter(entry => documentKind(entry.path) !== null)
  // Kept only where every change is told: an untold write may keep a size and a date.
  const before = isWatchedFileSystem(fs) ? filedStrings.get(fs) : undefined
  const read = await inBatches(documents, READ_AT_ONCE, async (entry): Promise<Filed> => {
    const stamp = stampOf(entry)
    const known = before?.get(entry.path)
    if (known?.stamp === stamp) return known
    const text = await readStrictText(fs, entry.path)
    return { stamp, strings: text === null ? null : documentStrings(entry.path, text) }
  })
  const now = new Map<string, Filed>()
  const cites = new Map<string, readonly string[]>()
  documents.forEach(({ path }, at) => {
    const filed = read[at]
    if (!filed) return
    now.set(path, filed)
    const from = assetOf(assets, path)
    // Not text after all: a binary file cites nothing.
    if (filed.strings && from) cites.set(path, citedAssets(assets, from, filed.strings))
  })
  filedStrings.set(fs, now)
  return { assets, cites }
})

/**
 * Reads every document of the project and answers who cites what. `held` replaces a document's
 * file by what the editor holds of it — the open scene with its unsaved edits.
 */
export async function referenceIndex(
  fs: FileSystem,
  held: ReadonlyMap<string, unknown> = new Map(),
): Promise<{ assets: ProjectAssets; index: ReferenceIndex }> {
  const { assets, cites } = await filedCitations(fs)
  const uses = new Map<string, string[]>()
  const usedBy = new Map<string, Set<string>>()

  const cite = (from: string, assetsCited: readonly string[]) => {
    const cited = uses.get(from) ?? []
    for (const to of assetsCited) {
      if (cited.includes(to)) continue
      cited.push(to)
      usedBy.set(to, (usedBy.get(to) ?? new Set()).add(from))
    }
    if (cited.length) uses.set(from, cited)
  }

  // Only what the editor holds is resolved again: the files' citations are kept per change.
  for (const path of assets.files.keys()) {
    const from = assetOf(assets, path)
    if (!from) continue
    if (held.has(path) && documentKind(path))
      cite(from, citedAssets(assets, from, heldStrings(path, held.get(path))))
    else {
      const filed = cites.get(path)
      if (filed) cite(from, filed)
    }
  }

  const sorted = new Map(
    [...usedBy].map(([asset, citers]): [string, string[]] => [asset, [...citers].sort()]),
  )
  return { assets, index: { uses, usedBy: sorted } }
}

/** Everything `asset` uses, directly or through what it uses, itself left out. */
export function dependenciesOf(index: ReferenceIndex, asset: string): string[] {
  const seen = new Set<string>([asset])
  const queue = [asset]
  while (queue.length) {
    const next = queue.shift() ?? ''
    for (const used of index.uses.get(next) ?? [])
      if (!seen.has(used)) {
        seen.add(used)
        queue.push(used)
      }
  }
  seen.delete(asset)
  return [...seen]
}
