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
 * What a surface names in a registry's `module`: one module's name, or the names of the modules it
 * serves a part of each — the Foliage mode, the foliage's types and tools and the terrain's grass —,
 * on while any of them is.
 */
export type ModuleTag = string | readonly [string, ...string[]]

/**
 * Whether the project leaves module `name` on: it holds no `false` for it. The one predicate every
 * surface of the editor answers to — a panel, a menu row, a section of Details, an action —: a
 * surface that names no module (`undefined`) belongs to none, and is always on; one that names
 * several is on while one of them is.
 */
export const moduleOn = (modules: ProjectModules, name: ModuleTag | undefined): boolean =>
  name === undefined ||
  (typeof name === 'string' ? modules?.[name] !== false : name.some(one => moduleOn(modules, one)))

/** What `modules` says, as a key: the names it switches off — an on is no word —, so an equal word
 *  is an equal key whatever object holds it. */
export const modulesKey = (modules: ProjectModules): string =>
  Object.entries(modules ?? {})
    .flatMap(([name, on]) => (on ? [] : [name]))
    .sort()
    .join()

/**
 * The module a surface of `tag` is said to wait on while it is off: its own, or the first of those
 * it serves — switched back on, it brings the surface back.
 */
export const moduleSaid = (tag: ModuleTag): string => (typeof tag === 'string' ? tag : tag[0])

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
 * The parts of a module a world keeps while the project switches the module off, by module: an
 * instrument of the editor's the world draws with — the editing view's selection outline, the
 * effects' `outline` —, the module's other parts following the project.
 */
export type KeptParts = Readonly<Record<string, readonly string[]>>

/**
 * The editor's word on a module the project switches off: off, or — the world keeping some of its
 * `parts` (`kept`) — on with every other part off, as the engine takes a module's parts
 * (`{ bloom: false }`). A kept part the module does not list keeps nothing.
 */
function offWord(parts: readonly string[], kept: readonly string[]): false | Record<string, false> {
  if (!parts.some(part => kept.includes(part))) return false
  const off = parts.filter(part => !kept.includes(part))
  return Object.fromEntries(off.map((part): [string, false] => [part, false]))
}

/**
 * The project's `modules` written on `world` as the editor's word (`world.modules.editor`), which
 * holds over the page's, the quality's and the scene's: a module the project switched off is off
 * there whatever a game script, the stats overlay or a preview writes as the page's word — kept
 * beneath, and alive again once the editor's word is cleared — but for the parts of it the world
 * keeps (`keptParts`, `offWord`). `before` is what the world was given last (none for a world
 * just made, which holds no editor's word): only what changed since is written, and the world
 * drawn again then. A name the world's engine does not list is left to the project.
 */
export function applyProjectModules(
  world: ModuleWorld,
  modules: ProjectModules,
  before: ProjectModules = undefined,
  keptParts: KeptParts = {},
): void {
  const named = new Set([...Object.keys(modules ?? {}), ...Object.keys(before ?? {})])
  const changed = [...named].filter(name => moduleOn(modules, name) !== moduleOn(before, name))
  if (changed.length === 0) return
  let written = false
  for (const { name, parts } of world.modules.list()) {
    if (!changed.includes(name)) continue
    const kept = keptParts[name]
    if (moduleOn(modules, name)) world.modules.editor.clear(name)
    else world.modules.editor.set(name, kept ? offWord(parts, kept) : false)
    written = true
  }
  if (written) world.invalidate()
}
