import type { PathChange } from '@shared/domain/fileOp'
import { isUnder } from '@shared/domain/folder'
import { folderForRole, type FolderRole, type RoleFolders } from '@shared/domain/folderRole'
import { INDEX_FOLDER } from '@shared/domain/project'
import { isRecord, messageOf } from '@shared/guards'
import { freePathAmong, isInside, originalPathOf } from '@/features/content/fileOps'
import {
  DOCUMENT_EXTENSIONS,
  LEGACY_PROJECT_FILE,
  manifestPathIn,
  PROJECT_FILE,
  SCENE_EXTENSION,
} from '@/model/project'
import { joinPath, normalizePath, readJson, walkEntries, type FileSystem } from '@/vfs/types'
import { moveFiles, onDisk, sameBytes } from './fileOps'
import { resolveRoleFolders, writeRoleCache } from './folderRoles'
import { layProjectRoles } from './roleFolders'
import { isPathLike, rewriteStoredPaths } from './storedPaths'

/**
 * Projects made before the editor took AI Desktop Studio's layout kept everything under
 * `Content/` (`Content/Levels/Main.level.json`). They move to it the first time they open: each
 * file to the folder of its role at the root, `.level.json` to `.scene.json`, and every path a
 * document stores rewritten to follow.
 *
 * One batch of the editor's one move (`fileOps.ts`), then the manifest's: each file copied, read
 * back and compared before its old copy goes, each batch written down first in ADS's move
 * journal, so an opening that stops halfway is finished by the next (`finishMoves`) before this
 * looks again.
 */

/** The folder everything of a project sat in before the roles. */
const LEGACY_CONTENT = 'Content'
const LEGACY_SCENE_EXTENSION = '.level.json'

/** The folders of `Content/` that became a role's; every other one keeps its name, at the root. */
const LEGACY_ROLES = new Map<string, FolderRole>([
  ['Levels', 'scenes'],
  ['Textures', 'image'],
  ['Scripts', 'code'],
  ['Models', 'models'],
  ['Audio', 'audio'],
  ['GUI', 'gui'],
  ['Controls', 'input'],
  ['Animations', 'animations'],
])

/** What the archivers and the Finder leave in a folder, which the OS writes again on its own. */
export const NOISE: ReadonlySet<string> = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini'])

/**
 * A clean path cut in two: `.trash/<stamp>/` and the path it had there, or `''` and the path
 * itself. The trash keeps paths of the layout they left.
 */
function splitTrash(path: string): [string, string] {
  const original = originalPathOf(path)
  return original === null ? ['', path] : [path.slice(0, path.length - original.length), original]
}

/** `path` made clean, or `null` for one climbing out of the project: it names nothing in it. */
function cleanPath(path: string): string | null {
  try {
    return normalizePath(path)
  } catch {
    return null
  }
}

/**
 * Where `path` is in today's layout, or `null` when it names nothing of the old one. `Content`
 * itself is the root (`''`); a role's folder is wherever that role lives in `roles`.
 */
export function migratedPath(path: string, roles: RoleFolders): string | null {
  const clean = cleanPath(path)
  if (clean === null) return null
  const [trash, rest] = splitTrash(clean)
  let moved = rest
  if (isInside(rest, LEGACY_CONTENT)) {
    const [, first = '', ...tail] = rest.split('/')
    const role = LEGACY_ROLES.get(first)
    moved = joinPath(role ? folderForRole(role, roles) : first, ...tail)
  }
  if (moved.toLowerCase().endsWith(LEGACY_SCENE_EXTENSION))
    moved = `${moved.slice(0, -LEGACY_SCENE_EXTENSION.length)}${SCENE_EXTENSION}`
  if (moved === rest) return null
  return trash ? joinPath(trash, moved) : moved
}

/**
 * Whether a string of a document or of an agent's call is a path of the old layout. Held to what
 * a path looks like, so a script's whole text or a picture's base64 that happens to start with
 * « Content/ » is never taken for one.
 */
export function isLegacyPath(text: string): boolean {
  const clean = isPathLike(text) ? cleanPath(text) : null
  if (clean === null) return false
  const [, rest] = splitTrash(clean)
  return isUnder(rest, LEGACY_CONTENT) || rest.toLowerCase().endsWith(LEGACY_SCENE_EXTENSION)
}

/**
 * Whether the project predates today's layout, read off its manifest and never off its folders:
 * a `Content/Models` someone makes today is theirs, and was taken for the old layout — moved
 * away, every document's `Content/…` rewritten — at each opening. Every project of `Content/`
 * kept the old `project.json`, which the migration moves last, once nothing is left behind; a zip
 * of one, imported under today's name, still starts on an old scene (`.level.json`), which no
 * scene of today is.
 */
async function hasLegacyLayout(fs: FileSystem): Promise<boolean> {
  const manifestPath = (await manifestPathIn(fs)) ?? PROJECT_FILE
  if (manifestPath === LEGACY_PROJECT_FILE) return true
  try {
    return isLegacyManifest(manifestPath, await readJson(fs, manifestPath))
  } catch {
    // No readable manifest: opening it fails on its own, with its own reason.
    return false
  }
}

/** The same, read off a manifest in hand: its file's name, and what it holds. */
export function isLegacyManifest(name: string, manifest: unknown): boolean {
  return (
    name === LEGACY_PROJECT_FILE ||
    (isRecord(manifest) &&
      typeof manifest.startLevel === 'string' &&
      manifest.startLevel.toLowerCase().endsWith(LEGACY_SCENE_EXTENSION))
  )
}

