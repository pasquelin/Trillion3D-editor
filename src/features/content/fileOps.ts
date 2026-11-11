import { isAtOrUnder, isHiddenEntry, isUnder } from '@shared/domain/folder'
import { cachedOn } from '@/engines/core/cachedOn'
import { kept } from '@/helpers/format'
import {
  KIND_ROLES,
  TRASH,
  assetKindOf,
  documentExtensionOf,
  safeFileName,
  type AssetKind,
} from '@/model/project'
import {
  MODEL_SETTINGS_FILE,
  NATIVE_FOLDER,
  compiledManifestIn,
  compiledSourceIn,
  isCompiledManifest,
} from '@/model/compiledModel'
import { goingWith, moveFiles, takenFor, type MoveOutcome, type Standing } from '@/project/fileOps'
import { folderFor } from '@/project/roleFolders'
import type { FileChange } from '@/stores/project'
import { documentFace } from './kindStyle'
import { landedWrites, untilFilesChange, type FilesPatch } from '@/project/untilFilesChange'
import type { PathChange } from '@shared/domain/fileOp'
import { exportedFaces } from '@shared/domain/skybox'
import {
  basename,
  dirname,
  joinPath,
  normalizePath,
  type FileEntry,
  type FileSystem,
} from '@/vfs/types'

/** The project's files as the Content Browser and agents see them: plain operations on a store. */

/** What an entry is, for its icon and for what a double-click does: an asset kind, or a folder. */
export type EntryKind = AssetKind | 'folder'
export type ListedEntry = FileEntry & {
  asset: EntryKind
  /**
   * Set on a compiled model's folder listed as one asset (`groupModels`), which is then a `file`
   * to every surface that browses: the manifest a model actor draws.
   */
  manifest?: string
  /** Set beside `manifest` once its compile recorded it: the file the model was compiled from. */
  source?: string
}

/** The path a scene, another panel and an agent take for an entry: a compiled model's manifest. */
export const assetPathOf = (entry: ListedEntry): string => entry.manifest ?? entry.path

/**
 * Where a file of this kind lands when nobody named a folder: its role's, laid down if gone, in
 * `fs` when given (`folderFor`).
 */
export async function landingFolder(kind: AssetKind, fs?: FileSystem): Promise<string> {
  const role = KIND_ROLES[kind]
  return role ? folderFor(role, fs) : ''
}

/**
 * Where a dropped folder lands: with its models when it holds one (a glTF and its textures stay
 * together), else with the one kind all its files share, else at the project root.
 */
export async function groupLandingFolder(paths: readonly string[]): Promise<string> {
  const kinds = new Set(paths.map(assetKindOf))
  if (kinds.has('model')) return landingFolder('model')
  const [only] = kinds
  return kinds.size === 1 && only ? landingFolder(only) : ''
}

export const isInTrash = (path: string): boolean => isAtOrUnder(path, TRASH)

/**
 * The folders the layout stands on. A role's folder is not one of them: its marker travels with
 * it, so it may be renamed or moved and go on serving, as in ADS.
 */
export const isFixedFolder = (path: string): boolean => path === '' || path === TRASH

/**
 * Whether the editor keeps `path` for itself — a dotted segment, as ADS's `isStudioPrivate` reads
 * it: `.project.json`, the role markers, `.index/`. The trash is dotted too, and is the one shown,
 * as itself.
 */
export const isPrivatePath = (path: string): boolean =>
  normalizePath(path)
    .split('/')
    .some((part, at) => isHiddenEntry(part) && !(at === 0 && part === TRASH))

/**
 * Whether an entry may be dragged, renamed or trashed: neither a fixed folder, nor anything in the
 * trash or the editor's own — `.project.json` among them.
 */
export const isMovable = (path: string): boolean =>
  !isFixedFolder(path) && !isInTrash(path) && !isPrivatePath(path)

/**
 * `brick.png` → `['brick', '.png']`; a document keeps its double extension: `['Main', '.scene.json']`,
 * `['HUD', '.ui.json']` — cut at the last dot, a copy came out `HUD.ui 2.json`.
 */
