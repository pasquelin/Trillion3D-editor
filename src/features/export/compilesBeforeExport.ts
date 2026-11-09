import { RefusalForPerson } from '@/core/actions/registry'
import {
  isFinal,
  jobById,
  openProjectJobs,
  useCompileStore,
  type CompileJob,
} from '@/features/compile/compileStore'
import { i18n } from '@/i18n/i18n'
import { onBridgeLink } from '@/mcp/bridgeClient'
import { writeLog } from '@/stores/editor'

/** How a compile that did not finish ended, as an agent reads it. */
const ENDED: Partial<Record<CompileJob['state'], string>> = {
  failed: 'failed',
  cancelled: 'was cancelled',
}

/** The same, as a person reads it. */
const ENDED_WORDS: Partial<Record<CompileJob['state'], string>> = {
  failed: 'export.compileFailed',
  cancelled: 'export.compileCancelled',
}

/** The models being compiled, as the log names them. */
const modelsOf = (jobs: readonly CompileJob[]): string => jobs.map(job => job.source).join(', ')

/**
 * Every compile of the open project still running, waited for just before a game is built, whoever
 * started it — a picture saved into a model, character.save, character.restoreSource,
 * compile.rebuild, the models a scene prepares on opening (`prepareModels`): the game packs the
 * compiled models as they stand, and would hold an old texture or a half-written compile. Said
 * once in the log while it waits. A compile that failed or was stopped refuses the export, its
 * model and how it ended named; so does the bridge going away under one, which then moves no more.
 */
export async function compilesBeforeExport(): Promise<void> {
  const running = openProjectJobs(useCompileStore.getState().jobs).filter(job => !isFinal(job))
  if (running.length === 0) return
  writeLog('info', 'export', i18n.t('export.waitingCompiles', { models: modelsOf(running) }))
  const { waitForJob } = await import('@/features/compile/jobs')
  const ended = await whileBridgeHolds(running, Promise.all(running.map(job => waitForJob(job.id))))
  const stopped = ended.filter(job => job.state !== 'done')
  if (stopped.length === 0) return
  throw new RefusalForPerson(
    `Not exported: the compile of ${stopped
      .map(job => `${job.source} ${ENDED[job.state] ?? `stopped (${job.state})`}`)
      .join(
        ', and of ',
      )}, and the game would pack its model as it stood before. Compile it again (compile.rebuild), then export.`,
    stopped.map(job =>
      i18n.t(ENDED_WORDS[job.state] ?? 'export.compileFailed', { model: job.source }),
    ),
  )
}

/**
 * `waiting`, refused should the bridge go away while one of `jobs` it runs is not done: such a
 * compile no longer moves. Its listener let go of either way.
 */
function whileBridgeHolds<T>(jobs: readonly CompileJob[], waiting: Promise<T>): Promise<T> {
  const onBridge = jobs.filter(job => job.runner === 'bridge')
  if (onBridge.length === 0) return waiting
  let stop = (): void => undefined
  const lost = new Promise<never>((_, reject) => {
    stop = onBridgeLink(link => {
      const left = link ? [] : onBridge.filter(job => jobById(job.id)?.state !== 'done')
      if (left.length === 0) return
      reject(
        new RefusalForPerson(
          `Not exported: the MCP bridge went away while it compiled ${modelsOf(left)}; start the bridge again (pnpm bridge) and compile them again (compile.rebuild), then export.`,
          [i18n.t('export.compileBridgeLost', { models: modelsOf(left) })],
        ),
      )
    })
  })
  return Promise.race([waiting, lost]).finally(() => stop())
}
