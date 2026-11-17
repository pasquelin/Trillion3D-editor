import { foldForFileName } from '@shared/domain/fileName'
import { isHiddenEntry } from '@shared/domain/folder'
import {
  DEFAULT_ROLE_PATHS,
  FOLDER_ROLES,
  isFolderRole,
  preferredRoleFolder,
  ROLE_MARKER,
  type FolderRole,
  type RoleFolders,
} from '@shared/domain/folderRole'
import { ROLE_CACHE_FILE } from '@shared/domain/project'
import { isRecord } from '@shared/guards'
import { unlessRefused } from '@/stores/project'
import {
  basename,
  dirname,
  joinPath,
  projectPathOf,
  readJson,
  readText,
  writeJson,
  type FileEntry,
  type FileSystem,
} from '@/vfs/types'

/**
 * AI Desktop Studio's folder roles (`main/project/folderRoles.ts`), over the editor's stores: the
 * same marker, the same cache, the same walk, so a folder either application laid down serves the
 * other — renamed or moved in the Finder, it keeps its role.
 */

/** The role a folder claims, or nothing — the one place the marker's bytes are read. */
export async function readMarker(fs: FileSystem, folder: string): Promise<FolderRole | null> {
  // Gone, unreadable, or never there: a marker nobody can open claims nothing.
  const claimed = await readText(fs, joinPath(folder, ROLE_MARKER)).catch(unlessRefused(''))
  // A folder marked before avatars had their name: the avatars' role is the avatars' now.
  const role = claimed.trim() === 'avatars' ? 'avatars' : claimed.trim()
  return isFolderRole(role) ? role : null
}

/**
 * The name the STORE holds for `folder`, which is not always the one asked for: a folder picked
 * on APFS or NTFS folds the case, so a `mkdir` over an existing `scripts/` is a no-op and the
 * editor would go on recording `Scripts` — a folder nothing answers to by that name.
 */
async function heldName(fs: FileSystem, folder: string): Promise<string> {
  const above = dirname(folder)
  const wanted = foldForFileName(basename(folder))
  const entries = await fs.list(above).catch(() => [])
  const found = entries.find(
    entry => entry.kind === 'folder' && foldForFileName(entry.name) === wanted,
  )

  return found === undefined ? folder : joinPath(above, found.name)
}

/** Lays a folder down and says what it is for; answers the folder as the store spells it. */
export async function markRoleFolder(
  fs: FileSystem,
  folder: string,
  role: FolderRole,
): Promise<string> {
  await fs.mkdir(folder)
  const held = await heldName(fs, folder)
  await fs.write(joinPath(held, ROLE_MARKER), `${role}\n`)
  return held
}

/**
 * Where a role missing from the project is laid: its default folder — marked as it stands when it
 * is there already, an old project's `Effects` or a template's `Controls` — or `Effects 2`,
 * `Effects 3`… past a file of that name or a folder another role's marker holds, which a marker
 * written over would take from the role it serves. ADS lays its default whatever holds it; the
 * editor's projects carry more roles, so one folder name can be claimed twice.
 */
export async function freeRoleFolder(fs: FileSystem, role: FolderRole): Promise<string> {
  const folder = DEFAULT_ROLE_PATHS[role]
  for (let copy = 1; ; copy += 1) {
    const candidate = copy === 1 ? folder : `${folder} ${copy}`
    const there = await fs.stat(candidate)
    if (!there) return candidate
    if (there.kind === 'folder') {
      const claim = await readMarker(fs, candidate)
      if (claim === null || claim === role) return candidate
    }
  }
}

/**
 * `absent` is what keeps the walk rare: a role no folder carries has to be REMEMBERED as absent,
 * or every open of a project made before the roles pays a full traversal, for ever.
 */
type RoleCache = { roles: RoleFolders; absent: readonly FolderRole[] }

/**
 * 🛑 A path this cache names is WRITTEN INTO, and the cache arrives off a store anyone may edit —
 * a project received from someone else, a zip, a corrupted file. Held to a project path, never
 * the root itself, never one under a dot.
 */
function isInsideProject(folder: string): boolean {
  const clean = projectPathOf(folder)
  return clean === folder && !clean.split('/').some(isHiddenEntry)
}

