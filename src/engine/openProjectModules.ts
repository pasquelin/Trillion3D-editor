import type { World } from 'trillion3d'
import { useProjectStore } from '@/stores/project'
import { applyProjectModules, moduleOn, type ProjectModules } from './projectModules'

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
 * Keeps `world` on the open project's word (`applyProjectModules`), at once and at each change —
 * another project opened included, and none, which leaves every module on —; the returned
 * function stops following, with the world. `applied` is the word the world was already given as
 * it was made (play's), so the same one is not written twice.
 */
export function followProjectModules(
  world: Pick<World, 'modules' | 'invalidate'>,
  applied: ProjectModules = undefined,
): () => void {
  applyProjectModules(world, projectModules(), applied)
  return useProjectStore.subscribe((state, before) => {
    const modules = state.project?.modules
    const was = before.project?.modules
    if (modules !== was) applyProjectModules(world, modules, was)
  })
}
