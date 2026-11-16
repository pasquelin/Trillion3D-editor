import type { ModuleInfo } from 'trillion3d'
import { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'

/**
 * `fs` opened in the store as the project `id`, its record beside it as an opening sets both: what
 * long work aims at (`aimAtProject`). The same `id` with other files is that project opened again;
 * `null` closes it.
 */
export function openInStore(fs: FileSystem | null, id = 'project'): void {
  useProjectStore.setState({
    fs,
    record: fs && { id, name: id, storage: fs.storage, created: 0, opened: 0 },
  })
}

/** A project that says these module words, and `more` of itself; `as`: what follows a project's
 *  modules reads nothing else of it. */
export const projectOfModules = (
  modules: Record<string, boolean>,
  more: Partial<Project> = {},
): Project => ({ ...more, modules }) as Project

/**
 * A whole project, as its file holds it once read (`Project.parse`), saying these module words —
 * none, every module on: for what reads more of a project than its modules (an action, a panel, a
 * view, a game), where `projectOfModules` would leave it short.
 */
export const parsedProject = (modules?: Record<string, boolean>): Project =>
  Project.parse({
    format: 't3d-project',
    version: 1,
    id: 'modules',
    name: 'Modules',
    description: '',
    startLevel: 'Scenes/Main.scene.json',
    created: 1,
    template: 'blank',
    ...(modules && { modules }),
  })

/**
 * The engine's post effects, with their parts, as its table will list them: named for the tests
 * before the engine lists them. `as`: what the editor's module words read of a module.
 */
export const EFFECTS_MODULE = {
  name: 'effects',
  parts: ['bloom', 'depthOfField', 'motionBlur', 'outline'],
} as unknown as ModuleInfo
