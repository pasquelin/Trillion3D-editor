// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen, within } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { frontRefusal, frontVerb } from '@/features/shell/frontVerbs'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'
import type { DataTable } from '@/model/dataTable'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { DATA_TABLE_ACTIONS } from '../actions'
import { dataTableDocuments } from '../dataTableDocuments'
import { pickRow, useRowClipboard } from '../dataTableEditor'
import { DataTableDetails } from './DataTableDetails'
import { DataTableDocument } from './DataTableDocument'

/** The table in the centre and the row in Details. The expected texts are French, from the bundle. */

const PATH = 'Data/Items.table.json'

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))
const held = (): DataTable => dataTableDocuments.held(PATH).value
const names = () => held().rows.map(row => row.name)

const body = () => screen.getAllByRole('row').slice(1)
const headers = () => screen.getAllByRole('columnheader').map(cell => cell.textContent)
const rowNamed = (name: string) => {
  const found = body().find(row => within(row).getAllByRole('cell')[0]?.textContent === name)
  if (!found) throw new Error(`no row ${name}`)
  return found
}

beforeAll(() => {
  registerActions(DATA_TABLE_ACTIONS)
})

beforeEach(async () => {
  useProjectStore.setState({ fs: memoryFileSystem({ 'Scenes/Main.scene.json': '{}' }) })
  dataTableDocuments.useEntries.setState({ entries: {} })
  useFrontDocument.setState({ id: documentId('dataTable', PATH) })
  const made = await runAction('dataTable.create', {
    template: 'items',
    name: 'Items',
    open: false,
  })
  if (!made.ok) throw new Error(made.error)
  pickRow(PATH, 'Sword')
})

