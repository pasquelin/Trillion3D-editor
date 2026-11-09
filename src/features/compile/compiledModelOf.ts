import { runAction } from '@/core/actions/registry'
import { compiledManifestIn } from '@/model/compiledModel'
import { projectFs } from '@/stores/project'
import { isFinal, jobById, newestCompileOf, useCompileStore, type CompileJob } from './compileStore'
import { jobIdIn } from './jobSummary'
import { modelFolderOf } from './modelSource'

/** The job `compile.model` answered it started (`jobSummary`), or none. */
const startedJobOf = (answer: unknown): CompileJob | null => {
  const id = jobIdIn(answer)
  return id === null ? null : (jobById(id) ?? null)
}

async function findOrCompile(source: string): Promise<string | null> {
  // Another project's model at the same path is another model, which this one never places.
  let job = newestCompileOf(useCompileStore.getState().jobs, one => one.source === source)
  if (job?.state === 'done') return job.manifest
  const { JobGone, waitForJob } = await import('./jobs')
  if (!job || isFinal(job)) {
    const held = await compiledManifestIn(projectFs(), modelFolderOf(source))
    if (held) return held.path
    // Through the action an agent calls, which answers the job it started.
    const started = await runAction('compile.model', { path: source }, 'ui')
    job = started.ok ? startedJobOf(started.data) : null
  }
  // One that left the list unfinished compiled nothing to place.
  if (job && !isFinal(job))
    job = await waitForJob(job.id).catch((error: unknown) => {
      if (error instanceof JobGone) return null
      throw error
    })
  return job?.state === 'done' ? job.manifest : null
}

/** Who is asking now, by source: a drop and a tab asking together start one compile. */
const asked = new Map<string, Promise<string | null>>()

/**
 * The compiled model of a model's source: the compile its download started, waited for; else one
 * made before; else one started now. A compile that failed or was stopped holds nothing back: what
 * an earlier one left places, else it compiles again. `null` when it did not compile: the compile
 * has said why, and the file stays in the project for another try.
 */
export function compiledModelOf(source: string): Promise<string | null> {
  const known = asked.get(source)
  if (known) return known
  const answer = findOrCompile(source).finally(() => asked.delete(source))
  asked.set(source, answer)
  return answer
}
