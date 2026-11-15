import type { World } from 'trillion3d'
import type { Project } from '@/model/project'
import { withoutKey } from '@shared/collections'

/**
 * The project's word on the engine's modules (`Project.modules`, Edit › Modules), and that word
 * written on a world. The rule, in this one place: a module is on for a project unless the project
 * holds `false` for it — a project that names none runs every module as every project did before.
 * On here is the project's leave, not a start: a module the project leaves on runs where something
 * switches it on (a scene's sky, play's physics, the stats overlay), as the engine decides.
 */
export type ProjectModules = Project['modules']

/**
 * Whether the project leaves module `name` on: it holds no `false` for it. The one predicate every
 * surface of the editor answers to — a panel, a menu row, a section of Details, an action —: a
 * surface that names no module (`undefined`) belongs to none, and is always on.
 */
export const moduleOn = (modules: ProjectModules, name: string | undefined): boolean =>
  name === undefined || modules?.[name] !== false

/**
 * `modules` with each of `words` written: an off as `false`, an on as no word at all (the rule's
 * own default), so a project switched back holds what it held before. The names `words` leaves
 * alone — a newer editor's included — are kept as they are; none left, none at all.
 */
export function withModuleWords(
  modules: ProjectModules,
  words: Readonly<Record<string, boolean>>,
): ProjectModules {
  let next: Record<string, boolean> = { ...modules }
  for (const [name, on] of Object.entries(words))
    next = on ? withoutKey(next, name) : { ...next, [name]: false }
  return Object.keys(next).length > 0 ? next : undefined
}

type ModuleWorld = Pick<World, 'modules' | 'invalidate'>

/**
 * The project's `modules` written on `world` as the editor's word (`world.modules.editor`), which
 * holds over the page's, the quality's and the scene's: a module the project switched off is off
 * there whatever a game script, the stats overlay or a preview writes as the page's word — kept
 * beneath, and alive again once the editor's word is cleared. `before` is what the world was given
 * last (none for a world just made, which holds no editor's word): only what changed since is
 * written, and the world drawn again then. A name the world's engine does not list is left to the
 * project.
 */
export function applyProjectModules(
  world: ModuleWorld,
  modules: ProjectModules,
  before: ProjectModules = undefined,
): void {
  const named = new Set([...Object.keys(modules ?? {}), ...Object.keys(before ?? {})])
  const changed = [...named].filter(name => moduleOn(modules, name) !== moduleOn(before, name))
  if (changed.length === 0) return
  let written = false
  for (const { name } of world.modules.list()) {
    if (!changed.includes(name)) continue
    if (moduleOn(modules, name)) world.modules.editor.clear(name)
    else world.modules.editor.set(name, false)
    written = true
  }
  if (written) world.invalidate()
}