export function splitName(name: string): [string, string] {
  const compound = documentExtensionOf(name)
  if (compound) return [name.slice(0, -compound.length), compound]
  const dot = name.lastIndexOf('.')
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
}

/**
 * The name typed for an entry, given to its file: a document is renamed by its title and keeps the
 * extension its glyph says, which the field does not show; any other entry by its whole name, as
 * in ADS. Null when there is nothing to rename: a blank name, or the one it has.
 */
export function renamedFileName(name: string, kind: EntryKind, typed: string): string | null {
  if (!typed.trim()) return null
  const renamed = `${safeFileName(typed)}${documentFace(kind) ? splitName(name)[1] : ''}`
  return renamed === name ? null : renamed
}

/**
 * How a copy of `name` is numbered: the first number it takes — `brick` 2, `brick 2` 3 — and its
 * name at a number, `brick 3.png`. A folder's name (`file` false) has no extension.
 */
export function numbering(
  name: string,
  file = true,
): { first: number; at: (count: number) => string } {
  const [stem, extension] = file ? splitName(name) : [name, '']
  const held = /^(.*) (\d+)$/.exec(stem)
  const base = held?.[1] ?? stem
  return {
    first: held ? Number(held[2]) + 1 : 2,
    at: count => `${base} ${count}${extension}`,
  }
}

/**
 * A path nothing occupies yet: `path` itself, else `brick 2.png`, `brick 3.png`… — `taken` says
 * what occupies one: a file on the disk (`onDisk`), or one landing beside it with it (`takenFor`).
 */
export async function freePath(taken: Standing, path: string): Promise<string> {
  const clean = normalizePath(path)
  if (!(await taken(clean))) return clean
  const { first, at } = numbering(basename(clean))
  let count = first
  for (;;) {
    const candidate = joinPath(dirname(clean), at(count))
    if (!(await taken(candidate))) return candidate
    count += 1
  }
}

type ListOptions = {
  recursive?: boolean
  includeTrash?: boolean
  /** The editor's own entries too (`isPrivatePath`): what a zip of the project must carry. */
  includePrivate?: boolean
  /**
   * A compiled model's folder as ONE entry, what it holds left out: how the browser and agents
   * read a project. A zip and an export want every file, and leave it off.
   */
  groupModels?: boolean
}

type Compile = { manifest: FileEntry; source?: string | undefined }

/** A folder's compile, if it holds one: its manifest, and the source it recorded. */
async function compileIn(fs: FileSystem, folder: string): Promise<Compile | null> {
  const manifest = await compiledManifestIn(fs, folder)
  return manifest && { manifest, source: await compiledSourceIn(fs, folder) }
}

/** What a walk reads of a folder gone under it. */
const GONE = Symbol('gone')

/**
 * What `read` finds in `folder`, or `GONE` once the folder went while a walk read it — a move or a
 * delete under way, whose last step takes the old folder: left out of that walk rather than failing
 * it, as `list` leaves out a file gone between its listing and its read. The change that took it
 * has the walk read again. A folder still there throws as it did.
 */
async function unlessGone<T>(
  fs: FileSystem,
  folder: string,
  read: () => Promise<T>,
): Promise<T | typeof GONE> {
  try {
    return await read()
  } catch (error) {
    const there = await fs.stat(folder).catch(() => null)
    if (there?.kind === 'folder') throw error
    return GONE
  }
}

/** A compiled model's folder, as the one asset it is: named by its folder, dated by its manifest. */
const modelEntry = (folder: FileEntry, { manifest, source }: Compile): ListedEntry => ({
  ...folder,
  kind: 'file',
  size: 0,
  modified: manifest.modified,
  asset: 'model',
  manifest: manifest.path,
  ...(source === undefined ? {} : { source }),
})

/**
 * Lists a folder (or everything under it), `.trash` left out unless asked for or listed, and the
 * editor's own entries — the role markers, `.index/` — always, unless asked for. A folder listed
 * by name is read whole, a compiled model's included: that is how its inside is asked for.
 */
