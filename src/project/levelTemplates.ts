import { DEFAULT_ROLE_PATHS, FOLDER_ROLES, type FolderRole } from '@shared/domain/folderRole'
import { parseLevel, type Level } from '@/model/level'
import { projectFs } from '@/stores/project'
import { requireTemplate } from '@/templates/templates'
import { folderFor } from './roleFolders'
import { eachJsonString } from '@shared/text'
import { rewriteJsonStrings } from './storedPaths'
import { copyTemplateAssets } from './templateAssets'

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
  FOLDER_ROLES.find(role => path.startsWith(`${DEFAULT_ROLE_PATHS[role]}/`))

/**
 * Where a template's paths land in THIS project: each in the folder of its role, which ADS's
 * `seedTemplateFiles` asks `folderFor` for the same way — so a project whose `Scripts` was renamed
 * receives the template's scripts in the renamed folder, and the scene names them there. Asking
 * lays down, marked, a role's folder the project had thrown away.
 */
async function relocation(paths: Iterable<string>): Promise<(path: string) => string | undefined> {
  const folders = new Map<FolderRole, string>()
  for (const path of paths) {
    const role = roleAt(path)
    if (role && !folders.has(role)) folders.set(role, await folderFor(role))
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

export async function levelFromTemplate(id: string, name: string): Promise<Level> {
  const template = requireTemplate(id)
  const [level] = Object.values(template.levels())
  if (!level) throw new Error(`The template ${id} lays no scene`)

  const texts = { ...template.scripts, ...template.files }
  const relocate = await relocation([
    ...Object.keys(texts),
    ...template.assets.map(asset => asset.to),
    ...stringsOf(level),
  ])
  const at = (path: string) => relocate(path) ?? path

  const fs = projectFs()
  for (const [path, text] of Object.entries(texts)) {
    if (await fs.stat(at(path))) continue
    // A JSON file of the template names other files too — the graph, the Hero's clips.
    const body = path.endsWith('.json')
      ? `${JSON.stringify(rewriteJsonStrings(JSON.parse(text), relocate).value, null, 2)}\n`
      : text
    await fs.write(at(path), body)
  }
  const assets = template.assets.map(asset => ({ ...asset, to: at(asset.to) }))
  const missing: typeof assets = []
  for (const asset of assets) if (!(await fs.stat(asset.to))) missing.push(asset)
  await copyTemplateAssets(fs, missing)

  const parsed = parseLevel(rewriteJsonStrings(level, relocate).value)
  if (!parsed.ok) throw new Error(`The template ${id} lays an invalid scene:\n${parsed.error}`)
  return { ...parsed.level, name }
}
