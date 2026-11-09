import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { compileJob } from '@/testing/compileJob-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import {
  onModelCompiled,
  onModelRecompiled,
  useCompileStore,
  type CompileJob,
  type CompileJobState,
} from './compileStore'

const job = (id: string, state: CompileJobState): CompileJob =>
  compileJob(id, state, { manifest: `Models/${id}/native/full/manifest.json` })

const put = (...jobs: CompileJob[]) => useCompileStore.setState({ jobs })

describe('a model compiled, as the scene is told it', () => {
  beforeEach(() => {
    useProjectStore.setState({
      fs: memoryFileSystem(),
      // `as`: the store reads the record's id alone here.
      record: { id: 'project', storage: 'opfs' } as ProjectRecord,
    })
    put(job('Old', 'done'))
  })

  it('is told once, when a job seen under way is done — not for one done already, nor one failed', () => {
    const listen = vi.fn()
    const stop = onModelCompiled(listen)

    put(job('Old', 'done'), job('Crate', 'compiling'), job('Lid', 'compiling'))
    put(job('Old', 'done'), job('Crate', 'done'), job('Lid', 'failed'))
    put(job('Old', 'done'), job('Crate', 'done'), job('Lid', 'failed'))
    stop()

    expect(listen.mock.calls.map(([told]) => told.id)).toEqual(['Crate'])
  })

  it('is told to the scene for a compile that places no actor of its own', () => {
    const listen = vi.fn()
    const stop = onModelRecompiled(listen)

    // `Crate` compiled again; `Lid`, a first compile that places its actor, which loads it.
    put(job('Crate', 'compiling'), { ...job('Lid', 'compiling'), place: true })
    put(job('Crate', 'done'), { ...job('Lid', 'done'), place: true })
    stop()

    expect(listen.mock.calls).toEqual([['Models/Crate/native/full/manifest.json']])
  })
})