export async function listEntries(
  fs: FileSystem,
  dir: string,
  {
    recursive = false,
    includeTrash = false,
    includePrivate = false,
    groupModels = false,
  }: ListOptions = {},
): Promise<ListedEntry[]> {
  const root = normalizePath(dir)
  const keepTrash = includeTrash || isInTrash(root)
  const shown = (entry: FileEntry): boolean =>
    (keepTrash || !isInTrash(entry.path)) && (includePrivate || !isPrivatePath(entry.path))
  const listed = (entry: FileEntry): ListedEntry => ({
    ...entry,
    asset: entry.kind === 'folder' ? 'folder' : assetKindOf(entry.path),
  })
  if (!recursive) {
    const entries = (await fs.list(root)).filter(shown)
    const manifests = await Promise.all(
      entries.map(entry =>
        groupModels && entry.kind === 'folder' ? compileIn(fs, entry.path) : null,
      ),
    )
    return entries.map((entry, at) => {
      const manifest = manifests[at]
      return manifest ? modelEntry(entry, manifest) : listed(entry)
    })
  }
  const out: ListedEntry[] = []
  const gone = new Set<number>()
  // Breadth first, each depth's folders listed together; their entries are taken in the order
  // the folders were found, so the result reads as a one-at-a-time walk would. A folder is told
  // for a model once its own entries are read, the compiler's `native/` among them, rather than
  // by a lookup of `native/` in every folder, refused in all but the models.
  let level: { path: string; at: number }[] = [{ path: root, at: -1 }]
  while (level.length) {
    // The folder asked for is listed or fails: only what the walk found under it may have gone.
    const children = await Promise.all(
      level.map(folder =>
        folder.at < 0
          ? fs.list(folder.path)
          : unlessGone(fs, folder.path, () => fs.list(folder.path)),
      ),
    )
    const manifests = await Promise.all(
      level.map((folder, index) => {
        const found = children[index]
        return groupModels && folder.at >= 0 && found !== GONE && found?.some(isNativeFolder)
          ? unlessGone(fs, folder.path, () => compileIn(fs, folder.path))
          : null
      }),
    )
    const next: typeof level = []
    level.forEach((folder, index) => {
      const found = children[index]
      const manifest = manifests[index]
      if (found === GONE || manifest === GONE) return void gone.add(folder.at)
      const own = out[folder.at]
      if (manifest && own) return void (out[folder.at] = modelEntry(own, manifest))
      for (const entry of (found ?? []).filter(shown)) {
        out.push(listed(entry))
        if (entry.kind === 'folder') next.push({ path: entry.path, at: out.length - 1 })
      }
    })
    level = next
  }
  return gone.size ? out.filter((_, at) => !gone.has(at)) : out
}

const isNativeFolder = (entry: FileEntry): boolean =>
  entry.kind === 'folder' && entry.name === NATIVE_FOLDER

type Listing = readonly ListedEntry[]

/** What a listing holds, read once per listing: its entries by path, its compiled models. */
type ListingHolds = { paths: ReadonlySet<string>; models: readonly string[] }

const holdsOf = new WeakMap<Listing, ListingHolds>()

/**
 * The listing after `changes`, walked again only when it must be. A change inside a compiled model
 * the listing holds as one entry — a compile's pages — changes no entry of it, unless it touches
 * what makes the folder a model: a manifest, `native/`, a cache. A file rewritten where the listing
 * holds it is read again in its place: a stat, not a list per folder of the project.
 */
