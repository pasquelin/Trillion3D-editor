import { isUnder } from '@shared/domain/folder'
import { DEFAULT_ROLE_PATHS, FOLDER_ROLES, type FolderRole } from '@shared/domain/folderRole'
import { withoutSame } from '@/model/gameMode'
import { parseLevel, type Level } from '@/model/level'
import { openGameMode, requireOpenProject } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { requireTemplate } from '@/templates/templates'
import { folderFor } from './roleFolders'
import { eachJsonString } from '@shared/text'
import { rewriteJsonStrings } from './storedPaths'
import { copyTemplateAssets, laidWhole } from './templateAssets'

/**
 * A scene that opens on one of the templates — ADS's scene templates, which make a SCENE there and
 * a whole project here, so a scene can start from any of them as an ADS scene does.
 *
 * What the scene leans on (its scripts, the animation graph, the controls, the mascot) is laid into
 * the project first, and only where nothing is there yet: a script edited since the project was
 * made is the author's own, and the scene names it by the very same path.
 */

/** The role whose default folder a template path starts in: templates are written for those. */
const roleAt = (path: string): FolderRole | undefined =>
  FOLDER_ROLES.find(role => isUnder(path, DEFAULT_ROLE_PATHS[role]))

/**
 * Where a template's paths land in THIS project: each in the folder of its role, which ADS's
 * `seedTemplateFiles` asks `folderFor` for the same way — so a project whose `Scripts` was renamed
 * receives the template's scripts in the renamed folder, and the scene names them there. Asking
 * lays down, marked, a role's folder the project had thrown away.
 */
async function relocation(
  paths: Iterable<string>,
  fs: FileSystem,
): Promise<(path: string) => string | undefined> {
  const folders = new Map<FolderRole, string>()
  for (const path of paths) {
    const role = roleAt(path)
    if (!role || folders.has(role)) continue
    // The store's roles are another project's once it opens: never laid into these files.
    requireOpenProject(fs)
    folders.set(role, await folderFor(role, fs))
  }
  return path => {
    const role = roleAt(path)
    const folder = role && folders.get(role)
    if (!role || !folder || folder === DEFAULT_ROLE_PATHS[role]) return undefined
    return `${folder}${path.slice(DEFAULT_ROLE_PATHS[role].length)}`
  }
}

/** Every string of a value that a template path could be. */
function stringsOf(value: unknown): Set<string> {
  const found = new Set<string>()
  eachJsonString(value, text => found.add(text))
  return found
}

/**
 * The scene `id` lays, named `name`, its files laid first into `files` — the project it was asked
 * in. Once another opens, nothing more is written: what is already laid stays, as files a template
 * lays only where nothing is.
 */
export async function levelFromTemplate(
  id: string,
  name: string,
  files: FileSystem,
): Promise<Level> {
  const template = requireTemplate(id)
  const [level] = Object.values(template.levels())
  if (!level) throw new Error(`The template ${id} lays no scene`)

  const texts = { ...template.scripts, ...template.files }
  const relocate = await relocation(
    [...Object.keys(texts), ...template.assets.map(asset => asset.to), ...stringsOf(level)],
    files,
  )
  const at = (path: string) => relocate(path) ?? path

  for (const [path, text] of Object.entries(texts)) {
    // Each a whole file: none is laid once `files` are no longer the open project's.
    requireOpenProject(files)
    if (await files.stat(at(path))) continue
    // A JSON file of the template names other files too — the graph, the Hero's clips.
    const body = path.endsWith('.json')
      ? `${JSON.stringify(rewriteJsonStrings(JSON.parse(text), relocate).value, null, 2)}\n`
      : text
    await files.write(at(path), body)
  }
  const assets = template.assets.map(asset => ({ ...asset, to: at(asset.to) }))
  const missing: typeof assets = []
  for (const asset of assets) if (!(await laidWhole(files, asset))) missing.push(asset)
  requireOpenProject(files)
  // Once begun, into `files` to the end, its project open or not.
  await copyTemplateAssets(files, missing)

  const parsed = parseLevel(rewriteJsonStrings(level, relocate).value)
  if (!parsed.ok) throw new Error(`The template ${id} lays an invalid scene:\n${parsed.error}`)
  // Plays as its template sets it, and as its project where it sets nothing.
  const game = openGameMode()
  return { ...parsed.level, name, settings: withoutSame(parsed.level.settings, game) }
}
