import { runAction } from '@/core/actions/registry'
import { modelFolderOfManifest } from '@/model/compiledModel'
import { watchStaleModels } from '@/runtime/modelLoadHook'
import { writeLog } from '@/stores/editor'
import { onProjectChange } from '@/stores/project'
import { messageOf } from '@shared/guards'
import { isFinal, newestCompileOf, useCompileStore } from './compileStore'

/**
 * Compiles again each model whose cache the engine refused as an older compiler's
 * (`runtime/build.ts`): a project made before the engine moved its cache format keeps such
 * caches. The manifest the compile writes loads the model anew (`viewport/useViewport`).
 *
 * Once per model and project opened. Each object of a scene, and each view, loads its model on
 * its own: their refusals while the compile is asked or runs wait for it, said nowhere. One after
 * it — the compile failed, or wrote a cache the engine refuses again — is said in the log once,
 * never compiled again in a loop.
 */
export function startStaleModelRecompile(): () => void {
  /** The models asked: `true` while the asking has not answered, its job not yet listed. */
  const asked = new Map<string, boolean>()
  const said = new Set<string>()
  // A project left: an asking of its own still under way answers into nothing.
  let project = 0
  const stopProject = onProjectChange(() => {
    project += 1
    asked.clear()
    said.clear()
  })
  const stopStale = watchStaleModels((manifest, error) => {
    const model = modelFolderOfManifest(manifest)
    if (asked.get(model)) return
    const running = newestCompileOf(useCompileStore.getState().jobs, job => job.target === model)
    if (running && !isFinal(running)) return
    if (asked.has(model)) {
      if (!said.has(model)) writeLog('error', 'compile', `${model}: ${messageOf(error)}`)
      said.add(model)
      return
    }
    asked.set(model, true)
    // Asked as a person would, its refusal said in the Output Log by the action itself; outside
    // any gesture under way, which an undo would take back with the compile it never started.
    const of = project
    void runAction('compile.rebuild', { model }, 'ui', null).finally(() => {
      if (of === project) asked.set(model, false)
    })
  })
  return () => {
    stopStale()
    stopProject()
  }
}