const keptListing: FilesPatch<Listing> = async (listing, changes, fs) => {
  const { paths, models } = cachedOn(holdsOf, listing, () => ({
    paths: new Set(listing.map(entry => entry.path)),
    models: listing.flatMap(entry => (entry.manifest ? [entry.path] : [])),
  }))
  const inert = ({ path, kind }: FileChange): boolean => {
    const model = models.find(folder => isUnder(path, folder))
    // Its settings say which source it is the model of, which the listing holds.
    if (!model || isCompiledManifest(path) || path === joinPath(model, MODEL_SETTINGS_FILE))
      return false
    const native = joinPath(model, NATIVE_FOLDER)
    return kind === 'write' || (path !== native && dirname(path) !== native)
  }
  const moved = changes.filter(change => !inert(change))
  if (moved.length === 0) return listing
  if (!moved.every(({ path, kind }) => kind === 'write' && paths.has(path))) return null
  const landed = await landedWrites(moved, fs)
  // Gone again, or a folder now: only a walk says what stands there.
  if ([...landed.values()].some(entry => entry?.kind !== 'file')) return null
  return listing.map(entry => {
    const read = landed.get(entry.path)
    return read ? { ...entry, ...read, path: entry.path } : entry
  })
}

// The trash walked too, a few files: one walk serves the browser with it and without.
const wholeProject = untilFilesChange(
  fs => listEntries(fs, '', { recursive: true, includeTrash: true, groupModels: true }),
  keptListing,
)
const outOfTrash = new WeakMap<Listing, Listing>()

/**
 * Everything in the project as the Content Browser lists it, a compiled model as one entry: walked
 * once per change of the project's files, whoever asks. Shared: never changed in place.
 */
export async function projectListing(fs: FileSystem, includeTrash = false): Promise<Listing> {
  const everything = await wholeProject(fs)
  if (includeTrash) return everything
  return cachedOn(outOfTrash, everything, () => everything.filter(entry => !isInTrash(entry.path)))
}

/**
 * The source a model stands for, where it stands now: the file beside it, as an import leaves it,
 * or beside it in the trash, where the two went together. A source elsewhere is a file of its own:
 * in sight, kept when the model goes.
 */
function sourceBeside(model: ListedEntry): string | null {
  if (!model.source) return null
  const original = originalPathOf(model.path)
  if (dirname(model.source) !== dirname(original ?? model.path)) return null
  return original === null
    ? model.source
    : `${model.path.slice(0, -original.length)}${model.source}`
}

const browsableOf = new WeakMap<Listing, Listing>()

/**
 * The listing the Content Browser shows: a model and the file beside it it was compiled from are
 * one asset, the model. The source is still needed to compile it again, and of no use to look at.
 */
export async function browsableListing(fs: FileSystem, includeTrash = false): Promise<Listing> {
  const listing = await projectListing(fs, includeTrash)
  return cachedOn(browsableOf, listing, () => {
    const sources = new Set(listing.flatMap(entry => sourceBeside(entry) ?? []))
    return listing.filter(entry => !sources.has(entry.path))
  })
}

/** The sources of the models among `moved`, where the listing still holds them. */
export function sourcesMovingWith(listing: Listing, moved: readonly string[]): string[] {
  const known = new Set(listing.map(entry => entry.path))
  const sources = listing
    .filter(entry => moved.some(path => isAtOrUnder(entry.path, path)))
    .flatMap(entry => sourceBeside(entry) ?? [])
  return [...new Set(sources)].filter(source => known.has(source))
}

/** The sources that leave with `going`: hidden behind a model, unless another still records it. */
export function sourcesGoingWith(listing: Listing, going: readonly string[]): string[] {
  const staying = listing.filter(
    entry => entry.source && !going.some(path => isAtOrUnder(entry.path, path)),
  )
  const kept = new Set(staying.map(entry => entry.source))
  return sourcesMovingWith(listing, going).filter(source => !kept.has(source))
}

/**
 * The models whose source came back under another name, its place having been taken meanwhile,
 * and that name: their settings must say it. `listing` is as it stood before the restore.
 */
export function sourcesRenamedBack(
  listing: Listing,
  done: readonly PathChange[],
): { model: string; source: string }[] {
  return listing.flatMap(entry => {
    const source = done.find(change => change.from === sourceBeside(entry))
    const model = done.find(change => isAtOrUnder(entry.path, change.from))
    return source?.to && model?.to && source.to !== entry.source
      ? [{ model: `${model.to}${entry.path.slice(model.from.length)}`, source: source.to }]
      : []
  })
}

const foldersOf = new WeakMap<Listing, readonly string[]>()

