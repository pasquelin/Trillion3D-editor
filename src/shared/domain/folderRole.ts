import { z } from 'zod'
import { isMemberOf } from '../guards'
import { byCodeUnit } from '../text'

/**
 * AI Desktop Studio's `shared/domain/folderRole.ts`, without `WORKSPACE_BY_ROLE`: the editor has
 * no workspaces, and draws a role by the asset kind its folder serves (`roleFolders.ts`).
 *
 * What a folder is FOR, told by a marker inside it rather than by its name.
 *
 * A name cannot carry this: the user renames a folder in the Finder and the studio loses the one
 * it files meshes into. The marker travels with the folder — a rename, a move, a copy, a zip, a
 * commit all keep it — so the name on disk becomes the user's, entirely.
 *
 * One role per place the studio files something: one folder cannot hold scenes, meshes and
 * motions without becoming the `documents/` this replaced.
 *
 * 🛑 No identifier may hold a dot. These spell i18n keys — `folderRoles.${role}` — and a dot would
 * make one an extra level of nesting nobody wrote.
 */
export const FolderRole = z.enum([
  'image',
  'video',
  'audio',
  'materials',
  'skyboxes',
  'code',
  'scenes',
  'models',
  'animations',
  'gui',
  'input',
  /*
   * The editor's own, which ADS's roles have no place for: its cinematics (`.otio`, kept apart
   * from ADS's video montages), its particle systems, its terrains and its game data. ADS reads
   * their marker as no role at all, and leaves the folder as a plain one.
   */
  'sequences',
  'effects',
  'terrain',
  'data',
  /** The HLOD layers (`.hlod.json`), the recipes of the stand-ins far objects become. */
  'hlod',
  /** The pawns (`.pawn.json`): what the player plays, spawned at a scene's Player Start. */
  'pawns',
])
export type FolderRole = z.infer<typeof FolderRole>

/** The roles as a list: a marker read off disk has to be checked against them. */
export const FOLDER_ROLES: readonly FolderRole[] = FolderRole.options

export const isFolderRole = isMemberOf(FOLDER_ROLES)

/**
 * Where each role STARTS — the tree a new project is given, and the fallback for a role whose
 * folder has gone away.
 *
 * The names are ENGLISH, and they are fixed: a folder whose name followed the interface language
 * would be renamed on disk at every language change, and every catalogue row under it would point
 * beside the file. The interface says «Scènes» by translating the ROLE, never by touching the
 * disk.
 *
 * Only a default: the marker is what binds a role to a folder, so any of these may be renamed,
 * moved or nested and go on serving.
 */
export const DEFAULT_ROLE_PATHS: Record<FolderRole, string> = {
  image: 'Images',
  video: 'Video',
  audio: 'Audio',
  materials: 'Materials',
  skyboxes: 'Skyboxes',
  code: 'Scripts',
  scenes: 'Scenes',
  models: 'Models',
  animations: 'Animations',
  gui: 'GUI',
  input: 'Controls',
  sequences: 'Sequences',
  effects: 'Effects',
  terrain: 'Terrain',
  data: 'Data',
  hlod: 'HLOD',
  pawns: 'Pawns',
}

/**
 * The file that says a folder's role, holding the role and nothing else.
 *
 * Inside the folder rather than in a table elsewhere, which is the whole mechanism: a table keyed
 * by path is stale the moment the Finder renames anything, where a file the folder CARRIES is
 * never wrong. Dotted so every platform hides it — and every listing of the editor with it.
 */
export const ROLE_MARKER = '.ai-desktop-studio-role'

/**
 * Where the roles were last found, by role. Partial on purpose: a role whose folder was thrown
 * away has no path until something needs to write one, and an entry that lied would be worse than
 * an entry that is absent.
 */
export type RoleFolders = Partial<Record<FolderRole, string>>

/**
 * The folder a role names in THIS project, falling back to where the role starts.
 *
 * The map is required: an optional one lets a caller forget it and get the default silently,
 * which is a document filed beside the folder the user renamed rather than in it.
 */
export function folderForRole(role: FolderRole, roles: RoleFolders): string {
  return roles[role] ?? DEFAULT_ROLE_PATHS[role]
}

/**
 * Which of two folders claiming one role wins: the shallower, then the earlier by code unit.
 *
 * A copied folder brings its marker, so two claims is an ordinary accident rather than a corrupt
 * project. Depth puts the original ahead of a copy filed under it; `byCodeUnit` settles the tie,
 * and it is what keeps a project resolving the same way on every machine.
 */
export function preferredRoleFolder(one: string, other: string): string {
  const depth = one.split('/').length - other.split('/').length
  if (depth !== 0) return depth < 0 ? one : other

  return byCodeUnit(one, other) <= 0 ? one : other
}

/**
 * A create's `folder`: `role`'s by default, named by its starting path as the role may have moved,
 * read from `DEFAULT_ROLE_PATHS` so the description never drifts from it.
 */
export function folderField(role: FolderRole) {
  return z
    .string()
    .optional()
    .describe(`Project folder; default the ${role} role's, "${DEFAULT_ROLE_PATHS[role]}"`)
}
