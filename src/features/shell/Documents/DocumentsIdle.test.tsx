// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import type { DockviewApi, DockviewGroupPanel, IWatermarkPanelProps } from 'dockview-react'
import { render, screen } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import { DocumentsIdle } from './DocumentsIdle'

vi.mock('../commands', () => ({ COMMANDS: { openProject: vi.fn(), newProject: vi.fn() } }))

/** What Dockview hands a watermark. `group` is set only on the per-group mount. */
const watermark = (group?: DockviewGroupPanel): IWatermarkPanelProps => ({
  // Never read: the component branches on `group` alone, and a real api needs a live Dockview.
  containerApi: {} as DockviewApi,
  group,
})

/** A project as the store holds one; only its presence is read here. */
const PROJECT: Project = {
  format: 't3d-project',
  version: 1,
  id: 'p_test',
  name: 'Lot 7',
  description: '',
  startLevel: 'Scenes/Main.scene.json',
  created: 0,
  template: 'empty',
}

beforeEach(() => {
  useProjectStore.setState({ project: null, known: true })
})

/** Ported from ADS's `DocumentsIdle.test.tsx`, where the centre talks to the assistant. */
describe('the empty centre', () => {
  it('offers the two ways to a project when there is none', () => {
    render(<DocumentsIdle {...watermark()} />)

    expect(screen.getByRole('button', { name: 'Ouvrir un projet' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Créer un projet' })).toBeInTheDocument()
  })

  it('says no document is open inside a project', () => {
    useProjectStore.setState({ project: PROJECT })
    render(<DocumentsIdle {...watermark()} />)

    expect(screen.getByText(/Aucun document ouvert/)).toBeInTheDocument()
  })

  // Dockview mounts the factory per EMPTY GROUP as well: a split left empty is not a missing project.
  it('stays a plain message when it fills a group rather than the centre', () => {
    // Only the presence of a group is read: a real one needs a live Dockview.
    render(<DocumentsIdle {...watermark({} as DockviewGroupPanel)} />)

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText(/Aucun document ouvert/)).toBeInTheDocument()
  })
})
