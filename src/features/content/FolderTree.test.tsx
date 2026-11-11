// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { FOLDER_ROOT } from '@shared/domain/folder'
import { registerActions } from '@/core/actions/registry'
import { dragTransfer } from '@/helpers/drag-fixtures'
import { i18n } from '@/i18n/i18n'
import {
  COLLECTIONS_FILE,
  NO_COLLECTIONS,
  readCollections,
  withFavorite,
  type CollectionsFile,
} from '@/project/collections'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { endAssetDrag, startAssetDrag, type DraggedAsset } from './assetDrag'
import { CONTENT_COLLECTION_ACTIONS } from './collectionActions'
import { setFavorite } from './collectionCommands'
import { useCollections } from './collectionsStore'
import { CONTENT_VIEW_ACTIONS } from './viewActions'
import { viewContent } from './contentCommands'
import { useTreeFolds } from '@/stores/treeFolds'
import {
  browsedFolder,
  COLLECTIONS_ROW,
  FAVORITES_ROW,
  setExpandedFolders,
  useContentStore,
} from './contentStore'
import { FILE_WRITE_ACTIONS } from './fileWriteActions'
import { FolderTree } from './FolderTree'

const LIBRARY = 'Ma bibliothèque'
const COLLECTIONS = 'Collections'
const FAVORITES = 'Favoris'
/** The root's row, under the project's name: « Projet » for a project with no record. */
const ROOT = 'Projet'
/** The panel's clicks run an action, which settles on the next tick. */
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 20)))
/** The row a text stands in. */
const rowOf = (text: string) => {
  const row = screen.getAllByText(text)[0]?.closest('[role="treeitem"]')
  if (!row) throw new Error(`no row ${text}`)
  return row
}
/** A row answers the press, not the click: that is how a drag can start from it. */
const press = (text: string) => fireEvent.pointerDown(rowOf(text), { button: 0 })
const rows = () => [...document.querySelectorAll('[role="treeitem"]')].map(row => row.textContent)
const litRows = () => [...document.querySelectorAll('[role="treeitem"][aria-selected="true"]')]
/** A project's `.collections.json`, holding these collections and favourite folders. */
const shelf = (names: readonly string[], favorites: readonly string[] = []) => {
  const file: CollectionsFile = {
    ...NO_COLLECTIONS,
    collections: names.map(name => ({ name, paths: [] })),
  }
  return JSON.stringify(favorites.reduce((held, folder) => withFavorite(held, folder, true), file))
}

let fs: FileSystem
/** A project holding these files and this `.collections.json`, the given rows unfolded. */
async function holding(
  file: string | null,
  unfolded: readonly string[],
  files: Record<string, string> = { 'Images/brick.png': 'a' },
) {
  fs = memoryFileSystem({ ...files, ...(file === null ? {} : { [COLLECTIONS_FILE]: file }) })
  useProjectStore.setState({ fs })
  act(() => setExpandedFolders(unfolded))
  await settle()
}

beforeAll(() =>
  registerActions([...CONTENT_VIEW_ACTIONS, ...CONTENT_COLLECTION_ACTIONS, ...FILE_WRITE_ACTIONS]),
)

afterEach(() => useProjectStore.setState({ record: null }))

beforeEach(async () => {
  useProjectStore.setState({
    fs: memoryFileSystem({ 'Audio/a.txt': 'a', 'Images/b.txt': 'b' }),
  })
  act(() => {
    setExpandedFolders([])
    useTreeFolds.setState({ explorer: { stamp: 0, wanted: true, anyExpanded: false, trees: 0 } })
    viewContent({ folder: 'Audio' })
  })
  await settle()
  act(() => setExpandedFolders([FOLDER_ROOT]))
})