describe('the table in the centre', () => {
  it('has a row per data row and a column per column, the Name column first', async () => {
    render(<DataTableDocument path={PATH} />)
    await settle()
    expect(headers()).toEqual(['Name', 'Description', 'Price', 'Stackable', 'Tint', 'Icon'])
    expect(body().map(row => within(row).getAllByRole('cell')[0]?.textContent)).toEqual([
      'Sword',
      'Potion',
      'Key',
    ])
    expect(within(rowNamed('Potion')).getAllByRole('cell')[2]?.textContent).toBe('25')
  })

  it('writes a number as Details does, in the language spoken', async () => {
    await runAction('dataTable.setRow', { path: PATH, key: 'Key', values: { Price: 12.5 } })
    render(<DataTableDocument path={PATH} />)
    await settle()
    expect(within(rowNamed('Key')).getAllByRole('cell')[2]?.textContent).toBe('12,5')
  })

  it('edits no cell in place', async () => {
    render(<DataTableDocument path={PATH} />)
    await settle()
    expect(within(screen.getByRole('table')).queryAllByRole('textbox')).toEqual([])
  })

  it('picks the row a click lands on, which Details then edits', async () => {
    render(
      <>
        <DataTableDocument path={PATH} />
        <DataTableDetails path={PATH} />
      </>,
    )
    await settle()
    expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Sword')
    fireEvent.click(rowNamed('Key'))
    await settle()
    expect(rowNamed('Key').getAttribute('data-selected')).not.toBeNull()
    expect(rowNamed('Sword').getAttribute('data-selected')).toBeNull()
    expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Key')
  })

  it('searches the rows, by any of their values', async () => {
    render(<DataTableDocument path={PATH} />)
    await settle()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'door' } })
    await settle()
    expect(body().map(row => within(row).getAllByRole('cell')[0]?.textContent)).toEqual(['Key'])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing like it' } })
    await settle()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('Aucune ligne ne correspond à cette recherche.')).toBeTruthy()
  })

  it('says a table is empty, and offers to add a row', async () => {
    await runAction('dataTable.set', {
      path: PATH,
      table: { ...held(), rows: [] },
    })
    render(<DataTableDocument path={PATH} />)
    await settle()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByText('Cette table n’a pas encore de ligne.')).toBeTruthy()
    // The bar's, then the way out the empty state offers.
    fireEvent.click(screen.getAllByRole('button', { name: 'Ajouter une ligne' })[1] as HTMLElement)
    await settle()
    expect(names()).toEqual(['Row'])
  })

  it('adds, duplicates and removes through its bar', async () => {
    render(<DataTableDocument path={PATH} />)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une ligne' }))
    await settle()
    expect(names()).toEqual(['Sword', 'Potion', 'Key', 'Row'])
    fireEvent.click(screen.getByRole('button', { name: 'Dupliquer la ligne' }))
    await settle()
    expect(names()).toEqual(['Sword', 'Potion', 'Key', 'Row', 'Row 2'])
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer la ligne' }))
    await settle()
    expect(names()).toEqual(['Sword', 'Potion', 'Key', 'Row'])
  })

  it('removes and duplicates nothing while the picked row is hidden by the search', async () => {
    render(<DataTableDocument path={PATH} />)
    await settle()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'door' } })
    await settle()
    for (const name of ['Supprimer la ligne', 'Dupliquer la ligne']) {
      const button = screen.getByRole('button', { name })
      expect(button.getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(button)
    }
    await settle()
    expect(names()).toEqual(['Sword', 'Potion', 'Key'])
  })

  it('removes nothing when no row is picked, instead of the first one', async () => {
    pickRow(PATH, 'No such row')
    render(<DataTableDocument path={PATH} />)
    await settle()
    const button = screen.getByRole('button', { name: 'Supprimer la ligne' })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.getAttribute('data-tooltip-content')).toContain('Choisissez d’abord une ligne')
    fireEvent.click(button)
    await settle()
    expect(names()).toEqual(['Sword', 'Potion', 'Key'])
  })

  it('opens a menu on a row, picking it', async () => {
    render(<DataTableDocument path={PATH} />)
    await settle()
    fireEvent.contextMenu(rowNamed('Potion'), { clientX: 10, clientY: 10 })
    await settle()
    expect(rowNamed('Potion').getAttribute('data-selected')).not.toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Monter la ligne' }))
    await settle()
    expect(names()).toEqual(['Potion', 'Sword', 'Key'])
  })

  it('shows the text in its JSON view, and reads it back on the way out', async () => {
    render(<DataTableDocument path={PATH} />)
    await settle()
    fireEvent.click(screen.getByRole('tab', { name: 'JSON' }))
    await settle()
    expect(screen.queryByRole('table')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Table' }))
    await settle()
    expect(screen.getByRole('table')).toBeTruthy()
  })

  // Coller is the table's own from the start: greyed saying to copy a row, not « not in front ».
  it('greys Coller until a row is copied, saying so', async () => {
    useRowClipboard.setState({ row: null })
    render(<DataTableDocument path={PATH} />)
    await settle()

    expect(frontRefusal('paste')).toBe(i18n.t('dataTable.menu.nothingToPaste'))
    frontVerb('copy')?.()
    expect(frontRefusal('paste')).toBeNull()
  })

  it('answers the Edit verbs while in front, each an action', async () => {
    render(<DataTableDocument path={PATH} />)
    await settle()
    frontVerb('copy')?.()
    await settle()
    frontVerb('paste')?.()
    await settle()
    expect(names()).toEqual(['Sword', 'Potion', 'Key', 'Sword 2'])
    expect(held().rows[3]?.values).toEqual(held().rows[0]?.values)
    frontVerb('delete')?.()
    await settle()
    expect(names()).toEqual(['Sword', 'Potion', 'Key'])
    frontVerb('undo')?.()
    await settle()
    expect(names()).toEqual(['Sword', 'Potion', 'Key', 'Sword 2'])
    frontVerb('redo')?.()
    await settle()
    expect(names()).toEqual(['Sword', 'Potion', 'Key'])
  })
})

describe('a CSV the table refused', () => {
  const alert = () => screen.queryByRole('alert')?.textContent ?? null

  /** A file chosen that names no column of the table: nothing is imported, and the tab says why. */
  const chooseBadCsv = async () => {
    const chooser = document.querySelector('input[type="file"]')
    if (!chooser) throw new Error('the bar offers no import')
    // jsdom takes no `FileList` from a test, and its `File` reads no text.
    Object.defineProperty(chooser, 'files', {
      configurable: true,
      value: [{ text: () => Promise.resolve('Name,Nope\nSword,1\n') }],
    })
    fireEvent.change(chooser)
    await settle()
  }
  const refused = async () => {
    render(<DataTableDocument path={PATH} />)
    await settle()
    await chooseBadCsv()
    expect(alert()).toContain('does not match')
  }

  it('stays said while nothing changes: picking a row is no change of the table', async () => {
    await refused()
    fireEvent.click(rowNamed('Key'))
    await settle()
    expect(alert()).toContain('does not match')
  })

  it('stops being said once the table changes', async () => {
    await refused()
    await act(async () => {
      await runAction('dataTable.setRow', { path: PATH, key: 'Key', values: { Price: 12 } })
    })
    await settle()
    expect(alert()).toBeNull()
  })

  it('stops being said once the view changes, and is not said again coming back', async () => {
    await refused()
    fireEvent.click(screen.getByRole('tab', { name: 'JSON' }))
    await settle()
    expect(alert()).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Table' }))
    await settle()
    expect(alert()).toBeNull()
  })

  it('is said again by the next refusal', async () => {
    await refused()
    await act(async () => {
      await runAction('dataTable.setRow', { path: PATH, key: 'Key', values: { Price: 12 } })
    })
    await settle()
    expect(alert()).toBeNull()
    await chooseBadCsv()
    expect(alert()).toContain('does not match')
  })
})

