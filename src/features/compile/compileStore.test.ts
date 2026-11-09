import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, registerActions } from '@/core/actions/registry'
import { onSourceRecompiled, recompile } from '@/features/character/sourceFile'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import {
  onModelCompiled,
  useCompileStore,
  type CompileJob,
  type CompileJobState,
} from './compileStore'

const job = (id: string, state: CompileJobState): CompileJob => ({
  id,
  source: 'Models/Crate.glb',
  target: 'Models/Crate',
  project: { id: 'project', storage: 'opfs' },
  options: {},
  place: false,
  runner: 'page',
  asked: null,
  state,
  phase: state,
  ratio: 0,
  completed: null,
  total: null,
  log: [],
  error: null,
  manifest: `Models/${id}/native/full/manifest.json`,
  files: 0,
  bytes: 0,
  triangles: null,
  compileMs: null,
  peakBytes: null,
  started: 0,
  finished: null,
})

const put = (...jobs: CompileJob[]) => useCompileStore.setState({ jobs })

beforeAll(() =>
  registerActions([
    defineAction({
      name: 'compile.rebuild',
      title: 'actions.compile.rebuild',
      description: 'Recompiles.',
      input: z.object({ model: z.string() }),
      risk: 'files',
      run: () => ({ id: 'Crate' }),
    }),
  ]),
)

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

  it('is told to the scene only for a compile that follows an edit of its source', async () => {
    const listen = vi.fn()
    const stop = onSourceRecompiled(listen)

    // The edit's recompile is the job `Crate`; `Lid`, a first compile that places its actor.
    await recompile('Models/Crate/native/full/manifest.json')
    put(job('Crate', 'compiling'), job('Lid', 'compiling'))
    put(job('Crate', 'done'), job('Lid', 'done'))
    stop()

    expect(listen.mock.calls).toEqual([['Models/Crate/native/full/manifest.json']])
  })
})
