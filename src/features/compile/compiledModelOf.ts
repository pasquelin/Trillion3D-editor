import { isRecord } from '@shared/guards'
import { runAction } from '@/core/actions/registry'
import { compiledManifestIn } from '@/model/compiledModel'
import { projectFs } from '@/stores/project'
import { isFinal, jobById, openProjectJobs, useCompileStore, type CompileJob } from './compileStore'

/** The longest one wait lasts before the job is read again. */
const WAIT_MS = 50_000

/**
 * The newest compile of `source` this session knows in the open project, or none: another
 * project's model at the same path is another model, which this one never places.
 */
const newestCompileOf = (source: string): CompileJob | null =>
  openProjectJobs(useCompileStore.getState().jobs).find(job => job.source === source) ?? null

/** The job `compile.model` answered it started (`jobSummary`), or none. */
const startedJobOf = (answer: unknown): CompileJob | null =>
  isRecord(answer) && typeof answer.id === 'string' ? (jobById(answer.id) ?? null) : null

async function findOrCompile(source: string): Promise<string | null> {
  let job = newestCompileOf(source)
  if (job?.state === 'done') return job.manifest
  const { modelFolderOf, waitForJob } = await import('./jobs')
  if (!job || isFinal(job)) {
    const held = await compiledManifestIn(projectFs(), modelFolderOf(source))
    if (held) return held.path
    // Through the action an agent calls, which answers the job it started.
    const started = await runAction('compile.model', { path: source }, 'ui')
    job = started.ok ? startedJobOf(started.data) : null
  }
  while (job && !isFinal(job)) job = await waitForJob(job.id, WAIT_MS)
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
