import { isUnder } from '@shared/domain/folder'
import {
  FOLDER_ROLES,
  folderForRole,
  type FolderRole,
  type RoleFolders,
} from '@shared/domain/folderRole'
import { PROJECT_ROLES } from '@/model/project'
import { holdsOpenProject, projectFs, useProjectStore } from '@/stores/project'
import { normalizePath, type FileSystem } from '@/vfs/types'
import {
  ensureRoleFolder,
  freeRoleFolder,
  markRoleFolder,
  resolveRoleFolders,
  writeRoleCache,
} from './folderRoles'

/**
 * The open project's folder roles, as AI Desktop Studio's project store holds them: read once at
 * the opening, read again when a folder moves, and asked by every write through `folderFor`.
 */

/**
 * Where files of a role START in the open project, falling back to the default layout. For
 * drawing and for naming, never for deciding where to write: `folderFor` is what a write asks,
 * and it is the gesture that lays the folder back down when it has been removed.
 */
export const roleFolderOf = (role: FolderRole): string =>
  folderForRole(role, useProjectStore.getState().roles)

/**
 * The role `folder` works under: its own, else that of the nearest role folder holding it. Null at
 * the project's root and in a folder no role holds.
 */
export function roleOfFolder(folder: string): FolderRole | null {
  let nearest: FolderRole | null = null
  let reach = 0
  for (const role of FOLDER_ROLES) {
    const at = roleFolderOf(role)
    if (at.length <= reach || (folder !== at && !isUnder(folder, at))) continue
    nearest = role
    reach = at.length
  }
  return nearest
}

/**
 * Where the roles are, the cache written after a walk so the next opening is spared one. Through
 * long work's guard, refused (`ProjectChanged`) once its project is no longer the open one: never
 * read as a project holding no role.
 */
export async function readRoles(fs: FileSystem): Promise<RoleFolders> {
  const { roles, walked } = await resolveRoleFolders(fs)
  if (walked) await writeRoleCache(fs, roles)
  return roles
}

/** Reads the roles again — a folder was moved, renamed, thrown away or brought back. */
export async function refreshRoles(): Promise<void> {
  const fs = projectFs()
  const roles = await readRoles(fs)
  if (holdsOpenProject(fs)) useProjectStore.setState({ roles })
}

/**
 * The folder a role names, laid down with its marker if the project has none — ADS's
 * `project.folderFor`, the one door a write of a new file asks. `fs`: the open project's files by
 * default; long work hands its `writableWhileOpen` guard, so a folder it needs is laid while its
 * project is the open one, opened again since or not, whose roles the store holds, or not at all.
 */
export async function folderFor(role: FolderRole, fs: FileSystem = projectFs()): Promise<string> {
  const current = useProjectStore.getState().roles
  const known = current[role]
  const there = known === undefined ? null : await fs.stat(known)
  // The folder the store names, still standing, is the role's: no second look at it.
  if (known !== undefined && there?.kind === 'folder') return known
  // Resolved, not read (`readRoles`): laying the folder writes the cache once itself.
  const held = known !== undefined && !there ? (await resolveRoleFolders(fs)).roles : current
  return laidRoleFolder(fs, held, role)
}

/**
 * The folder `role` names in `held`, the project's roles as read, laid down with its marker if the
 * project has none (`ensureRoleFolder`), and recorded: in the cache, so the next opening finds it
 * without a walk, and in the store while `fs` is the open project's. What `folderFor` does once
 * the store's folder is gone, and an opening's settlement where the store holds another project.
 */
export async function laidRoleFolder(
  fs: FileSystem,
  held: RoleFolders,
  role: FolderRole,
): Promise<string> {
  const folder = await ensureRoleFolder(fs, held, role)
  const settled = { ...held, [role]: folder }
  await writeRoleCache(fs, settled)
  if (holdsOpenProject(fs)) useProjectStore.setState({ roles: settled })
  return folder
}

/**
 * Where a new file of `role` goes: `folder` when one was named, the role's folder otherwise — and
 * through `folderFor` when the folder named IS the role's, as the « Nouveau document » window
 * names it, so a role folder gone missing comes back with its marker rather than without.
 */
export async function writeFolderFor(role: FolderRole, folder?: string): Promise<string> {
  if (folder === undefined) return folderFor(role)
  const clean = normalizePath(folder)
  return clean === roleFolderOf(role) ? folderFor(role) : clean
}

/**
 * Every role folder a project holds (`PROJECT_ROLES`), laid with its marker where the project has
 * none — at its making, and at each opening for a project made before. Answers `found` with the
 * folders it laid. A role found elsewhere is left where it is, never moved nor renamed: its marker,
 * not its name, is what makes it serve.
 */
export async function layProjectRoles(fs: FileSystem, found: RoleFolders): Promise<RoleFolders> {
  const roles: RoleFolders = { ...found }
  for (const role of PROJECT_ROLES) {
    if (roles[role] === undefined)
      roles[role] = await markRoleFolder(fs, await freeRoleFolder(fs, role), role)
  }
  return roles
}

/**
 * What an opening settles of the role folders: every folder a project holds laid where it is
 * missing — a project made before them had a folder only for the kinds it had a file of. Answers
 * the folders laid and where every role now stands, so the opening keeps them with no second
 * read. Never moves, renames nor removes a folder that holds its role's marker; the cache is
 * written once, after, and only when what it says changed: a settled project opens with no write.
 */
export async function settleRoleFolders(
  fs: FileSystem,
): Promise<{ laid: readonly string[]; settled: RoleFolders }> {
  const { roles: found, walked } = await resolveRoleFolders(fs)
  const roles = await layProjectRoles(fs, found)
  const laid = PROJECT_ROLES.flatMap(role =>
    found[role] === undefined && roles[role] !== undefined ? [roles[role]] : [],
  )
  if (walked || laid.length) await writeRoleCache(fs, roles)
  return { laid, settled: roles }
}
