import { runAction } from '@/core/actions/registry'
import { modelFolderOfManifest } from '@/model/compiledModel'
import { watchStaleModels } from '@/runtime/modelLoadHook'
import { writeLog } from '@/stores/editor'
import { onProjectChange } from '@/stores/project'
import { messageOf } from '@shared/guards'

/**
 * Compiles again each model whose cache the engine refused as an older compiler's
 * (`runtime/build.ts`): a project made before the engine moved its cache format keeps such
 * caches. The manifest the compile writes loads the model anew (`viewport/useViewport`). Once per
 * model and project opened: a second refusal — the compile failed, or wrote a cache the engine
 * refuses again — is said in the log, never compiled again in a loop.
 */
export function startStaleModelRecompile(): () => void {
  const asked = new Set<string>()
  const stopProject = onProjectChange(() => asked.clear())
  const stopStale = watchStaleModels((manifest, error) => {
    const model = modelFolderOfManifest(manifest)
    if (asked.has(model)) return writeLog('error', 'compile', `${model}: ${messageOf(error)}`)
    asked.add(model)
    void runAction('compile.rebuild', { model }, 'ui').then(rebuilt => {
      if (!rebuilt.ok) writeLog('error', 'compile', `${model}: ${rebuilt.error}`)
    })
  })
  return () => {
    stopStale()
    stopProject()
  }
}