/** Removes the folders of the old layout that the move left with no file. */
async function pruneLegacyFolders(fs: FileSystem, folders: readonly string[]): Promise<void> {
  const deepestFirst = [...folders].sort((a, b) => b.split('/').length - a.split('/').length)
  for (const folder of deepestFirst) {
    const entries = await fs.list(folder).catch(() => null)
    if (entries === null) continue
    for (const entry of entries)
      if (entry.kind === 'file' && NOISE.has(entry.name)) await fs.remove(entry.path)
    if (!(await fs.list(folder)).length) await fs.remove(folder)
  }
}

type LayoutMigration = {
  /** Every move the migration made. */
  moves: readonly PathChange[]
  /** The documents whose stored paths were rewritten. */
  rewritten: readonly string[]
  /** Files of the old layout left where they were, and why the first of them was. */
  stuck: readonly string[]
  error: string | null
}

/** The documents whose paths the migration rewrites: the editor's own, and the old scenes. */
const MIGRATED_DOCUMENTS = [...DOCUMENT_EXTENSIONS, LEGACY_SCENE_EXTENSION]

/**
 * Moves a project of the old layout to today's. `null` when there was nothing to do — the case
 * of every project but the first opening of an old one. Never throws over one file: a file that
 * cannot move stays where it was, is reported, and the next opening tries it again.
 */
export async function migrateProjectLayout(fs: FileSystem): Promise<LayoutMigration | null> {
  if (!(await hasLegacyLayout(fs))) return null

  const { roles: found } = await resolveRoleFolders(fs)
  const entries = (await walkEntries(fs)).filter(entry => !isInside(entry.path, INDEX_FOLDER))
  const changes: PathChange[] = []
  const legacyFolders: string[] = []
  let error: string | null = null

  // The manifest takes ADS's dotted name, moved like any file. One already there wins — ADS
  // promotes an old manifest the same way — and the old one is then left as it is. The same
  // bytes there are the copy an opening that stopped made, which the move takes as done.
  const legacy = await fs.stat(LEGACY_PROJECT_FILE)
  const held = await fs.stat(PROJECT_FILE)
  const same =
    held && legacy && sameBytes(await fs.read(PROJECT_FILE), await fs.read(LEGACY_PROJECT_FILE))
  const promotion: PathChange | null =
    legacy?.kind === 'file' && (!held || same)
      ? { from: LEGACY_PROJECT_FILE, to: PROJECT_FILE }
      : null

  // A destination holding OTHER bytes, or already given to another file of the batch, is never
  // written over: the file takes a free name beside it (`Main 2.scene.json`).
  const claimed = new Set<string>()
  for (const entry of entries) {
    const target = migratedPath(entry.path, found)
    if (target === null || NOISE.has(entry.name)) continue
    if (entry.kind === 'file') {
      const there = claimed.has(target) ? null : await fs.stat(target)
      const copied =
        there?.kind === 'file' && sameBytes(await fs.read(target), await fs.read(entry.path))
      const free = !there && !claimed.has(target)
      const to = free || copied ? target : await freePathAmong(onDisk(fs), target, claimed)
      claimed.add(to)
      changes.push({ from: entry.path, to })
      continue
    }
    try {
      // Laid down even when empty: a project's empty `Content/Audio` is part of its layout.
      if (target) await fs.mkdir(target)
      if (isInside(splitTrash(entry.path)[1], LEGACY_CONTENT)) legacyFolders.push(entry.path)
    } catch (failure) {
      error ??= `${entry.path}: ${messageOf(failure)}`
    }
  }

  const planned = new Set(changes.map(({ from }) => from))
  const outcome = await moveFiles(fs, changes, async (_, followed) => {
    const moved = new Map(followed.map(({ from, to }) => [from, to]))
    const follow = (text: string): string | undefined => {
      const clean = isLegacyPath(text) ? cleanPath(text) : null
      if (clean === null) return undefined
      const known = moved.get(clean)
      if (known !== undefined) return known
      // A file that could not move keeps the name its documents give it.
      if (planned.has(clean)) return undefined
      return migratedPath(clean, found) ?? undefined
    }
    // Where the batch left each file, read off the listing rather than a second walk.
    const files = entries
      .filter(entry => entry.kind === 'file')
      .map(entry => moved.get(entry.path) ?? entry.path)
    return rewriteStoredPaths(fs, files, follow, MIGRATED_DOCUMENTS)
  })

  // The old manifest goes last, once nothing is left behind: until then it is what says this
  // project has a layout to finish (`hasLegacyLayout`). Its paths were followed above, in place.
  const promoted =
    promotion && !outcome.failed.length ? await moveFiles(fs, [promotion], async () => []) : null
  const failed = [...outcome.failed, ...(promoted?.failed ?? [])]
  const stuck = failed.map(({ path }) => path)
  const roles = await layProjectRoles(fs, found)
  if (!stuck.length) await pruneLegacyFolders(fs, legacyFolders)
  await writeRoleCache(fs, roles)
  return {
    moves: [...outcome.done, ...(promoted?.done ?? [])],
    rewritten: outcome.rewritten,
    stuck,
    error: failed[0]?.error ?? error,
  }
}

/**
 * What to say where a path of the old layout names nothing — that it moved, and where — or `''`.
 * Told by the door that failed rather than checked over every call, so a path that really exists
 * (a folder someone named `Content` today) is never refused.
 */
export function movedHint(path: string, roles: RoleFolders): string {
  const clean = cleanPath(path)
  if (clean === null || (clean !== LEGACY_CONTENT && !isLegacyPath(clean))) return ''
  const now = migratedPath(clean, roles)
  if (now === null) return ''
  const there = now ? `"${now}"` : 'the project root ("")'
  return ` "${path}" is a path of the old project layout (everything under Content/, scenes as .level.json). This project keeps its folders at its root, found by their role, and its scenes as .scene.json: use ${there}.`
}
