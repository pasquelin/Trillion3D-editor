// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { StrictMode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, registerActions } from '@/core/actions/registry'
import { useKnownRecords } from '@/project/projects'
import { useLogStore } from '@/stores/editor'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { Projects } from './Projects'

/**
 * Ported from AI Desktop Studio's `Projects.test.tsx`. Its gestures are the project store's; the
 * editor's are actions, stood in for here so each case reads what the row asked for. The list is
 * the browser's database, a map here, read through the real `listProjects`.
 */

const { rows, createDocumentOfKind, askConfirm } = vi.hoisted(() => ({
  rows: new Map<string, ProjectRecord>(),
  createDocumentOfKind: vi.fn((_kind: string) => Promise.resolve()),
  askConfirm: vi.fn((_title: string, _message: string) => Promise.resolve(false)),
}))

vi.mock('@/vfs/database', () => ({
  STORES: { projects: 'projects', settings: 'settings' },
  dbAll: () => Promise.resolve([...rows.values()]),
  dbGet: (_store: string, id: string) => Promise.resolve(rows.get(id)),
  dbPut: () => Promise.resolve(),
  dbDelete: () => Promise.resolve(),
}))

vi.mock('@/features/document/newDocument', () => ({ createDocumentOfKind }))

vi.mock('@/features/shell/dialogStore', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/shell/dialogStore')>()),
  askConfirm: (title: string, message: string) => askConfirm(title, message),
}))

const ran = {
  open: vi.fn((_input: unknown) => undefined),
  openFolder: vi.fn((_input: unknown) => undefined),
  rename: vi.fn((_input: unknown): unknown => undefined),
  forget: vi.fn((_input: unknown) => undefined),
  delete: vi.fn((_input: unknown) => undefined),
}

registerActions(
  (['open', 'openFolder', 'rename', 'forget', 'delete'] satisfies (keyof typeof ran)[]).map(verb =>
    defineAction({
      name: `project.${verb}`,
      title: `actions.project.${verb}`,
      description: 'Stands for the project action of that name.',
      input: z.record(z.string(), z.unknown()),
      risk: 'read',
      run: input => ran[verb](input),
    }),
  ),
)

const DAY = 86_400_000

const SUMMER: ProjectRecord = {
  id: 'summer',
  name: 'Summer',
  storage: 'opfs',
  created: Date.UTC(2026, 4, 1),
  opened: Date.UTC(2026, 7, 10),
}

function setKnown(projects: ProjectRecord[]): void {
  rows.clear()
  for (const project of projects) rows.set(project.id, project)
}

/** Drawn, and the database answered: the list waits for it, as ADS's waits for its settings. */
async function renderPanel(): Promise<void> {
  render(
    <StrictMode>
      <Projects />
    </StrictMode>,
  )
  if (rows.size) await screen.findAllByRole('listitem')
  else await screen.findByText('Créer votre premier projet')
}

beforeEach(() => {
  vi.clearAllMocks()
  setKnown([SUMMER])
  useKnownRecords.setState({ records: null })
  useProjectStore.setState({ record: null, project: null, fs: null })
  useLogStore.setState({ entries: [], unread: [], failures: 0 })
  Reflect.deleteProperty(window, 'showDirectoryPicker')
})

