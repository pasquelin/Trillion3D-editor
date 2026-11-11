// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { DEFAULT_COLLECTION_STATE } from '@/helpers/collectionState'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { ContentBrowserActions } from './ContentBrowserActions'
import { useContentStore } from './contentStore'
import { FileArea } from './FileArea'
import { FOLDER_WALK_START, walkInto } from './folderWalk'
import { TRASH } from '@/model/project'
import { shownColumns } from './fileColumns'
import type { ListedEntry } from './fileOps'
import type { ContentListing } from './useContentListing'
import { CONTENT_VIEW_ACTIONS } from './viewActions'

/** The list view as a file manager draws it: a head of columns, a figure per row and column. */

/** The header's clicks run an action, which settles on the next tick. */
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 20)))

const TODAY = new Date()
TODAY.setHours(9, 30, 0, 0)
const LONG_AGO = new Date(2020, 0, 2, 12).getTime()

const ENTRIES: ListedEntry[] = [
  { path: 'Images', name: 'Images', kind: 'folder', asset: 'folder', size: 0, modified: 0 },
  {
    path: 'brick.png',
    name: 'brick.png',
    kind: 'file',
    asset: 'texture',
    size: 2048,
    modified: TODAY.getTime(),
  },
  { path: 'notes.txt', name: 'notes.txt', kind: 'file', asset: 'text', size: 0, modified: 0 },
  {
    path: 'old.txt',
    name: 'old.txt',
    kind: 'file',
    asset: 'text',
    size: 10,
    modified: LONG_AGO,
  },
]

const listing = (scattered = false): ContentListing => ({
  folders: ['Images'],
  entries: ENTRIES,
  answered: true,
  failed: false,
  scattered,
})

/** One row's value in one column, read where the row draws it. */
const cell = (name: string, column: string) =>
  screen.getByText(name).closest('[role="treeitem"]')?.querySelector(`[data-column="${column}"]`)
    ?.textContent
const titles = () =>
  [...(screen.getByText('Nom').closest('.border-b')?.querySelectorAll('span.truncate') ?? [])].map(
    one => one.textContent,
  )
const sortField = () => {
  const field = document.querySelector('[data-sc="field:explorer.sort"]')
  if (!(field instanceof HTMLSelectElement)) throw new Error('no sort field')
  return field
}

/** The width every element measures under jsdom, here narrowed for one suite. */
const width = (pixels: number) =>
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    value: pixels,
  })

beforeAll(() => registerActions(CONTENT_VIEW_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem({ 'Images/a.png': 'a' }) })
  useContentStore.setState({ collection: { ...DEFAULT_COLLECTION_STATE, view: 'list' } })
})

