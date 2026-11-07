// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Job } from '@shared/domain/job'
import { render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { JobRow } from './JobRow'

const runAction = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async original => ({
  ...(await original<typeof import('@/core/actions/registry')>()),
  runAction,
}))

const job = (overrides: Partial<Job> = {}): Job => ({
  id: 'job-1',
  targetId: 'model-1',
  label: 'Flux',
  status: 'succeeded',
  progress: 1,
  createdAt: '2026-11-06T10:00:00.000Z',
  projectPath: 'here',
  assetIds: ['Skyboxes/Dusk.png'],
  ...overrides,
})

const REVEAL = { name: 'Afficher dans le Navigateur de contenu' }

beforeEach(() => {
  runAction.mockReset()
  runAction.mockResolvedValue({ ok: true, data: {} })
  // `as`: the row reads the record's id alone.
  useProjectStore.setState({ record: { id: 'here' } as ProjectRecord })
})

afterEach(() => useProjectStore.setState({ record: null }))

describe('a finished generation', () => {
  it('says where its file went, and moves nothing until it is pressed', async () => {
    render(<JobRow job={job()} />)

    expect(screen.getByText(/^Rangé\s: Skyboxes\/Dusk\.png$/)).toBeInTheDocument()
    expect(runAction).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', REVEAL))

    expect(runAction).toHaveBeenCalledWith('files.reveal', { path: 'Skyboxes/Dusk.png' }, 'ui')
  })

  it('counts what a generation of several files filed', () => {
    render(<JobRow job={job({ assetIds: ['Materials/a.png', 'Materials/b.png'] })} />)

    expect(screen.getByText('2 fichiers rangés, dont Materials/a.png')).toBeInTheDocument()
  })

  // Said on the row they pressed: the Output Log is where nobody is looking.
  it('says so on the row when the file has gone since', async () => {
    runAction.mockResolvedValue({ ok: false, error: 'No file' })
    render(<JobRow job={job()} />)

    await userEvent.click(screen.getByRole('button', REVEAL))

    await waitFor(() =>
      expect(
        screen.getByText(/^Ce fichier n’est plus là\s: Skyboxes\/Dusk\.png$/),
      ).toBeInTheDocument(),
    )
  })

  it('offers nothing for another project, whose paths name nothing here', () => {
    render(<JobRow job={job({ projectPath: 'elsewhere' })} />)

    expect(screen.queryByRole('button', REVEAL)).toBeNull()
    expect(screen.queryByText(/Skyboxes/)).toBeNull()
  })

  it('offers nothing before it has finished, or when it failed', () => {
    const { rerender } = render(<JobRow job={job({ status: 'running', assetIds: [] })} />)
    expect(screen.queryByRole('button', REVEAL)).toBeNull()

    rerender(<JobRow job={job({ status: 'failed', error: 'rejected' })} />)
    expect(screen.queryByRole('button', REVEAL)).toBeNull()
  })

  it('says what it cost as well', () => {
    render(<JobRow job={job({ cost: 3 })} />)

    expect(screen.getByText(/^Rangé\s: Skyboxes\/Dusk\.png$/)).toBeInTheDocument()
    expect(screen.getByText(/3/)).toBeInTheDocument()
  })
})

describe('a generation whose files are landing', () => {
  // Resumed with its files landed, it still reads queued: too late all the same.
  it('greys its cancel and says why, whatever its status', async () => {
    render(<JobRow job={job({ status: 'queued', progress: 0, assetIds: [], landing: true })} />)

    const cancel = screen.getByRole('button', { name: /Annuler la tâche/ })
    expect(cancel).toHaveAttribute('aria-disabled', 'true')
    expect(cancel).toHaveAttribute('data-tooltip-content', expect.stringMatching(/^Trop tard/))
    await userEvent.click(cancel)
    expect(runAction).not.toHaveBeenCalled()
  })
})
