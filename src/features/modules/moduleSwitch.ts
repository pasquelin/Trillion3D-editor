import type { EngineModule } from '@/engine/engineSchema'
import { moduleOn, type ProjectModules } from '@/engine/projectModules'

/**
 * A module switched on or off with what it depends on, read off the engine's own table
 * (`schema.modules`, each module's `requires`): on, what it requires comes on with it; off, what
 * requires it goes off with it, once asked.
 */

/**
 * The modules reached from `name` by `next`, step after step, `name` itself left out, in the
 * table's order; a name the table does not hold is no module.
 */
function reached(
  modules: readonly Pick<EngineModule, 'name'>[],
  name: string,
  next: (name: string) => readonly string[],
): string[] {
  const seen = new Set([name])
  // A set walked while it grows visits what each step adds, each name once.
  for (const at of seen) for (const one of next(at)) seen.add(one)
  return modules.flatMap(module =>
    module.name !== name && seen.has(module.name) ? [module.name] : [],
  )
}

/** Every module `name` needs, and what those need in turn. */
export const requiredOf = (
  modules: readonly Pick<EngineModule, 'name' | 'requires'>[],
  name: string,
): string[] =>
  reached(modules, name, at => modules.find(module => module.name === at)?.requires ?? [])

/** Every module that needs `name`, and what needs those in turn. */
export const dependentsOf = (modules: readonly EngineModule[], name: string): string[] =>
  reached(modules, name, at =>
    modules.filter(module => module.requires.includes(at)).map(module => module.name),
  )

/** What switching a module writes in the project, and the modules on that go off with it. */
export type ModuleSwitch = {
  /** Each module's word: the one switched, and those that follow it. */
  words: Record<string, boolean>
  /** Switched off: the modules the project leaves on that need it, which go off with it. */
  dependents: string[]
}

/** Module `name` switched on, what it requires with it, or off, what requires it with it. */
export function moduleSwitch(
  modules: readonly EngineModule[],
  project: ProjectModules,
  name: string,
  enabled: boolean,
): ModuleSwitch {
  if (enabled) {
    const brought = [name, ...requiredOf(modules, name)]
    return { words: Object.fromEntries(brought.map(one => [one, true])), dependents: [] }
  }
  const dependents = dependentsOf(modules, name).filter(one => moduleOn(project, one))
  return {
    words: Object.fromEntries([name, ...dependents].map(one => [one, false])),
    dependents,
  }
}
