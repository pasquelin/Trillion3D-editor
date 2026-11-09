import { isRecord } from '@shared/guards'
import { placedModel } from '@/model/compiledModel'
import { isOpenProject } from '@/stores/project'
import type { CompileJob } from './compileStore'

/**
 * A job as agents read it: the last lines of its log only, and why it failed in English (`cause`)
 * beside the person's words (`error`). The call that places its model is given in its own project
 * alone: another project's manifest names no file of the level open.
 */
export const jobSummary = (job: CompileJob) => ({
  id: job.id,
  source: job.source,
  target: job.target,
  runner: job.runner,
  state: job.state,
  phase: job.phase,
  progress: Math.round(job.ratio * 100),
  error: job.error,
  ...(job.cause ? { cause: job.cause } : {}),
  manifest: job.manifest,
  files: job.files,
  bytes: job.bytes,
  triangles: job.triangles,
  compileMs: job.compileMs,
  peakMemoryBytes: job.peakBytes,
  options: job.options,
  log: job.log.slice(-8).map(line => `${line.level}: ${line.text}`),
  ...(job.manifest && isOpenProject(job.project)
    ? { use: `level.addActor ${JSON.stringify(placedModel(job.manifest))}` }
    : {}),
})

/** The id of the job an answer names (`jobSummary`, what compile.model and compile.rebuild answer). */
export const jobIdIn = (answer: unknown): string | null =>
  isRecord(answer) && typeof answer.id === 'string' ? answer.id : null