describe('Details on a data table', () => {
  const details = async () => {
    render(<DataTableDetails path={PATH} />)
    await settle()
  }

  /** The sentence each row named `label` tips, in the panel's order. */
  const hintsOf = (label: string) =>
    screen
      .getAllByText(label)
      .map(name => name.closest('[data-tooltip-content]')?.getAttribute('data-tooltip-content'))

  // A file's line ends on browse and remove: no button there gives the default back.
  it('promises the default back on the lines that have the button for it', async () => {
    await details()
    expect(hintsOf('Price')[0]).toContain('remet la valeur par défaut')
    expect(hintsOf('Icon')[0]).not.toContain('remet la valeur par défaut')
    expect(hintsOf('Icon')[0]).toContain('retire le fichier')
  })

  it('says what the type in hand holds, on its row', async () => {
    await details()
    const types = hintsOf('Type')
    const price = screen
      .getAllByLabelText('Type')
      .findIndex(select => (select as HTMLSelectElement).value === 'number')
    expect(types[price]).toContain('Une quantité')
  })

  it('has a line per column for the picked row, its name first', async () => {
    await details()
    for (const label of ['Name', 'Description', 'Price', 'Stackable', 'Tint'])
      expect(screen.getByLabelText(label)).toBeTruthy()
    expect(screen.getByLabelText('Price')).toHaveProperty('value', '120')
    expect(screen.getByLabelText('Stackable')).toHaveProperty('checked', false)
    expect(screen.getByLabelText('Tint')).toHaveProperty('value', '#c8ccd4')
  })

  it('edits a value through its action, one step', async () => {
    await details()
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Blunt' } })
    await settle()
    expect(held().rows[0]?.values.Description).toBe('Blunt')
    fireEvent.click(screen.getByLabelText('Stackable'))
    await settle()
    expect(held().rows[0]?.values.Stackable).toBe(true)
    await runAction('dataTable.undo', { path: PATH })
    expect(held().rows[0]?.values.Stackable).toBe(false)
  })

  it('renames the row on Enter, and gives a refused name back', async () => {
    await details()
    const name = screen.getByLabelText('Name')
    fireEvent.change(name, { target: { value: 'Key' } })
    fireEvent.keyDown(name, { key: 'Enter' })
    await settle()
    expect(names()[0]).toBe('Sword')
    expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Sword')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Blade' } })
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Enter' })
    await settle()
    expect(names()[0]).toBe('Blade')
    expect(screen.getByLabelText('Name')).toHaveProperty('value', 'Blade')
  })

  it('renames a column, its rows keeping their values, the row’s line following', async () => {
    await details()
    fireEvent.change(screen.getByDisplayValue('Price'), { target: { value: 'Cost' } })
    fireEvent.keyDown(screen.getByDisplayValue('Cost'), { key: 'Enter' })
    await settle()
    expect(held().columns.map(column => column.name)).toContain('Cost')
    expect(held().rows[0]?.values.Cost).toBe(120)
    expect(screen.getByLabelText('Cost')).toHaveProperty('value', '120')
  })

  it('removes a column', async () => {
    await details()
    const remove = screen.getAllByRole('button', { name: 'Retirer la colonne' })
    fireEvent.click(remove[0] as HTMLElement)
    await settle()
    expect(held().columns.map(column => column.name)).toEqual([
      'Price',
      'Stackable',
      'Tint',
      'Icon',
    ])
  })

  it('says when no row is picked because the table has none', async () => {
    await runAction('dataTable.set', { path: PATH, table: { ...held(), rows: [] } })
    await details()
    expect(screen.getByText('Cette table n’a pas encore de ligne.')).toBeTruthy()
  })
})