describe('the projects panel', () => {
  it('lists what this browser knows', async () => {
    await renderPanel()

    expect(screen.getByText('Summer')).toBeInTheDocument()
  })

  /**
   * The order is the date the PROJECT was made, newest first — never the database's, nor the
   * last opening's. Held here as well as on `listProjects`: the sort can be right while the panel
   * reads the raw array.
   */
  it('lists the newest-made project first, whatever order the database holds', async () => {
    setKnown([
      { ...SUMMER, id: 'old', name: 'Old', created: Date.UTC(2026, 0, 1) },
      { ...SUMMER, id: 'new', name: 'New', created: Date.UTC(2026, 7, 13) },
    ])

    await renderPanel()

    const names = screen.getAllByRole('listitem').map(row => row.textContent)
    expect(names[0]).toContain('New')
    expect(names[1]).toContain('Old')
  })

  /**
   * The defect the whole ordering answers: an opening rewrites the last-opened date, so a list
   * drawn from it reshuffled under the pointer that had just aimed at a row.
   */
  it('does not reorder itself when a project is opened', async () => {
    const old = { ...SUMMER, id: 'old', name: 'Old', created: Date.UTC(2026, 0, 1) }
    setKnown([old, { ...SUMMER, id: 'new', name: 'New', created: Date.UTC(2026, 7, 13) }])
    ran.open.mockImplementationOnce(() => {
      // What an opening writes back: the one opened is now the last opened.
      const reopened = { ...old, opened: Date.now() }
      rows.set('old', reopened)
      useProjectStore.setState({ record: reopened })
    })
    await renderPanel()

    await userEvent.click(screen.getByText('Old'))

    expect(screen.getAllByRole('listitem')[0]?.textContent).toContain('New')
  })

  /**
   * Here choosing IS opening — there is no second state, which is why the row wears the editor's
   * one selection fill. The role stays `listitem`: a row that only opens has nothing to announce.
   */
  it('paints the open project, and only that one', async () => {
    setKnown([SUMMER, { ...SUMMER, id: 'winter', name: 'Winter', created: SUMMER.created - DAY }])
    useProjectStore.setState({ record: SUMMER })

    await renderPanel()

    const [summer, winter] = screen.getAllByRole('listitem')
    expect(summer).toHaveAttribute('data-selected', 'true')
    expect(summer).not.toHaveAttribute('aria-selected')
    expect(winter).not.toHaveAttribute('data-selected')
  })

  it('paints none of them while no project is open', async () => {
    await renderPanel()

    expect(screen.getByRole('listitem')).not.toHaveAttribute('data-selected')
  })

  // A single click, not a double: a project is a place to go, not a row to pick.
  it('opens a project on one click', async () => {
    await renderPanel()

    await userEvent.click(screen.getByText('Summer'))

    expect(ran.open).toHaveBeenCalledWith({ id: 'summer' })
  })

  // ADS's store refuses it; here the panel does, since `project.open` would settle and reload.
  it('does not reopen the project already open', async () => {
    useProjectStore.setState({ record: SUMMER })
    await renderPanel()

    await userEvent.click(screen.getByText('Summer'))

    expect(ran.open).not.toHaveBeenCalled()
  })

  /**
   * A window drawing nothing reads as a bug, and this is the very first screen a fresh browser
   * shows: the emptiness has to say what to do about it.
   */
  it('says what to do rather than standing empty on a fresh browser', async () => {
    Reflect.set(window, 'showDirectoryPicker', () => Promise.reject(new Error('not picked')))
    setKnown([])
    await renderPanel()

    expect(screen.getByText('Créer votre premier projet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Créer un projet' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ouvrir un projet' })).toBeInTheDocument()
  })

  it('offers both ways out of that emptiness', async () => {
    Reflect.set(window, 'showDirectoryPicker', () => Promise.reject(new Error('not picked')))
    setKnown([])
    await renderPanel()

    await userEvent.click(screen.getByRole('button', { name: 'Créer un projet' }))
    expect(createDocumentOfKind).toHaveBeenCalledWith('project')

    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir un projet' }))
    expect(ran.openFolder).toHaveBeenCalled()
  })

  // Only Chrome and Edge open a folder of the disk: elsewhere the button would promise nothing.
  it('offers no folder where the browser cannot pick one', async () => {
    setKnown([])
    await renderPanel()

    expect(screen.queryByRole('button', { name: 'Ouvrir un projet' })).toBeNull()
  })

  /**
   * The row opens on a SINGLE click, and its menu offers to forget the project. Left to bubble,
   * the press that opens the menu would open the very project it is about to drop.
   */
  it('does not open the project when its menu button is pressed', async () => {
    await renderPanel()

    await userEvent.click(screen.getByRole('button', { name: 'Actions du projet' }))

    expect(screen.getByRole('menuitem', { name: 'Retirer de la liste' })).toBeInTheDocument()
    expect(ran.open).not.toHaveBeenCalled()
  })

  /**
   * The same trap through the right-click: `ContextMenu` portals to `body`, but React bubbles
   * synthetic events through the REACT tree, so the press reached the cell.
   */
  it('does not open the project when a row of its context menu is chosen', async () => {
    setKnown([{ ...SUMMER, storage: 'folder' }])
    await renderPanel()

    await userEvent.pointer({ target: screen.getByText('Summer'), keys: '[MouseRight]' })
    await userEvent.click(screen.getByRole('menuitem', { name: 'Retirer de la liste' }))

    expect(ran.forget).toHaveBeenCalledWith({ id: 'summer' })
    expect(ran.open).not.toHaveBeenCalled()
  })
})

/**
 * Each storage refuses one row and says why, rather than dropping it: the menu keeps its shape,
 * and a greyed row keeps the tooltip that is the only place the reason is written.
 */
describe('what the row menu offers each storage', () => {
  const rowNamed = (name: string) => screen.getByRole('menuitem', { name })

  it('offers to open another project, not the one already open', async () => {
    setKnown([SUMMER, { ...SUMMER, id: 'winter', name: 'Winter', created: SUMMER.created - DAY }])
    useProjectStore.setState({ record: SUMMER })
    await renderPanel()

    await userEvent.pointer({ target: screen.getByText('Summer'), keys: '[MouseRight]' })
    expect(rowNamed('Ouvrir')).toHaveAttribute('aria-disabled', 'true')
    expect(rowNamed('Ouvrir')).toHaveAttribute('data-tooltip-content', 'Ce projet est déjà ouvert')
    await userEvent.keyboard('{Escape}')

    await userEvent.pointer({ target: screen.getByText('Winter'), keys: '[MouseRight]' })
    await userEvent.click(rowNamed('Ouvrir'))
    expect(ran.open).toHaveBeenCalledExactlyOnceWith({ id: 'winter' })
  })

  it('refuses to forget a project of the browser, saying why', async () => {
    await renderPanel()

    await userEvent.pointer({ target: screen.getByText('Summer'), keys: '[MouseRight]' })
    await userEvent.click(rowNamed('Retirer de la liste'))

    expect(rowNamed('Retirer de la liste')).toHaveAttribute('aria-disabled', 'true')
    expect(rowNamed('Retirer de la liste').getAttribute('data-tooltip-content')).toContain(
      'Supprimez-le',
    )
    expect(ran.forget).not.toHaveBeenCalled()
  })

  it('refuses to delete a folder of the disk, saying why', async () => {
    setKnown([{ ...SUMMER, storage: 'folder' }])
    await renderPanel()

    await userEvent.pointer({ target: screen.getByText('Summer'), keys: '[MouseRight]' })
    await userEvent.click(rowNamed('Supprimer'))

    expect(rowNamed('Supprimer')).toHaveAttribute('aria-disabled', 'true')
    expect(rowNamed('Supprimer').getAttribute('data-tooltip-content')).toContain('Retirez-le')
    expect(askConfirm).not.toHaveBeenCalled()
  })

  // Nothing in the editor can put a project of the browser back: the row asks, Cancel first.
  it('asks before deleting a project of the browser, and deletes nothing on a no', async () => {
    await renderPanel()

    await userEvent.pointer({ target: screen.getByText('Summer'), keys: '[MouseRight]' })
    await userEvent.click(rowNamed('Supprimer'))

    // Matched loosely: the French title holds non-breaking spaces inside its guillemets.
    expect(askConfirm).toHaveBeenCalledWith(
      expect.stringMatching(/^Supprimer\s«\sSummer\s»\s\?$/),
      'Ses fichiers dans le navigateur seront effacés définitivement.',
    )
    expect(ran.delete).not.toHaveBeenCalled()
  })

  it('deletes it once the person said yes', async () => {
    askConfirm.mockResolvedValueOnce(true)
    await renderPanel()

    await userEvent.pointer({ target: screen.getByText('Summer'), keys: '[MouseRight]' })
    await userEvent.click(rowNamed('Supprimer'))

    expect(ran.delete).toHaveBeenCalledExactlyOnceWith({ id: 'summer' })
  })
})

describe('the room a project row is given', () => {
  /**
   * Two steps of text on every line: at the control height they fill the row edge to edge, so the
   * shape it declares is the whole fix — and nothing else here would notice it going away.
   */
  it('asks for the stacked height, not the height of a one-line row', async () => {
    setKnown([SUMMER, { ...SUMMER, id: 'winter', name: 'Winter', created: SUMMER.created - DAY }])

    await renderPanel()

    // 44 + 4 of gap, twice: the stacked gauge, not the 28 of `--sc-control`.
    expect(screen.getByRole('list')).toHaveStyle({ height: '96px' })
  })
})

/**
 * Renaming, held by the panel because the double-click that starts it lands on the collection
 * cell and only one row may hold a field at a time. Rendered under StrictMode throughout, as the
 * editor runs: without it, a suite watched the field open while no rename in the app did.
 */
describe('renaming from the panel', () => {
  const field = () => screen.getByRole('textbox', { name: 'Renommer' })

  const startFromMenu = async (): Promise<void> => {
    await userEvent.click(screen.getByRole('button', { name: 'Actions du projet' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Renommer' }))
  }

  it('opens the field on a double-click, and leaves it focused', async () => {
    await renderPanel()

    await userEvent.dblClick(screen.getByText('Summer'))

    expect(field()).toHaveFocus()
  })

  it('opens the field from the row menu, without waiting for a frame', async () => {
    await renderPanel()

    await startFromMenu()

    expect(field()).toHaveFocus()
  })

  it('writes the new name on Enter, and gives the row back', async () => {
    await renderPanel()
    await startFromMenu()

    await userEvent.clear(field())
    await userEvent.type(field(), 'Winter{Enter}')

    expect(ran.rename).toHaveBeenCalledExactlyOnceWith({ id: 'summer', name: 'Winter' })
    expect(screen.getByText('Summer')).toBeInTheDocument()
  })

  // Abandoning must cost nothing: `InlineRename` commits the ORIGINAL name on Escape, and a write
  // fired for it would stamp the manifest for a gesture that said no.
  it('writes nothing when the edit is abandoned', async () => {
    await renderPanel()
    await startFromMenu()

    await userEvent.type(field(), '{Escape}')

    expect(ran.rename).not.toHaveBeenCalled()
  })

  /**
   * The trap this list has and the lists `InlineRename` was written for do not: they SELECT on a
   * single click, this one OPENS — a click in the field would replace the project being renamed.
   */
  it('does not open the project when the field is clicked', async () => {
    await renderPanel()
    await startFromMenu()

    await userEvent.click(field())

    expect(ran.open).not.toHaveBeenCalled()
  })

  // The field is gone by the time the answer comes: a refusal is said in the Output Log, or a
  // rename that did nothing reads as a dead menu.
  it('says so when the rename was refused', async () => {
    ran.rename.mockImplementationOnce(() => {
      throw new Error('Winter is out of reach')
    })
    await renderPanel()
    await startFromMenu()

    await userEvent.clear(field())
    await userEvent.type(field(), 'Winter{Enter}')

    expect(useLogStore.getState().entries[0]).toMatchObject({
      source: 'project.rename',
      text: 'Winter is out of reach',
    })
  })
})
