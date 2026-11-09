import { z } from 'zod'
import { defineAction, runQuietly, type ActionDef } from '@/core/actions/registry'
import { compileUnavailable } from '@/features/compile/compileAvailability'
import { isFinal, jobById, newestCompileOf, useCompileStore } from '@/features/compile/compileStore'
import { jobSummary } from '@/features/compile/jobSummary'
import { sceneWorldOf } from '@/features/compile/sceneWorld'
import { BUILT_WORLD_FILE, sceneHlodFolder } from '@/features/compile/worldFile'
import { partitionOf } from '@/features/level/partitionRule'
import { i18n } from '@/i18n/i18n'
import type { Level } from '@/model/level'
import { noLevel, requireLevel, useLevelStore } from '@/stores/level'
import { projectFs } from '@/stores/project'
import { startTask } from '@/stores/tasks'
import { decoder, joinPath } from '@/vfs/types'

/**
 * « Build HLODs »: the open scene's model actors compiled as one world, one partition and one HLOD
 * over all of them, into a folder beside the scene; what the edit view then draws in their place.
 * Saving the scene asks for it (`buildHlodOnSave`): nobody has to think of it.
 */

/**
 * A build's row in the status line, with its Stop: it runs while the author goes on editing, and
 * says what was asked — the HLOD —, never the compile under it.
 */
function followInStatusLine(jobId: string): void {
  startTask(
    i18n.t('actions.level.buildHlod'),
    watch =>
      new Promise<null>(resolve => {
        let unfollow = () => {}
        const end = () => {
          unfollow()
          resolve(null)
        }
        const check = () => {
          const job = jobById(jobId)
          if (!job || isFinal(job)) return end()
          watch.onStep?.(job.ratio, 1)
        }
        unfollow = useCompileStore.subscribe(check)
        watch.signal?.addEventListener(
          'abort',
          () => {
            void runQuietly('compile.cancel', { jobId })
            end()
          },
          { once: true },
        )
        check()
      }),
  )
}

/** The world the scene's last build was made from, or null before any. */
async function keptWorld(scene: string): Promise<string | null> {
  const fs = projectFs()
  const path = joinPath(sceneHlodFolder(scene), BUILT_WORLD_FILE)
  return (await fs.stat(path)) ? decoder.decode(await fs.read(path)) : null
}

/**
 * The build each scene is starting: the world takes seconds to read before its job is listed, and
 * a second call meanwhile would start a second build of the same scene.
 */
const starting = new Map<string, Promise<Record<string, unknown>>>()

const BUILD_HLOD: ActionDef = defineAction({
  name: 'level.buildHlod',
  title: 'actions.level.buildHlod',
  description: `Builds the open scene's HLOD: every model actor (a compiled model whose source file the project holds) placed as one world (.t3dworld) by its source, under its own id, at its place in the world, with its HLOD rule (level.setActorPartition), compiled in the page as one model — one partition and one HLOD chain over every building, the scene's grids and layers (level.getPartition) as the job's options — into <scene folder>/<scene name>_HLOD/ (native/ and the ${BUILT_WORLD_FILE} it was built from). A hand-placed mesh, an animated, scripted or moving actor, a hidden one or a model with no source are left out, listed in leftOut with the reason. Starts the job and returns at once, its row in the status line with a Stop: follow it with compile.wait or compile.jobs. While a build of the open scene is still running, starts none and returns that one with alreadyRunning: true. ifChanged: starts nothing when the scene's world is the one its last build kept (returns unchanged: true; the scene's HLOD stages are not compared yet). background: a third of the cores, so the editor keeps its frames. Saving the scene runs it with both. The edit view then draws the built world in place of the actors it holds; an actor changed since is drawn as itself until the next build.`,
  input: z.object({
    ifChanged: z.boolean().default(false),
    background: z.boolean().default(false),
  }),
  risk: 'files',
  unavailable: () => noLevel() ?? compileUnavailable(),
  run: async ({ ifChanged, background }) => {
    const level = requireLevel()
    const scene = useLevelStore.getState().path
    if (!scene) throw new Error('The open scene has no file yet: save it first (level.save)')
    // A build of this scene still running is the one followed: a second would redo the same work
    // after it, in the same folder.
    const running = newestCompileOf(
      useCompileStore.getState().jobs,
      job => job.source === scene && !isFinal(job),
    )
    if (running) return { ...jobSummary(running), alreadyRunning: true }
    const pending = starting.get(scene)
    if (pending) return { ...(await pending), alreadyRunning: true }
    const start = startBuild(level, scene, ifChanged, background)
    starting.set(scene, start)
    try {
      return await start
    } finally {
      starting.delete(scene)
    }
  },
})

/** Reads the scene's world and starts its build, unless `ifChanged` finds the last one current. */
async function startBuild(
  level: Level,
  scene: string,
  ifChanged: boolean,
  background: boolean,
): Promise<Record<string, unknown>> {
  const built = await sceneWorldOf(projectFs(), level)
  if (built.actors.length === 0)
    throw new Error(
      'No actor of the scene can be built: only a model actor whose source file the project holds goes into the HLOD',
    )
  if (ifChanged && (await keptWorld(scene)) === built.world) return { unchanged: true }
  // The engine's advice for a build under an editing session: a third of the cores.
  const threads = background ? Math.max(1, Math.floor(navigator.hardwareConcurrency / 3)) : null
  const { startWorldCompile } = await import('@/features/compile/jobs')
  const job = await startWorldCompile({
    scene,
    world: built.world,
    settings: JSON.stringify(partitionOf(level)),
    target: sceneHlodFolder(scene),
    options: threads === null ? built.options : { ...built.options, threads },
  })
  followInStatusLine(job.id)
  return { ...jobSummary(job), actors: built.actors.length, leftOut: built.leftOut }
}

export const BUILD_HLOD_ACTIONS: ActionDef[] = [BUILD_HLOD]