describe('the list view', () => {
  it('says each entry’s type, size and date beside its name', () => {
    render(<FileArea listing={listing()} />)

    expect(titles()).toEqual(['Nom', 'Type', 'Taille', 'Modifié'])
    expect(cell('Images', 'type')).toBe('Dossier')
    expect(cell('Images', 'size')).toBe('—')
    expect(cell('brick.png', 'type')).toBe('Image')
    expect(cell('brick.png', 'size')).toBe('2,0 Kio')
    // Today reads as a time, any other day as a date.
    expect(cell('brick.png', 'modified')).toBe('09:30')
    expect(cell('old.txt', 'modified')).toBe('02/01/2020')
    // What the store does not keep is a dash, never a zero.
    expect(cell('notes.txt', 'size')).toBe('—')
    expect(cell('notes.txt', 'modified')).toBe('—')
  })

  it('says where each found file sits while the files come from several folders', () => {
    render(<FileArea listing={listing(true)} />)

    expect(titles()).toContain('Dossier')
    // The root, named as the folder list and the crumbs name it.
    expect(cell('brick.png', 'folder')).toBe('Projet')
  })

  it('orders by a column’s title, turns the order round on a second press, and the bar agrees', async () => {
    render(
      <>
        <ContentBrowserActions />
        <FileArea listing={listing()} />
      </>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Taille' }))
    await settle()
    expect(useContentStore.getState().collection.sort).toBe('sizeDesc')
    expect(sortField().value).toBe('sizeDesc')

    fireEvent.click(screen.getByRole('button', { name: 'Taille' }))
    await settle()
    expect(useContentStore.getState().collection.sort).toBe('size')
    expect(sortField().value).toBe('size')
  })

  it('lights the column the bar’s sort chose', async () => {
    render(
      <>
        <ContentBrowserActions />
        <FileArea listing={listing()} />
      </>,
    )

    fireEvent.change(sortField(), { target: { value: 'modifiedDesc' } })
    await settle()

    const lit = screen.getByRole('button', { name: 'Modifié' })
    expect(lit.className).toContain('font-medium')
    expect(screen.getByRole('button', { name: 'Nom' }).className).not.toContain('font-medium')
  })
})

describe('a narrow list', () => {
  afterEach(() => width(640))

  it('keeps the name and the size, giving up the date, then the type', () => {
    width(300)
    render(<FileArea listing={listing()} />)

    expect(titles()).toEqual(['Nom', 'Taille'])
    expect(cell('brick.png', 'type')).toBeUndefined()
  })

  it('gives the columns up in order as the room shrinks, the name never', () => {
    expect(shownColumns(40, false)).toEqual(['type', 'size', 'modified'])
    expect(shownColumns(28, false)).toEqual(['type', 'size'])
    expect(shownColumns(20, false)).toEqual(['size'])
    expect(shownColumns(10, false)).toEqual([])
    // A search: the folder comes after the type, before the date.
    expect(shownColumns(36, true)).toEqual(['folder', 'type', 'size'])
  })
})

describe('an empty folder in the list view', () => {
  it('takes a file of the disk dropped on it, as the grid does', () => {
    render(<FileArea listing={{ ...listing(), folders: [], entries: [] }} />)
    // A drag from the disk names its files only at the drop: at hover it carries the type alone.
    const dataTransfer = {
      types: ['Files'],
      items: [],
      files: [],
      dropEffect: 'none',
      getData: () => '',
    }
    const blank = screen.getByText('Ce dossier ne contient rien.')

    // `fireEvent` answers false when the handler took the drop (`preventDefault`).
    expect(fireEvent.dragOver(blank, { dataTransfer })).toBe(false)
    expect(dataTransfer.dropEffect).toBe('copy')
    expect(fireEvent.drop(blank, { dataTransfer })).toBe(false)
  })

  // The trash takes no file of the disk: the cursor offered a copy, and the drop did nothing.
  it('refuses a file of the disk over the empty trash, in the refusal’s tone', () => {
    useContentStore.setState({ walk: walkInto(FOLDER_WALK_START, TRASH) })
    onTestFinished(() => void useContentStore.setState({ walk: FOLDER_WALK_START }))
    render(<FileArea listing={{ ...listing(), folders: [], entries: [] }} />)
    const dataTransfer = {
      types: ['Files'],
      items: [],
      files: [],
      dropEffect: 'copy',
      getData: () => '',
    }

    expect(fireEvent.dragOver(screen.getByText('La corbeille est vide.'), { dataTransfer })).toBe(
      false,
    )
    expect(dataTransfer.dropEffect).toBe('none')
  })
})

describe('the empty trash in the grid view', () => {
  // The grid's blank offered a copy over it, and the drop did nothing: it answers as the list's.
  it('refuses a file of the disk in the refusal’s tone, as the list view does', () => {
    useContentStore.setState({
      collection: { ...DEFAULT_COLLECTION_STATE, view: 'grid' },
      walk: walkInto(FOLDER_WALK_START, TRASH),
    })
    onTestFinished(() => void useContentStore.setState({ walk: FOLDER_WALK_START }))
    render(<FileArea listing={{ ...listing(), folders: [], entries: [] }} />)
    const dataTransfer = {
      types: ['Files'],
      items: [],
      files: [],
      dropEffect: 'copy',
      getData: () => '',
    }

    expect(fireEvent.dragOver(screen.getByText('La corbeille est vide.'), { dataTransfer })).toBe(
      false,
    )
    expect(dataTransfer.dropEffect).toBe('none')
  })
})
