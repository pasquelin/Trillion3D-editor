import type { PathChange } from '@shared/domain/fileOp'
import { foldForFileName } from '@shared/domain/fileName'
import { isAtOrUnder, isUnder } from '@shared/domain/folder'
import {
  DEFAULT_ROLE_PATHS,
  FOLDER_ROLES,
  isFolderRole,
  preferredRoleFolder,
  ROLE_MARKER,
  type FolderRole,
  type RoleFolders,
} from '@shared/domain/folderRole'
import { INDEX_FOLDER } from '@shared/domain/project'
import { MODEL_SETTINGS_FILE, NATIVE_FOLDER } from '@/model/compiledModel'
import { isModelSource, LEGACY_PROJECT_FILE, PROJECT_FILE, sourceModelName } from '@/model/project'
import { COLLECTIONS_FILE } from '@/project/collections'
import { isLegacyManifest, isLegacyPath, migratedPath } from '@/project/layoutMigration'
import { isPathLike, type Follow } from '@/project/storedPaths'
import { basename, decoder, dirname, joinPath, projectPathOf, type FileSystem } from '@/vfs/types'
import { numbering, splitName } from './fileOps'
import type { ZippedProject } from './zip'

/**
 * A project zip laid into the open project rather than opened as one: each file under its role's
 * folder there, the zip's manifest and the project's own records left out, and nothing of the
 * project written over — a name it holds already gives the zip's entry a number (`lamp 2.glb`),
 * and every path the zip's documents store follows.
 */

/** What only a project has once: its manifest and its records, never the zip's to lay. */
const PROJECT_ONLY = new Set([PROJECT_FILE, LEGACY_PROJECT_FILE, COLLECTIONS_FILE])

const isProjectOnly = (path: string): boolean =>
  PROJECT_ONLY.has(path) || basename(path) === ROLE_MARKER || isUnder(path, INDEX_FOLDER)

/**
 * The folder each role has in the zip: the one its marker names, else its default folder when the
 * zip has one that no marker gave another role — a zip made by hand carries no marker.
 */
export function zipRoleFolders(files: ReadonlyMap<string, Uint8Array>): RoleFolders {
  const roles: RoleFolders = {}
  for (const [path, data] of files) {
    const folder = dirname(path)
    if (basename(path) !== ROLE_MARKER || !folder) continue
    const role = decoder.decode(data).trim()
    // Two markers of one role: the folder a project's opening takes (`preferredRoleFolder`).
    if (isFolderRole(role)) {
      const rival = roles[role]
      roles[role] = rival === undefined ? folder : preferredRoleFolder(rival, folder)
    }
  }
  const marked = new Set(Object.values(roles))
  const paths = [...files.keys()]
  for (const role of FOLDER_ROLES) {
    const folder = DEFAULT_ROLE_PATHS[role]
    if (
      roles[role] === undefined &&
      !marked.has(folder) &&
      paths.some(path => isUnder(path, folder))
    )
      roles[role] = folder
  }
  return roles
}

/** A zip's folder, as a tree of names: null for a file. */
type Tree = Map<string, Tree | null>

function treeOf(files: Iterable<string>, folders: Iterable<string>): Tree {
  const root: Tree = new Map()
  const reach = (path: string, file: boolean) => {
    let at = root
    const parts = path.split('/')
    parts.forEach((part, index) => {
      if (file && index === parts.length - 1) {
        at.set(part, null)
        return
      }
      const held = at.get(part)
      const next = held instanceof Map ? held : new Map<string, Tree | null>()
      at.set(part, next)
      at = next
    })
  }
  for (const path of folders) if (path) reach(path, false)
  for (const path of files) reach(path, true)
  return root
}

/** A compiled model's folder of the zip: one entry, kept whole, never merged into another. */
const isModelTree = (tree: Tree): boolean =>
  tree.get(NATIVE_FOLDER) instanceof Map || tree.has(MODEL_SETTINGS_FILE)

async function isModelFolder(fs: FileSystem, folder: string): Promise<boolean> {
  const [native, settings] = await Promise.all([
    fs.stat(joinPath(folder, NATIVE_FOLDER)),
    fs.stat(joinPath(folder, MODEL_SETTINGS_FILE)),
  ])
  return native?.kind === 'folder' || settings !== null
}

/**
 * The names an entry takes in its folder: its own, and for a model's source the folder its compile
 * writes (`Lamp` beside `Lamp.glb`) — a source and its model are renamed together, or a scene of
 * the zip would name the project's model of that name.
 */
const namesOf = (folder: string, name: string, file: boolean): string[] =>
  file && isModelSource(joinPath(folder, name)) ? [name, sourceModelName(name)] : [name]

/** What groups entries renamed together: a file's name without its extension, a folder's name. */
const stemOf = (name: string, file: boolean): string => (file ? splitName(name)[0] : name)

/**
 * A change of name planned, and whether it names a file — a folder is followed by what it holds —
 * or the model folder a source compiles to, which the zip does not carry (`unseen`).
 */
type Rename = PathChange & { file: boolean; unseen?: boolean }

/**
 * The names the zip's entries under `at` take: a folder the project holds too is merged into,
 * unless either is a compiled model; any other entry whose names the project already holds takes
 * the first free number, with its group.
 */
