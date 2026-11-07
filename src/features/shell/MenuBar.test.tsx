// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { createPanelsStore, PanelsProvider } from '@pasquelin/panels'
import { act, render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDocumentOfKind } from '@/features/document/newDocument'
import type { CreatableKind } from '@/features/document/creatable'
import { materialDocuments } from '@/features/material/materialDocuments'
import { newInstance } from '@/model/materialAsset'
import type { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import { COMMANDS } from './commands'
import { documentId, useFrontDocument } from './documents'
import { MenuBar } from './MenuBar'
import type { CommandId } from './commands'

vi.mock('./commands', () => ({
  COMMANDS: { newDocument: vi.fn(), newProject: vi.fn() },
}))

vi.mock('@/features/document/newDocument', () => ({ createDocumentOfKind: vi.fn() }))

const PROJECT: Project = {
  format: 't3d-project',
  version: 1,
  id: 'p-test',
  name: 'Test',
  description: '',
  startLevel: '',
  created: 0,
  template: 'basic',
}

function renderBar() {
  render(
    <PanelsProvider store={createPanelsStore()} storage={null}>
      <MenuBar />
    </PanelsProvider>,
  )
}

async function openNewFile() {
  await userEvent.click(screen.getByRole('menuitem', { name: 'Fichier' }))
  await userEvent.click(screen.getByRole('menuitem', { name: /^Nouveau fichier/ }))
}

beforeEach(() => {
  vi.clearAllMocks()
  useProjectStore.setState({ project: PROJECT })
})

describe('Window over a material', () => {
  const PATH = 'Materials/Glass.mtlx'

  // Brought forward before its file is read, it counts as one with a graph: the rows follow the
  // read, with no other tab coming forward for them to be worked out again.
  it('takes the graph’s panels away once the file reads as an instance', async () => {
    materialDocuments.forget(PATH)
    useFrontDocument.setState({ id: documentId('material', PATH) })
    renderBar()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Fenêtre' }))
    expect(screen.queryByRole('menuitemcheckbox', { name: /^Palette/ })).toBeTruthy()

    act(() => void materialDocuments.hold(PATH, newInstance('Materials/Parent.mtlx')))

    await waitFor(() =>
      expect(screen.queryByRole('menuitemcheckbox', { name: /^Palette/ })).toBeNull(),
    )
    materialDocuments.forget(PATH)
    useFrontDocument.setState({ id: null })
  })
})

describe('File › New', () => {
  it.each<[RegExp, CommandId]>([
    [/^Nouveau…/, 'newDocument'],
    [/^Nouveau projet…/, 'newProject'],
  ])('« %s » runs %s, as ADS’s File menu does', async (label, command) => {
    renderBar()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Fichier' }))

    await userEvent.click(screen.getByRole('menuitem', { name: label }))

    expect(COMMANDS[command]).toHaveBeenCalledOnce()
  })

  it('opens its rows to the side, the menu under it still up', async () => {
    renderBar()
    await openNewFile()

    expect(screen.getAllByRole('menu')).toHaveLength(2)
    expect(screen.getByRole('menuitem', { name: /^Interface/ })).toBeTruthy()
  })

  it.each<[string, CreatableKind]>([
    ['Scène', 'level'],
    ['Interface', 'gui'],
    ['Script', 'script'],
  ])('« %s » opens the window on its section and closes every menu', async (label, kind) => {
    renderBar()
    await openNewFile()

    await userEvent.click(screen.getByRole('menuitem', { name: new RegExp(`^${label}`) }))

    expect(createDocumentOfKind).toHaveBeenCalledWith(kind)
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  /** `aria-disabled` rather than `disabled`: a disabled button gets no hover, so the tip saying
   * why it is greyed never showed. The row still refuses the press. */
  it('greys its rows without a project, as a document needs one', async () => {
    useProjectStore.setState({ project: null })
    renderBar()
    await openNewFile()

    const row = screen.getByRole('menuitem', { name: /^Scène/ })
    expect(row).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(row)
    expect(createDocumentOfKind).not.toHaveBeenCalled()
  })

  it('opens from the keyboard and comes back with ArrowLeft', async () => {
    renderBar()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Fichier' }))
    const row = screen.getByRole('menuitem', { name: /^Nouveau fichier/ })
    row.focus()

    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getAllByRole('menu')).toHaveLength(2)

    await userEvent.keyboard('{ArrowLeft}')
    expect(screen.getAllByRole('menu')).toHaveLength(1)
    expect(document.activeElement).toBe(row)
  })
})
