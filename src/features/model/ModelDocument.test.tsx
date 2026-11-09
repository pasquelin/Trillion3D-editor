// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { useCompileStore, type CompileJob } from '@/features/compile/compileStore'
import { i18n } from '@/i18n/i18n'
import { ModelDocument } from './ModelDocument'

const { compiledModelOf, modelTabBecomesCharacter } = vi.hoisted(() => ({
  compiledModelOf: vi.fn(),
  modelTabBecomesCharacter: vi.fn(),
}))

vi.mock('@/features/compile/compiledModelOf', () => ({ compiledModelOf }))
vi.mock('@/features/shell/documents', () => ({ modelTabBecomesCharacter }))

const SOURCE = 'Models/Chest.glb'

/** The compile of the tab's model, in the open project, at the step `patch` says. */
const job = (patch: Partial<CompileJob>): CompileJob => ({
  id: 'c1',
  source: SOURCE,
  target: 'Models/Chest',
  project: { id: 'project', storage: 'memory' },
  options: {},
  place: false,
  runner: 'page',
  asked: null,
  state: 'compiling',
  phase: 'primitive',
  ratio: 0,
  completed: null,
  total: null,
  log: [],
  error: null,
  manifest: null,
  files: 0,
  bytes: 0,
  triangles: null,
  compileMs: null,
  peakBytes: null,
  started: 0,
  finished: null,
  ...patch,
})

beforeEach(() => {
  compiledModelOf.mockReset()
  modelTabBecomesCharacter.mockReset()
  openInStore(memoryFileSystem())
  useCompileStore.setState({ jobs: [] })
})

describe('a model waiting on its tab', () => {
  it('says it is compiling while the engine has nothing to draw yet', () => {
    compiledModelOf.mockReturnValue(new Promise(() => {}))
    render(<ModelDocument path="Models/Chest.glb" />)

    expect(screen.getByText(i18n.t('documents.model.compiling'))).toBeInTheDocument()
    expect(compiledModelOf).toHaveBeenCalledWith('Models/Chest.glb')
  })

  it('shows how far its compile has gone, step by step', () => {
    compiledModelOf.mockReturnValue(new Promise(() => {}))
    useCompileStore.setState({ jobs: [job({ state: 'reading', completed: 1, total: 4 })] })
    render(<ModelDocument path={SOURCE} />)

    expect(screen.getByText(i18n.t('documents.model.reading'))).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25')

    act(() => useCompileStore.setState({ jobs: [job({ ratio: 0.42 })] }))
    expect(screen.getByText(i18n.t('documents.model.compiling'))).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42')
  })

  it.each([
    ['waits its turn', job({ state: 'queued' })],
    ['belongs to another project', job({ project: { id: 'other', storage: 'memory' } })],
    ['ended', job({ state: 'cancelled', ratio: 0.5 })],
  ])('draws no bar for a compile that %s', (_case, held) => {
    compiledModelOf.mockReturnValue(new Promise(() => {}))
    useCompileStore.setState({ jobs: [held] })
    render(<ModelDocument path={SOURCE} />)

    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it.each([
    ['it did not compile', () => Promise.resolve(null)],
    ['the compile could not start', () => Promise.reject(new Error('no compiler'))],
  ])('says so when %s, and stays', async (_case, answer) => {
    compiledModelOf.mockImplementation(answer)
    render(<ModelDocument path="Models/Chest.glb" />)

    expect(await screen.findByText(i18n.t('documents.model.notCompiled'))).toBeInTheDocument()
    expect(modelTabBecomesCharacter).not.toHaveBeenCalled()
  })

  it('gives way to its character tab once compiled', async () => {
    compiledModelOf.mockResolvedValue('Models/Chest/native/full/manifest.json')
    render(<ModelDocument path="Models/Chest.glb" />)

    await waitFor(() =>
      expect(modelTabBecomesCharacter).toHaveBeenCalledWith(
        'Models/Chest.glb',
        'Models/Chest/native/full/manifest.json',
      ),
    )
  })
})