describe('the folder list', () => {
  it('opens on the library, the collections and the favourites, then the project', () => {
    render(<FolderTree folders={['Audio', 'Images']} />)

    expect(rows()).toEqual([LIBRARY, COLLECTIONS, FAVORITES, ROOT, 'Audio', 'Images'])
  })

  it('goes back to the project’s root from its own row, lit while it is shown', async () => {
    render(<FolderTree folders={['Audio', 'Images']} />)

    press(ROOT)
    await settle()

    expect(browsedFolder(useContentStore.getState())).toBe('')
    expect(litRows().map(row => row.textContent)).toEqual([ROOT])
  })

  it('names the root after the project, and never moves it', () => {
    const record: ProjectRecord = {
      id: 'game',
      name: 'Mon jeu',
      storage: 'memory',
      created: 0,
      opened: 0,
    }
    act(() => useProjectStore.setState({ record }))
    render(<FolderTree folders={['Audio']} />)

    const row = screen.getByText('Mon jeu').closest('[role="treeitem"]')
    expect(row?.getAttribute('draggable')).not.toBe('true')
  })

  it('opens a project with every group unfolded', () => {
    const record: ProjectRecord = {
      id: 'other',
      name: 'B',
      storage: 'memory',
      created: 0,
      opened: 0,
    }
    act(() => useProjectStore.setState({ record }))

    expect(useContentStore.getState().expanded).toEqual([
      COLLECTIONS_ROW,
      FAVORITES_ROW,
      FOLDER_ROOT,
    ])
  })

  it('shows the library on a click, and goes back to a folder on another', async () => {
    render(<FolderTree folders={['Audio', 'Images']} />)

    press(LIBRARY)
    await settle()
    expect(useContentStore.getState().browsedSource).toBe('mine')

    press('Images')
    await settle()
    expect(useContentStore.getState().browsedSource).toBeNull()
  })

  it('lights the library’s row alone while it is shown', async () => {
    render(<FolderTree folders={['Audio']} />)

    press(LIBRARY)
    await settle()

    expect(litRows().map(row => row.textContent)).toEqual([LIBRARY])
  })

  it('offers no folder menu on the library: it is not a folder of the project', () => {
    render(<FolderTree folders={['Audio']} />)

    fireEvent.contextMenu(screen.getByText(LIBRARY))

    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('never moves the library, nor takes a file dropped on it', () => {
    render(<FolderTree folders={['Audio']} />)

    expect(rowOf(LIBRARY).getAttribute('draggable')).not.toBe('true')
  })

  it('shows the library on Enter, as on a click', async () => {
    render(<FolderTree folders={['Audio', 'Images']} />)

    fireEvent.keyDown(rowOf(LIBRARY), { key: 'Enter' })
    await settle()

    expect(useContentStore.getState().browsedSource).toBe('mine')
  })

  it('unfolds the project alone when no folder holds another and the groups are empty', async () => {
    act(() => setExpandedFolders([]))
    render(<FolderTree folders={['Audio', 'Images']} />)

    act(() => useTreeFolds.getState().ask('explorer'))
    await settle()

    expect(useContentStore.getState().expanded).toEqual([FOLDER_ROOT])
    expect(useTreeFolds.getState().explorer.anyExpanded).toBe(true)
  })

  it('expands the folders that hold others, and only those, with the project', async () => {
    act(() => setExpandedFolders([]))
    render(<FolderTree folders={['Audio', 'Audio/Music', 'Images']} />)

    act(() => useTreeFolds.getState().ask('explorer'))
    await settle()

    expect(useContentStore.getState().expanded).toEqual([FOLDER_ROOT, 'Audio'])
    expect(useTreeFolds.getState().explorer.anyExpanded).toBe(true)
  })
})

describe('the project’s row', () => {
  it('holds the folders, one step in, and folds them away', () => {
    render(<FolderTree folders={['Audio', 'Images']} />)

    expect(rowOf(ROOT).getAttribute('aria-expanded')).toBe('true')
    expect(rowOf('Audio').getAttribute('aria-level')).toBe('2')

    const chevron = rowOf(ROOT).querySelector('[data-chevron]')
    if (!chevron) throw new Error('no chevron on the project’s row')
    fireEvent.pointerDown(chevron, { button: 0 })

    expect(useContentStore.getState().expanded).not.toContain(FOLDER_ROOT)
    expect(rows()).toEqual([LIBRARY, COLLECTIONS, FAVORITES, ROOT])
  })

  // Its id is `FOLDER_ROOT`, the empty string: the folders open beneath it stayed open.
  it('folds the folders open beneath it with it, so unfolding it shows them folded', () => {
    act(() => setExpandedFolders([FOLDER_ROOT, 'Audio']))
    render(<FolderTree folders={['Audio', 'Audio/Voices']} />)

    fireEvent.keyDown(rowOf(ROOT), { key: 'ArrowLeft' })

    expect(useContentStore.getState().expanded).toEqual([])
  })

  it('folds and unfolds with the arrows, as a folder does', () => {
    render(<FolderTree folders={['Audio']} />)

    fireEvent.keyDown(rowOf(ROOT), { key: 'ArrowLeft' })
    expect(rows()).toEqual([LIBRARY, COLLECTIONS, FAVORITES, ROOT])

    fireEvent.keyDown(rowOf(ROOT), { key: 'ArrowRight' })
    expect(rows()).toEqual([LIBRARY, COLLECTIONS, FAVORITES, ROOT, 'Audio'])
  })

  it('still moves a folder dropped on another', async () => {
    await holding(null, [FOLDER_ROOT], { 'Audio/a.txt': 'a', 'Images/b.txt': 'b' })
    render(<FolderTree folders={['Audio', 'Images']} />)
    const dataTransfer = dragTransfer()

    fireEvent.dragStart(rowOf('Images'), { dataTransfer })
    fireEvent.dragOver(rowOf('Audio'), { dataTransfer })
    fireEvent.drop(rowOf('Audio'), { dataTransfer })
    await settle()
    endAssetDrag()

    expect((await fs.stat('Audio/Images/b.txt'))?.kind).toBe('file')
  })
})

describe('the collections, under the library', () => {
  beforeEach(() => holding(shelf(['Rochers', 'Arbres']), [COLLECTIONS_ROW, FOLDER_ROOT]))

  it('lists each one right under Ma bibliothèque, in the same list as the folders', () => {
    render(<FolderTree folders={['Images']} />)

    expect(rows()).toEqual([LIBRARY, COLLECTIONS, 'Rochers', 'Arbres', FAVORITES, ROOT, 'Images'])
  })

  it('folds them on a click of their row, kept with the folders’ unfolding', () => {
    render(<FolderTree folders={['Images']} />)

    fireEvent.click(screen.getByText(COLLECTIONS))

    expect(useContentStore.getState().expanded).not.toContain(COLLECTIONS_ROW)
    expect(rows()).toEqual([LIBRARY, COLLECTIONS, FAVORITES, ROOT, 'Images'])
  })

  // Its two clicks and the row's activation were three folds: the row flickered open and shut.
  it('folds them once on a double-click of their row, as a folder does', () => {
    render(<FolderTree folders={['Images']} />)
    const folded = () => !useContentStore.getState().expanded.includes(COLLECTIONS_ROW)

    fireEvent.click(screen.getByText(COLLECTIONS), { detail: 1 })
    fireEvent.click(screen.getByText(COLLECTIONS), { detail: 2 })
    expect(folded()).toBe(true)

    fireEvent.dblClick(screen.getByText(COLLECTIONS))
    expect(folded()).toBe(true)
  })

  it('shows a collection’s files on a click, its row alone lit', async () => {
    render(<FolderTree folders={['Images']} />)

    press('Rochers')
    await settle()

    expect(useContentStore.getState().browsedCollection).toBe('Rochers')
    expect(litRows().map(row => row.textContent)).toEqual(['Rochers'])
  })

  it('takes the files dropped on a collection', async () => {
    render(<FolderTree folders={['Images']} />)
    const dataTransfer = dragTransfer()
    const brick: DraggedAsset = { path: 'Images/brick.png', kind: 'texture' }
    startAssetDrag({ dataTransfer }, brick, [brick])

    fireEvent.dragOver(rowOf('Rochers'), { dataTransfer })
    fireEvent.drop(rowOf('Rochers'), { dataTransfer })
    await settle()
    endAssetDrag()

    const held = (await readCollections(fs)).collections.find(one => one.name === 'Rochers')
    expect(held?.paths).toEqual(['Images/brick.png'])
  })

  it('makes one with the « + » of the Collections row, its name open for typing', async () => {
    act(() => setExpandedFolders([]))
    render(<FolderTree folders={['Images']} />)

    fireEvent.click(screen.getByRole('button', { name: 'Nouvelle collection' }))
    await settle()

    expect(useContentStore.getState().expanded).toContain(COLLECTIONS_ROW)
    expect(useCollections.getState().renaming).toBe('Nouvelle collection')
    expect(document.querySelector('[data-sc="field:rename"]')).not.toBeNull()
  })

  it('greys its row while there is none, saying how to make one and fill it', async () => {
    await holding(null, [COLLECTIONS_ROW, FOLDER_ROOT])
    render(<FolderTree folders={['Images']} />)
    const row = rowOf(COLLECTIONS)

    expect(row.getAttribute('aria-disabled')).toBe('true')
    expect(row.hasAttribute('aria-expanded')).toBe(false)
    expect(rows()).toEqual([LIBRARY, COLLECTIONS, FAVORITES, ROOT, 'Images'])
    expect(screen.getByText(COLLECTIONS).getAttribute('data-tooltip-content')).toBe(
      i18n.t('content.collections.noneHint'),
    )

    fireEvent.click(screen.getByText(COLLECTIONS))
    expect(useContentStore.getState().expanded).toContain(COLLECTIONS_ROW)
  })

  it('keeps the « + » of a greyed row working: it makes the first one', async () => {
    await holding(null, [FOLDER_ROOT])
    render(<FolderTree folders={['Images']} />)

    fireEvent.click(screen.getByRole('button', { name: 'Nouvelle collection' }))
    await settle()

    expect(useCollections.getState().file.collections.map(one => one.name)).toEqual([
      'Nouvelle collection',
    ])
    expect(rowOf(COLLECTIONS).hasAttribute('aria-disabled')).toBe(false)
    expect(document.querySelector('[data-sc="field:rename"]')).not.toBeNull()
  })
})

describe('the favourites, after the collections', () => {
  const FOLDERS = ['Images', 'Images/Trees']

  beforeEach(() =>
    holding(shelf([], ['Images/Trees']), [FAVORITES_ROW, FOLDER_ROOT], {
      'Images/Trees/oak.png': 'a',
    }),
  )

  it('lists each favourite under the Favoris row, before the project', () => {
    render(<FolderTree folders={FOLDERS} />)

    expect(rows()).toEqual([LIBRARY, COLLECTIONS, FAVORITES, 'Trees', ROOT, 'Images'])
    expect(rowOf(FAVORITES).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByText('Trees')[0]?.getAttribute('data-tooltip-content')).toBe(
      i18n.t('content.favorites.rowHint', { path: 'Images/Trees' }),
    )
  })

  it('shows its folder on a click, lighting the favourite and the folder', async () => {
    render(<FolderTree folders={FOLDERS} />)

    press('Trees')
    await settle()

    expect(browsedFolder(useContentStore.getState())).toBe('Images/Trees')
    expect(litRows().map(row => row.getAttribute('aria-level'))).toEqual(['2', '3'])
  })

  it('offers its folder’s menu, where it is taken out of the favourites', async () => {
    render(<FolderTree folders={FOLDERS} />)

    fireEvent.contextMenu(screen.getByText('Trees'))
    fireEvent.click(screen.getByRole('menuitem', { name: /Retirer des favoris/ }))
    await settle()

    expect((await readCollections(fs)).favorites).toEqual([])
    // The right-click showed the folder, unfolded down to it.
    expect(rows()).toEqual([LIBRARY, COLLECTIONS, FAVORITES, ROOT, 'Images', 'Trees'])
    expect(rowOf(FAVORITES).getAttribute('aria-disabled')).toBe('true')
  })

  it('folds them on a click of their row', () => {
    render(<FolderTree folders={FOLDERS} />)

    fireEvent.click(screen.getByText(FAVORITES))

    expect(rows()).toEqual([LIBRARY, COLLECTIONS, FAVORITES, ROOT, 'Images'])
  })

  it('draws none whose folder went', () => {
    render(<FolderTree folders={['Images']} />)

    expect(rowOf(FAVORITES).getAttribute('aria-disabled')).toBe('true')
  })

  it('greys its row while there is none, saying how to add one', async () => {
    await holding(null, [FAVORITES_ROW, FOLDER_ROOT])
    render(<FolderTree folders={FOLDERS} />)
    const row = rowOf(FAVORITES)

    expect(row.getAttribute('aria-disabled')).toBe('true')
    expect(row.hasAttribute('aria-expanded')).toBe(false)
    expect(screen.getByText(FAVORITES).getAttribute('data-tooltip-content')).toBe(
      i18n.t('content.favorites.noneHint'),
    )

    press(FAVORITES)
    await settle()
    expect(browsedFolder(useContentStore.getState())).toBe('Audio')
  })

  it('unfolds its row as a folder is marked one', async () => {
    await holding(null, [FOLDER_ROOT], { 'Images/Trees/oak.png': 'a' })
    render(<FolderTree folders={FOLDERS} />)

    await act(() => setFavorite('Images/Trees', true))
    await settle()

    expect(useContentStore.getState().expanded).toContain(FAVORITES_ROW)
    expect(rows()).toEqual([LIBRARY, COLLECTIONS, FAVORITES, 'Trees', ROOT, 'Images'])
  })
})
