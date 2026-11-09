import { z } from 'zod'
import { defineAction } from '@/core/actions/registry'
import { editLevel, markLevelSaved } from '@/stores/level'

/** Another scene, opened where the one a test works on was. */
export const OTHER_SCENE = 'Scenes/Other.scene.json'

/**
 * The scene written while an edit lands meanwhile, as `level.save` answers it: saved, and unsaved
 * again — new work, which whoever settles unsaved work asks about once more.
 */
export function saveSceneEditedMeanwhile(path: string): { path: string } {
  markLevelSaved()
  editLevel('rename', level => ({ ...level, name: `${level.name} again` }))
  return { path }
}

/** `level.save` writing the scene: it is held saved. */
export function saveSceneInPlace(path: string): { path: string } {
  markLevelSaved()
  return { path }
}

/** The `level.save` a suite registers, writing as `save` does. */
export const sceneSave = (save: (path: string) => unknown) =>
  defineAction({
    name: 'level.save',
    title: 'actions.level.save',
    description: 'Stands for the scene’s save.',
    input: z.object({ path: z.string() }),
    risk: 'files',
    run: ({ path }) => save(path),
  })

/** A save during which an edit lands, as the `level.save` a suite registers. */
export const sceneSaveEditedMeanwhile = sceneSave(saveSceneEditedMeanwhile)