/**
 * Every folder of the project, root first: what the folder tree draws. A model is none. The same
 * listing answers the same list, so the tree is not drawn again for a change it does not show.
 */
export async function listFolders(
  fs: FileSystem,
  includeTrash: boolean,
): Promise<readonly string[]> {
  const entries = await projectListing(fs, includeTrash)
  return cachedOn(foldersOf, entries, () =>
    entries.filter(entry => entry.kind === 'folder').map(entry => entry.path),
  )
}

const facesOf = new WeakMap<Listing, ReadonlySet<string>>()

/** What is said of the faces while the project is unread: none known. */
export const NO_FACES: ReadonlySet<string> = new Set()

/**
 * The faces of the skies an export wrote across the project (`exportedFaces`), the trash's
 * included: what opens as a picture rather than as its sky (`opensAsSky`). Read once per listing.
 */
export async function projectFaces(fs: FileSystem): Promise<ReadonlySet<string>> {
  const entries = await projectListing(fs, true)
  return cachedOn(facesOf, entries, () => exportedFaces(entries.map(entry => entry.path)))
}

type ListingIndex = {
  byPath: ReadonlyMap<string, ListedEntry>
  children: ReadonlyMap<string, readonly ListedEntry[]>
}

const indexes = new WeakMap<Listing, ListingIndex>()

function indexOf(listing: Listing): ListingIndex {
  const byPath = new Map<string, ListedEntry>()
  const children = new Map<string, ListedEntry[]>()
  for (const entry of listing) {
    byPath.set(entry.path, entry)
    const parent = dirname(entry.path)
    const siblings = children.get(parent)
    if (siblings) siblings.push(entry)
    else children.set(parent, [entry])
  }
  return { byPath, children }
}

const NO_ENTRIES: Listing = []

/**
 * What a listing says of the folder the browser stands in: its entries, as `listEntries` lists
 * that folder; the compiled model it is or lies in, the outermost — a folder never stood in; or
 * null when it is gone.
 */
export function browsedIn(
  listing: Listing,
  folder: string,
): { entries: Listing } | { model: string } | null {
  const { byPath, children } = cachedOn(indexes, listing, () => indexOf(listing))
  const parts = folder.split('/')
  for (let at = 1; at <= parts.length; at++) {
    const holder = byPath.get(parts.slice(0, at).join('/'))
    if (holder?.manifest) return { model: holder.path }
  }
  if (folder && byPath.get(folder)?.kind !== 'folder') return null
  return { entries: children.get(folder) ?? NO_ENTRIES }
}

/** The listing's files as pickers offer them, sorted, and each kind a picker asked for. */
type SortedFiles = { paths: readonly string[]; byKey: Map<string, readonly string[]> }

const sortedOf = new WeakMap<Listing, SortedFiles>()

/** The last sorted listing read, kept for a picker that mounts: it draws with it at once. */
let lastSorted: { fs: FileSystem; sorted: SortedFiles } | null = null

async function sortedFiles(fs: FileSystem): Promise<SortedFiles> {
  const listing = await projectListing(fs)
  const sorted = cachedOn(sortedOf, listing, () => ({
    paths: listing
      .filter(entry => entry.kind === 'file')
      .map(assetPathOf)
      .sort((a, b) => a.localeCompare(b)),
    byKey: new Map(),
  }))
  lastSorted = { fs, sorted }
  return sorted
}

/** The files of one kind, filtered once per listing for every picker that names the kind `key`. */
const kindOf = (sorted: SortedFiles, wanted: (path: string) => boolean, key: string) =>
  kept(sorted.byKey, key, () => sorted.paths.filter(wanted))

/**
 * `projectPathsKept` from the last listing read, without waiting: null before the first. It may
 * be a change behind — what a picker shows the frame it mounts, until its own read lands.
 */
export const projectPathsSeen = (
  fs: FileSystem,
  wanted: (path: string) => boolean,
  key: string,
): readonly string[] | null =>
  lastSorted?.fs === fs ? kindOf(lastSorted.sorted, wanted, key) : null

