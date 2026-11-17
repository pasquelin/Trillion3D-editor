import type { World } from 'trillion3d'
import { filmCameraFor } from '@/runtime/lens'
import { useProjectStore } from '@/stores/project'
import { cineLoaded, engineIfLoaded, type Engine } from './loadEngine'
import {
  applyProjectModules,
  moduleOn,
  modulesKey,
  withModuleWords,
  type KeptParts,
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
 * included —, told the word and the one before it; the returned function stops hearing. A word
 * equal to the one before (`modulesKey`) is no change: every write of the project parses it anew,
 * and a rename or a setting would build the view's whole scene again.
 */
export const onProjectModules = (
  heard: (modules: ProjectModules, was: ProjectModules) => void,
): (() => void) =>
  useProjectStore.subscribe((state, before) => {
    const modules = state.project?.modules
    const was = before.project?.modules
    if (modules !== was && modulesKey(modules) !== modulesKey(was)) heard(modules, was)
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
  /**
   * The parts of a module the world draws with for the editor, whatever the project says of the
   * module — the editing view's selection outline, the effects' `outline` —, its other parts
   * following the project. Said where the world is made.
   */
  keepsParts?: KeptParts
}

/**
 * Keeps `world` on the open project's word (`applyProjectModules`), at once and at each change —
 * another project opened included, and none, which leaves every module on —, but for the modules
 * its stage `keeps` and the parts it `keepsParts`; the returned function stops following, with the
 * world.
 */
export function followProjectModules(
  world: Pick<World, 'modules' | 'invalidate'>,
  { applied, keeps = [], keepsParts }: Following = {},
): () => void {
  const kept = Object.fromEntries(keeps.map(name => [name, true]))
  // The project's word with an on, which is no word at all, for each module the stage keeps.
  const wordOf = (modules: ProjectModules) => withModuleWords(modules, kept)
  applyProjectModules(world, wordOf(projectModules()), wordOf(applied), keepsParts)
  return onProjectModules((modules, was) =>
    applyProjectModules(world, wordOf(modules), wordOf(was), keepsParts),
  )
}

/** The engine's film camera, fetched for the editor's worlds as the open project asks it
 *  (`filmCameraFor`). */
export const filmCameraAsked = (engine: Engine): Promise<void> =>
  filmCameraFor(engine, projectModules())

/**
 * What an action that reads a lens on paper awaits before its work — a focal length worked out for
 * a field of view (`focalLengthFor`), what a camera's lens holds (`cineValueOf`) —: the film camera
 * in, as the open project asks it (`filmCameraAsked`), so none of those readers is reached in the
 * gap between the engine and its film camera (a project just opened, the animation just switched
 * back on). At once once it is in, while the project switches the animation off, or while the
 * engine is not loaded, which no lens is read without; a fetch that fails refuses the action with
 * its reason.
 */
export async function filmCameraIn(): Promise<void> {
  if (cineLoaded()) return
  const engine = engineIfLoaded()
  if (engine) await filmCameraAsked(engine)
}