function parseCache(read: unknown): RoleCache {
  if (!isRecord(read)) return { roles: {}, absent: [] }

  const roles: RoleFolders = {}
  if (isRecord(read.roles)) {
    for (const [role, folder] of Object.entries(read.roles)) {
      if (isFolderRole(role) && typeof folder === 'string' && isInsideProject(folder)) {
        roles[role] = folder
      }
    }
  }

  const absent = Array.isArray(read.absent) ? read.absent.filter(isFolderRole) : []
  return { roles, absent }
}

// A refused read is no empty cache: that project would seem to hold no role, and `folderFor` would
// save a set of one over its real ones.
const readCache = (fs: FileSystem): Promise<RoleCache> =>
  readJson(fs, ROLE_CACHE_FILE)
    .then(parseCache)
    .catch(unlessRefused({ roles: {}, absent: [] }))

type RoleResolution = { roles: RoleFolders; walked: boolean }

/**
 * Where each role sits, and whether finding out cost a walk. A role nothing carries is left OUT
 * rather than pointed at its default: absent says "nowhere yet", a default says "here", and what
 * is here gets written into.
 *
 * 🛑 The blind spot of remembering an absence: a folder that gains a marker without the editor
 * writing it — a shelf copied in from another project — waits for the next walk.
 */
export async function resolveRoleFolders(fs: FileSystem): Promise<RoleResolution> {
  const cached = await readCache(fs)
  const held: RoleFolders = {}

  await Promise.all(
    FOLDER_ROLES.map(async role => {
      const folder = cached.roles[role]
      if (folder !== undefined && (await readMarker(fs, folder)) === role) held[role] = folder
    }),
  )

  const settled = (role: FolderRole): boolean =>
    held[role] !== undefined || cached.absent.includes(role)
  if (FOLDER_ROLES.every(settled)) return { roles: held, walked: false }

  return { roles: await byWalking(fs, held), walked: true }
}

/**
 * Every folder holding a marker, the dotted ones left out: the trash keeps what was thrown away
 * WITH its marker, and a folder in the trash serves nothing.
 */
async function markedFolders(fs: FileSystem, skip: ReadonlySet<string>): Promise<string[]> {
  const marked: string[] = []
  let level = ['']
  while (level.length) {
    const listed = await Promise.all(
      level.map(folder => fs.list(folder).catch(unlessRefused<FileEntry[]>([]))),
    )
    level = []
    for (const entry of listed.flat()) {
      if (entry.kind === 'folder' && !isHiddenEntry(entry.name)) level.push(entry.path)
      if (entry.kind === 'file' && entry.name === ROLE_MARKER) {
        const folder = dirname(entry.path)
        if (folder && !skip.has(folder)) marked.push(folder)
      }
    }
  }
  return marked
}

/** The roles the cache could not vouch for, looked up where they really are. */
async function byWalking(fs: FileSystem, held: RoleFolders): Promise<RoleFolders> {
  const found: RoleFolders = {}
  const folders = await markedFolders(fs, new Set(Object.values(held)))
  const claims = await Promise.all(folders.map(folder => readMarker(fs, folder)))

  for (const [at, role] of claims.entries()) {
    const folder = folders[at]
    if (role === null || folder === undefined) continue
    const rival = found[role]
    found[role] = rival === undefined ? folder : preferredRoleFolder(rival, folder)
  }

  // The verified win: they were read against the marker a moment ago, where these were found.
  return { ...found, ...held }
}

/** Written after a walk, so an absence costs one traversal rather than one per opening. */
export async function writeRoleCache(fs: FileSystem, roles: RoleFolders): Promise<void> {
  const cache: RoleCache = { roles, absent: FOLDER_ROLES.filter(role => roles[role] === undefined) }

  // The cache spares a walk, it never answers: losing it costs one traversal.
  await writeJson(fs, ROLE_CACHE_FILE, cache).catch(unlessRefused(undefined))
}

/**
 * The folder a role names, laid down with its marker if the project has none — the one door
 * every marker the editor lays goes through, and only ever on a write.
 */
export async function ensureRoleFolder(
  fs: FileSystem,
  roles: RoleFolders,
  role: FolderRole,
): Promise<string> {
  // The store is asked, though the writer would `mkdir` anyway: it would recreate the shelf
  // WITHOUT its marker, and the role would go unresolved until the next opening walked for it.
  const known = roles[role]
  if (known !== undefined && (await fs.stat(known))?.kind === 'folder') return known

  return markRoleFolder(fs, await freeRoleFolder(fs, role), role)
}
