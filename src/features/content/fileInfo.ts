import { isUnder } from '@shared/domain/folder'
import { heldDocuments } from '@/features/document/documentKinds'
import {
  assetBytes,
  assetOf,
  dependenciesOf,
  jsonStrings,
  referenceIndex,
  referenceKindOf,
  type ProjectAssets,
  type ReferenceKind,
} from '@/project/references'
import { documentKind } from '@/project/storedPaths'
import { basename, normalizePath, type FileKind, type FileSystem } from '@/vfs/types'

/** One asset a file cites, or one that cites it: where it is and what it is. */
export type FileReference = { path: string; type: ReferenceKind; bytes: number }

/**
 * Everything the editor knows about one entry — ADS's file information (`useFileInfo`), with
 * its references both ways (what uses it, what it uses) and the Size Map's total.
 */
export type FileInfo = {
  /** The asset: a compiled model's folder for any file it holds. */
  path: string
  name: string
  /** What it is on disk. A model is a folder there, and one asset everywhere else. */
  kind: FileKind
  type: ReferenceKind | 'folder'
  /** A file's bytes, a model's whole folder; null for a folder, which this does not total. */
  bytes: number | null
  /** Milliseconds since the epoch; 0 where the store keeps none. */
  modified: number
  usedBy: FileReference[]
  /** Whether it is a document of the editor, the only kind of file that can cite another. */
  document: boolean
  uses: FileReference[]
  /** Its bytes and those of everything it uses, through what that uses; null for a folder. */
  totalBytes: number | null
}

const referenceTo = (assets: ProjectAssets, path: string): FileReference => ({
  path,
  type: referenceKindOf(assets, path),
  bytes: assetBytes(assets, path),
})

/**
 * What `path` is and who uses it, or null when nothing is there. `held`: the documents read before
 * their files — every one the editor holds, the open scene and each document, unsaved edits
 * included.
 */
export async function fileInfoOf(
  fs: FileSystem,
  path: string,
  held: ReadonlyMap<string, unknown> = heldDocuments(),
): Promise<FileInfo | null> {
  const clean = normalizePath(path)
  const entry = clean ? await fs.stat(clean) : null
  if (!entry) return null
  const { assets, index } = await referenceIndex(fs, held)
  const asset = assetOf(assets, clean)
  if (!asset)
    return {
      path: clean,
      name: basename(clean),
      kind: entry.kind,
      type: entry.kind === 'folder' ? 'folder' : referenceKindOf(assets, clean),
      bytes: entry.kind === 'folder' ? null : entry.size,
      modified: entry.modified,
      usedBy: [],
      document: false,
      uses: [],
      totalBytes: entry.kind === 'folder' ? null : entry.size,
    }
  const model = assets.models.includes(asset)
  const own = assetBytes(assets, asset)
  const modified = model
    ? Math.max(
        0,
        ...[...assets.files.values()].filter(f => isUnder(f.path, asset)).map(f => f.modified),
      )
    : (assets.files.get(asset)?.modified ?? entry.modified)
  const deep = dependenciesOf(index, asset)
  return {
    path: asset,
    name: basename(asset),
    kind: model ? 'folder' : 'file',
    type: referenceKindOf(assets, asset),
    bytes: own,
    modified,
    usedBy: (index.usedBy.get(asset) ?? []).map(one => referenceTo(assets, one)),
    document: !model && documentKind(asset) !== null,
    uses: (index.uses.get(asset) ?? []).map(one => referenceTo(assets, one)),
    totalBytes: deep.reduce((sum, one) => sum + assetBytes(assets, one), own),
  }
}

/** The assets an actor cites: every string of it that names one, in the order it holds them. */
export function actorAssets(assets: ProjectAssets, actor: unknown): string[] {
  const found: string[] = []
  for (const text of jsonStrings(actor)) {
    const asset = assetOf(assets, text)
    if (asset && !found.includes(asset)) found.push(asset)
  }
  return found
}

/**
 * Whether an actor names `asset` — a file by its path, a model by its manifest or anything in its
 * folder. Synchronous, from the strings alone: the Content Browser's menu greys its row on it.
 */
export function actorCites(actor: unknown, asset: { path: string; manifest?: string }): boolean {
  return jsonStrings(actor).some(text => {
    const clean = text.replace(/^\/+/, '')
    return asset.manifest
      ? clean === asset.path || isUnder(clean, asset.path)
      : clean === asset.path
  })
}
