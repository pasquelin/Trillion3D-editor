import type { World } from 'trillion3d'
import { useProjectStore } from '@/stores/project'
import {
  applyProjectModules,
  moduleOn,
  withModuleWords,
  type ProjectModules,
} from './projectModules'

/**
 * The open project's word on the engine's modules (`projectModules.ts`), read from its store: what
 * the editor's own worlds and surfaces follow. Apart from the rule, which the exported game reads
 * without any store.
 */

/** The open project's modules switched off; none with no project open. */
export const projectModules = (): ProjectModules => useProjectStore.getState().project?.modules

/** The same, for a component: it draws again when the project's word changes. */
export const useProjectModules = (): ProjectModules =>
  useProjectStore(state => state.project?.modules)

/**
 * Whether the open project leaves module `name` on (`moduleOn`), for a component: a surface of
 * that module drawn while it is, and gone the moment it is switched off.
 */
export const useModuleOn = (name: string | undefined): boolean =>
  useProjectStore(state => moduleOn(state.project?.modules, name))

/**
 * Hears the open project's word on the modules change — another project opened and none
 * included —, told the word and the one before it; the returned function stops hearing.
 */
export const onProjectModules = (
  heard: (modules: ProjectModules, was: ProjectModules) => void,
): (() => void) =>
  useProjectStore.subscribe((state, before) => {
    const modules = state.project?.modules
    const was = before.project?.modules
    if (modules !== was) heard(modules, was)
  })

/** How a world follows the project's word, beside the world itself. */
type Following = {
  /** The word the world was already given as it was made (play's): not written twice. */
  applied?: ProjectModules
  /**
   * The modules the world's own stage needs to show its subject, whatever the project says: an
   * instrument of the editor's — a thumbnail, a material's preview — lit by a studio sky of its
   * own, which is the editor's tool and never the project's scene. Said where the stage is made.
   */
  keeps?: readonly string[]
}

/**
 * Keeps `world` on the open project's word (`applyProjectModules`), at once and at each change —
 * another project opened included, and none, which leaves every module on —, but for the modules
 * its stage `keeps`; the returned function stops following, with the world.
 */
export function followProjectModules(
  world: Pick<World, 'modules' | 'invalidate'>,
  { applied, keeps = [] }: Following = {},
): () => void {
  const kept = Object.fromEntries(keeps.map(name => [name, true]))
  // The project's word with an on, which is no word at all, for each module the stage keeps.
  const wordOf = (modules: ProjectModules) => withModuleWords(modules, kept)
  applyProjectModules(world, wordOf(projectModules()), wordOf(applied))
  return onProjectModules((modules, was) =>
    applyProjectModules(world, wordOf(modules), wordOf(was)),
  )
}
