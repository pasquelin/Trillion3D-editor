import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { compileUnavailable } from '@/features/compile/compileAvailability'
import { showCompileWindow } from '@/features/compile/compileStore'
import { jobSummary } from '@/features/compile/jobSummary'
import { sceneWorldOf } from '@/features/compile/sceneWorld'
import { BUILT_WORLD_FILE, sceneHlodFolder } from '@/features/compile/worldFile'
import { noLevel, requireLevel, useLevelStore } from '@/stores/level'
import { projectFs } from '@/stores/project'

/**
 * « Build HLODs »: the open scene's model actors compiled as one world, one partition and one HLOD
 * over all of them, into a folder beside the scene; what the edit view then draws in their place.
 */
const BUILD_HLOD: ActionDef = defineAction({
  name: 'level.buildHlod',
  title: 'actions.level.buildHlod',
  description: `Builds the open scene's HLOD: every model actor (a compiled model whose source file the project holds) placed as one world (.t3dworld) by its source, under its own id, at its place in the world, with its HLOD rule (level.setActorPartition), compiled in the page as one model — one partition and one HLOD chain over every building, the scene's grids and layers (level.getPartition) as the job's options — into <scene folder>/<scene name>_HLOD/ (native/ and the ${BUILT_WORLD_FILE} it was built from). A hand-placed mesh, an animated, scripted or moving actor, a hidden one or a model with no source are left out, listed in leftOut with the reason. Starts the job and returns at once: follow it with compile.wait or compile.jobs. The edit view then draws the built world in place of the actors it holds; an actor changed since is drawn as itself until the next build.`,
  input: z.object({}),
  risk: 'files',
  unavailable: () => noLevel() ?? compileUnavailable(),
  run: async (_input, source) => {
    const level = requireLevel()
    const scene = useLevelStore.getState().path
    if (!scene) throw new Error('The open scene has no file yet: save it first (level.save)')
    const built = await sceneWorldOf(projectFs(), level)
    if (built.actors.length === 0)
      throw new Error(
        'No actor of the scene can be built: only a model actor whose source file the project holds goes into the HLOD',
      )
    const { startWorldCompile } = await import('@/features/compile/jobs')
    const job = await startWorldCompile({
      scene,
      world: built.world,
      target: sceneHlodFolder(scene),
      options: built.options,
    })
    // From the menu, the window shows the build going.
    if (source === 'ui') showCompileWindow()
    return { ...jobSummary(job), actors: built.actors.length, leftOut: built.leftOut }
  },
})

export const BUILD_HLOD_ACTIONS: ActionDef[] = [BUILD_HLOD]