/**
 * The files of the project that `wanted` keeps, none from the trash nor from inside a compiled
 * model, whose cache is hundreds of the compiler's files: a listing of one kind. A compiled model
 * is its manifest (`assetPathOf`), what a model picker offers and a scene names.
 */
export async function projectPathsWhere(
  fs: FileSystem,
  wanted: (path: string) => boolean,
): Promise<string[]> {
  return (await sortedFiles(fs)).paths.filter(wanted)
}

/**
 * `projectPathsWhere` for a picker: `key` names what `wanted` keeps, and every picker naming it
 * shares one list, filtered once per change of the project's files and the same list until then.
 */
export async function projectPathsKept(
  fs: FileSystem,
  wanted: (path: string) => boolean,
  key: string,
): Promise<readonly string[]> {
  return kindOf(await sortedFiles(fs), wanted, key)
}

/** The paths of a list with those inside another of the list left out: moving `A` moves `A/b`. */
export function outermost(paths: readonly string[]): string[] {
  const clean = [...new Set(paths.map(normalizePath))]
  return clean.filter(path => !clean.some(other => other !== path && isAtOrUnder(path, other)))
}

/** `2026-11-05_14-03-22`: sortable, and a valid name in every store. */
function trashStamp(now: Date): string {
  const two = (value: number) => String(value).padStart(2, '0')
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
  return `${day}_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`
}

/**
 * `freePath` for a batch: free of the names the batch has already given too, which are no freer
 * for not being written yet. The name found joins `claimed`.
 */
export async function freePathAmong(
  taken: Standing,
  path: string,
  claimed: Set<string>,
): Promise<string> {
  const free = await freePath(async one => claimed.has(one) || (await taken(one)), path)
  claimed.add(free)
  return free
}

/**
 * Moves files and folders to `.trash/<stamp>/<their path>`, through the editor's one move:
 * nothing is ever erased here, and what names them keeps the name.
 */
export async function moveToTrash(
  fs: FileSystem,
  paths: readonly string[],
  now = new Date(),
): Promise<MoveOutcome> {
  const stamp = trashStamp(now)
  const changes: PathChange[] = []
  for (const from of outermost(paths)) {
    if (!(await fs.stat(from))) throw new Error(`Nothing at ${from}`)
    const to = await freePath(takenFor(fs, goingWith(fs, from)), joinPath(TRASH, stamp, from))
    changes.push({ from, to })
  }
  return moveFiles(fs, changes)
}

/** Where a file of the trash came from: `.trash/<stamp>/Images/a.png` → `Images/a.png`. */
export function originalPathOf(trashed: string): string | null {
  const parts = normalizePath(trashed).split('/')
  return parts[0] === TRASH && parts.length > 2 ? parts.slice(2).join('/') : null
}

/**
 * Removes the trash folders a restore left empty: they held only what went back. One already gone
 * was pruned by an entry restored beside it — a picture and its layers file.
 */
async function pruneTrash(fs: FileSystem, from: string): Promise<void> {
  let dir = dirname(from)
  while (
    dir !== TRASH &&
    isInTrash(dir) &&
    (await fs.stat(dir))?.kind === 'folder' &&
    !(await fs.list(dir)).length
  ) {
    await fs.remove(dir)
    dir = dirname(dir)
  }
}

/**
 * Puts trashed entries back where they were, under a free name when that place is taken again —
 * free for the files that come back with each too (`takenFor`) — through the editor's one move.
 */
export async function restoreFromTrash(
  fs: FileSystem,
  paths: readonly string[],
): Promise<MoveOutcome> {
  const changes: PathChange[] = []
  const claimed = new Set<string>()
  for (const from of outermost(paths)) {
    const original = originalPathOf(from)
    if (!original) throw new Error(`${from} is not an entry of the trash`)
    const to = await freePathAmong(takenFor(fs, goingWith(fs, from)), original, claimed)
    changes.push({ from, to })
  }
  const outcome = await moveFiles(fs, changes)
  for (const { from } of outcome.done) await pruneTrash(fs, from)
  return outcome
}
