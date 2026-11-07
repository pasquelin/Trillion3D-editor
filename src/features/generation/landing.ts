import { isFinished, type Job } from '@shared/domain/job'
import { isModelSource } from '@/model/project'
import { runAction } from '@/core/actions/registry'
import { useJobs } from '@/stores/jobs'

/**
 * What follows a generation that succeeds. It takes minutes and nobody waits for it in front of
 * the viewport, so its files stay in the folder they were filed in: nothing joins the scene, the
 * Content Browser does not move, no open document changes. A model is compiled, which is what
 * makes it usable the day someone drops it in a scene.
 */
export function connectLanding(): () => void {
  // A job counts once seen unfinished: those a reload brings back finished were dealt with.
  const running = new Set<string>()
  const follow = ({ jobs }: { jobs: readonly Job[] }) => {
    for (const job of jobs) {
      if (!isFinished(job.status)) running.add(job.id)
      else if (running.delete(job.id) && job.status === 'succeeded')
        void compileModels(job.assetIds)
    }
  }
  follow(useJobs.getState())
  return useJobs.subscribe(follow)
}

/**
 * Compiles what `paths` holds of models: what makes one usable the day it is dropped in a scene.
 * Answers once each compile is asked for (`compile.model` returns as its job starts).
 */
export function compileModels(paths: readonly string[]): Promise<unknown[]> {
  return Promise.all(
    paths.filter(isModelSource).map(path => runAction('compile.model', { path }, 'ui')),
  )
}