async function resolveFolder(fs: FileSystem, at: string, tree: Tree, out: Rename[]): Promise<void> {
  const open = await fs.list(at).catch(() => [])
  const taken = new Set<string>()
  const openFolders = new Map<string, string>()
  for (const entry of open) {
    for (const name of namesOf(at, entry.name, entry.kind === 'file'))
      taken.add(foldForFileName(name))
    if (entry.kind === 'folder') openFolders.set(foldForFileName(entry.name), entry.path)
  }
  const groups = new Map<string, [string, Tree | null][]>()
  for (const [name, child] of tree) {
    const there = openFolders.get(foldForFileName(name))
    if (child && there !== undefined && !isModelTree(child) && !(await isModelFolder(fs, there))) {
      await resolveFolder(fs, joinPath(at, name), child, out)
      continue
    }
    const stem = foldForFileName(stemOf(name, child === null))
    groups.set(stem, [...(groups.get(stem) ?? []), [name, child]])
  }
  const zipNames = new Set(
    [...tree].flatMap(([name, child]) => namesOf(at, name, child === null)).map(foldForFileName),
  )
  for (const members of groups.values()) {
    const [first] = members
    const names = members.flatMap(([name, child]) => namesOf(at, name, child === null))
    if (!first || !names.some(name => taken.has(foldForFileName(name)))) continue
    for (let count = numbering(first[0], first[1] === null).first; ; count += 1) {
      const renamed = members.map(([name, child]) => ({
        name,
        file: child === null,
        to: numbering(name, child === null).at(count),
      }))
      const landing = renamed.flatMap(({ to, file }) => namesOf(at, to, file)).map(foldForFileName)
      if (landing.some(name => taken.has(name) || zipNames.has(name))) continue
      for (const { name, file, to } of renamed) {
        out.push({ from: joinPath(at, name), to: joinPath(at, to), file })
        // The model its source compiles to, which the zip may not carry: its scenes name it.
        if (file && isModelSource(joinPath(at, name)) && !tree.has(sourceModelName(name)))
          out.push({
            from: joinPath(at, sourceModelName(name)),
            to: joinPath(at, sourceModelName(to)),
            file: false,
            unseen: true,
          })
      }
      landing.forEach(name => zipNames.add(name))
      break
    }
  }
}

/**
 * Where a path goes once `changes` are made, the deepest first: a folder's content goes with it, a
 * file (`file`) alone. The folder itself only for a folder entry (`itself`): a document's string
 * that spells a folder's bare name is a label, not a path into it.
 */
function remapper(
  changes: readonly (PathChange & { file?: boolean })[],
  itself = false,
): (path: string) => string {
  const deepestFirst = [...changes].sort((one, other) => other.from.length - one.from.length)
  return path => {
    const change = deepestFirst.find(({ from, file }) =>
      file ? path === from : itself ? isAtOrUnder(path, from) : isUnder(path, from),
    )
    if (!change) return path
    return path === change.from
      ? change.to
      : joinPath(change.to, path.slice(change.from.length + 1))
  }
}

type ZipMergePlan = {
  /** Each file of the zip laid, by where it lands in the project, and its bytes. */
  files: Map<string, { from: string; data: Uint8Array }>
  /** The zip's empty folders, where they land. */
  folders: string[]
  /** The zip's entries that took a number, a name the project held already. */
  renamed: PathChange[]
  /** What a string of the zip's documents names in the project. */
  follow: Follow
}

/**
 * Where each file of `zip` goes in the project `fs` holds: under that project's folder of its role
 * (`folderOf`, which lays one the project lacks), a zip of the old layout (`Content/…`) migrated
 * as it would be at its opening, and numbered past what the project holds.
 */
export async function planZipMerge(
  fs: FileSystem,
  zip: ZippedProject,
  folderOf: (role: FolderRole) => Promise<string>,
  projectRoles: RoleFolders,
): Promise<ZipMergePlan> {
  const kept = [...zip.files].filter(([path]) => !isProjectOnly(path))
  const onlyLegacy = zip.files.has(LEGACY_PROJECT_FILE) && !zip.files.has(PROJECT_FILE)
  const manifestName = onlyLegacy ? LEGACY_PROJECT_FILE : PROJECT_FILE
  const legacy = isLegacyManifest(manifestName, zip.project)

  // The zip's role folders, each to the project's, the deepest first: a role inside another's.
  const roles = legacy ? {} : zipRoleFolders(zip.files)
  const moves: PathChange[] = []
  for (const role of FOLDER_ROLES) {
    const folder = roles[role]
    if (
      folder &&
      (kept.some(([path]) => isUnder(path, folder)) ||
        zip.folders.some(path => isUnder(path, folder)))
    )
      moves.push({ from: folder, to: await folderOf(role) })
  }
  // A role folder's own entry lands as the project's folder; a string naming it stays a label.
  const placer = (itself: boolean) => {
    const moved = remapper(moves, itself)
    return (path: string): string =>
      legacy ? (migratedPath(path, projectRoles) ?? path) : moved(path)
  }
  const place = placer(false)

  const placed = kept.map(([path, data]) => ({ from: path, at: place(path), data }))
  const folders = zip.folders.filter(path => !isProjectOnly(path)).map(placer(true))
  const renames: Rename[] = []
  await resolveFolder(
    fs,
    '',
    treeOf(
      placed.map(file => file.at),
      folders,
    ),
    renames,
  )
  // An entry renamed is followed by its own path too — a model named by its folder —; a role
  // folder's bare name stays a label (`place`).
  const rename = remapper(renames, true)

  const follow: Follow = text => {
    const clean = isPathLike(text) ? projectPathOf(text) : null
    if (!clean) return undefined
    // In a zip of the old layout, only what names that layout moves with it.
    const next = rename(legacy && !isLegacyPath(clean) ? clean : place(clean))
    return next === clean ? undefined : next
  }

  return {
    files: new Map(placed.map(file => [rename(file.at), { from: file.from, data: file.data }])),
    folders: folders.map(rename),
    renamed: renames.filter(({ unseen }) => !unseen).map(({ from, to }) => ({ from, to })),
    follow,
  }
}
