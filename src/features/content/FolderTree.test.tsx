// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { CONTENT_VIEW_ACTIONS } from './viewActions'
import { viewContent } from './contentCommands'
import { useTreeFolds } from '@/stores/treeFolds'
import { setExpandedFolders, useContentStore } from './contentStore'
import { FolderTree } from './FolderTree'

const LIBRARY = 'Ma bibliothèque'
/** The panel's clicks run an action, which settles on the next tick. */
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 20)))
/** A row answers the press, not the click: that is how a drag can start from it. */
const press = (text: string) => {
  const row = screen.getByText(text).closest('[role="treeitem"]')
  if (!row) throw new Error(`no row ${text}`)
  fireEvent.pointerDown(row, { button: 0 })
}
const rows = () => [...document.querySelectorAll('[role="treeitem"]')].map(row => row.textContent)

beforeAll(() => registerActions(CONTENT_VIEW_ACTIONS))

beforeEach(async () => {
  useProjectStore.setState({
    fs: memoryFileSystem({ 'Audio/a.txt': 'a', 'Images/b.txt': 'b' }),
  })
  act(() => {
    setExpandedFolders([])
    useTreeFolds.setState({ explorer: { stamp: 0, wanted: true, anyExpanded: false } })
    viewContent({ folder: 'Audio' })
  })
  await settle()
  act(() => setExpandedFolders([]))
})

describe('the folder list', () => {
  it('opens on the account’s library, above the project’s folders', () => {
    render(<FolderTree folders={['Audio', 'Images']} />)

    expect(rows()).toEqual([LIBRARY, 'Audio', 'Images'])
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

    const lit = [...document.querySelectorAll('[role="treeitem"][aria-selected="true"]')]
    expect(lit.map(row => row.textContent)).toEqual([LIBRARY])
  })

  it('offers no folder menu on the library: it is not a folder of the project', () => {
    render(<FolderTree folders={['Audio']} />)

    fireEvent.contextMenu(screen.getByText(LIBRARY))

    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('never moves the library, nor takes a file dropped on it', () => {
    render(<FolderTree folders={['Audio']} />)

    const row = screen.getByText(LIBRARY).closest('[role="treeitem"]')
    expect(row?.getAttribute('draggable')).not.toBe('true')
  })

  it('shows the library on Enter, as on a click', async () => {
    render(<FolderTree folders={['Audio', 'Images']} />)

    const row = screen.getByText(LIBRARY).closest('[role="treeitem"]')
    if (!row) throw new Error('no library row')
    fireEvent.keyDown(row, { key: 'Enter' })
    await settle()

    expect(useContentStore.getState().browsedSource).toBe('mine')
  })

  it('opens no branch, and keeps the fold button on « fold all », when no folder has subfolders', async () => {
    render(<FolderTree folders={['Audio', 'Images']} />)

    act(() => useTreeFolds.getState().ask('explorer'))
    await settle()

    expect(useContentStore.getState().expanded).not.toContain('')
    expect(useTreeFolds.getState().explorer.anyExpanded).toBe(false)
  })

  it('expands the folders that hold others, and only those', async () => {
    render(<FolderTree folders={['Audio', 'Audio/Music', 'Images']} />)

    act(() => useTreeFolds.getState().ask('explorer'))
    await settle()

    expect(useContentStore.getState().expanded).toEqual(['Audio'])
    expect(useTreeFolds.getState().explorer.anyExpanded).toBe(true)
  })
})
