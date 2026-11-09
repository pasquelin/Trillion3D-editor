import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { compileUnavailable } from '@/features/compile/compileAvailability'
import { isFinal, newestCompileOf, useCompileStore } from '@/features/compile/compileStore'
import { followInStatusLine } from '@/features/compile/followJobs'
import { isRecord, records, type Options } from '@/features/compile/hlodModel'
import { jobSummary } from '@/features/compile/jobSummary'
import { sceneWorldOf } from '@/features/compile/sceneWorld'
import { BUILT_WORLD_FILE, sceneHlodFolder } from '@/features/compile/worldFile'
import { partitionOf } from '@/features/level/partitionRule'
import { i18n } from '@/i18n/i18n'
import type { Level } from '@/model/level'
import { noScene, requireLevel, useLevelStore } from '@/stores/level'
import { projectFs } from '@/stores/project'
import { decoder, joinPath } from '@/vfs/types'

/**
 * « Build HLODs »: the open scene's model actors compiled as one world, one partition and one HLOD
 * over all of them, into a folder beside the scene; what the edit view then draws in their place.
 * Saving the scene asks for it (`buildHlodOnSave`): nobody has to think of it.
 */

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
  unavailable: () => noScene() ?? compileUnavailable(),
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

/**
 * The oversampling an approximated layer's bake does not survive at the pinned engine (engine
 * session, 2026-11-09): such a layer is refused until its fix is pinned (`docs/fr/ecarts-moteur.md`).
 */
const REFUSED_MULTISAMPLING = [3, 5, 6, 7]

/** The first layer of the job whose approximation oversamples by a refused factor, or null. */
function refusedLayerOf(options: Options): string | null {
  const layers = records(isRecord(options.hlod) ? options.hlod.layers : undefined)
  const refused = layers.find(
    layer =>
      isRecord(layer.approximation) &&
      REFUSED_MULTISAMPLING.includes(Number(layer.approximation.multiSampling)),
  )
  return refused ? String(refused.name) : null
}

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
  const refused = refusedLayerOf(built.options)
  if (refused)
    throw new Error(
      `${refused}: an approximated layer oversampled ${REFUSED_MULTISAMPLING.join(', ')} times is not built yet (the engine's fix is not pinned): set its approximation.multiSampling to 0, 2, 4 or 8`,
    )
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
  followInStatusLine(i18n.t('actions.level.buildHlod'), [job.id])
  return { ...jobSummary(job), actors: built.actors.length, leftOut: built.leftOut }
}

export const BUILD_HLOD_ACTIONS: ActionDef[] = [BUILD_HLOD]
