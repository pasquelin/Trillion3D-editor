import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Job } from '@shared/domain/job'
import { useJobs } from '@/stores/jobs'
import { connectLanding } from './landing'

const { runAction } = vi.hoisted(() => ({ runAction: vi.fn() }))
vi.mock('@/core/actions/registry', () => ({ runAction }))

// `as`: landing reads the id, the status and the files alone.
const job = (id: string, status: Job['status'], assetIds: string[] = []) =>
  ({ id, status, assetIds }) as Job

describe('what follows a generation', () => {
  beforeEach(() => {
    runAction.mockClear()
    useJobs.setState({ jobs: [] })
  })

  it('compiles the models a finishing job filed, and touches nothing else', () => {
    const stop = connectLanding()
    useJobs.setState({ jobs: [job('a', 'running')] })
    useJobs.setState({
      jobs: [job('a', 'succeeded', ['Models/robot.glb', 'Images/robot preview.png'])],
    })
    stop()
    expect(runAction.mock.calls).toEqual([['compile.model', { path: 'Models/robot.glb' }, 'ui']])
  })

  it('follows a job a reload resumed, already running when it connects', () => {
    useJobs.setState({ jobs: [job('a', 'running')] })
    const stop = connectLanding()
    useJobs.setState({ jobs: [job('a', 'succeeded', ['Models/robot.glb'])] })
    stop()
    expect(runAction).toHaveBeenCalledTimes(1)
  })

  it('leaves alone what finished before, and what failed', () => {
    useJobs.setState({ jobs: [job('old', 'succeeded', ['Models/old.glb'])] })
    const stop = connectLanding()
    useJobs.setState({
      jobs: [job('old', 'succeeded', ['Models/old.glb']), job('bad', 'running')],
    })
    useJobs.setState({
      jobs: [job('old', 'succeeded', ['Models/old.glb']), job('bad', 'failed', ['Models/bad.glb'])],
    })
    stop()
    expect(runAction).not.toHaveBeenCalled()
  })

  it('compiles once, however often the store moves afterwards', () => {
    const stop = connectLanding()
    useJobs.setState({ jobs: [job('a', 'running')] })
    useJobs.setState({ jobs: [job('a', 'succeeded', ['Models/robot.glb'])] })
    useJobs.setState({ jobs: [job('a', 'succeeded', ['Models/robot.glb'])] })
    stop()
    expect(runAction).toHaveBeenCalledTimes(1)
  })
})
