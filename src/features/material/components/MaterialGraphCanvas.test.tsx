// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import tableJson from '../../../../public/engine/material-graph.json'
import { onAction, registerActions, runAction } from '@/core/actions/registry'
import { useMaterialNodes } from '@/engine/materialNodes'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { entryUnavailable, runEntry } from '@/features/shell/menuRunner'
import { menuRows, MENUS, type MenuRowEntry } from '@/features/shell/menus'
import type { FrontVerb } from '@/features/shell/frontVerbs'
import { shownGraph } from '@/model/materialDrawn'
import { newMaterial } from '@/model/materialAsset'
import { MaterialNodeTable } from '@/model/materialNodeTable'
import { i18n } from '@/i18n/i18n'
import { useProjectStore } from '@/stores/project'
import { act, render, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { MATERIAL_ACTIONS } from '../actions'
import { useGraphClipboard } from '../materialClipboard'
import { materialDocuments } from '../materialDocuments'
import { graphViewOf, patchGraphView, useMaterialViews } from '../materialView'
import { MaterialDocument } from './MaterialDocument'

vi.mock('@/engine/materialCheck', async () =>
  (await import('@/testing/materialCheck-fixtures')).materialCheckMock(),
)
// The node table a page fetches, read from the file here.
vi.mock('@/engine/materialNodes', async original => {
  const { MaterialNodeTable: Table } = await import('@/model/materialNodeTable')
  const json = await import('../../../../public/engine/material-graph.json')
  // `as`: `importOriginal` is typed `unknown` by vitest; this is the module the mock stands over.
  const actual = (await original()) as typeof import('@/engine/materialNodes')
  return { ...actual, loadMaterialNodes: async () => Table.parse(json.default) }
})

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const table = MaterialNodeTable.parse(tableJson)
const path = 'Materials/Menu.mtlx'

/** Édition's row for a verb, as the menu bar draws it. */
function editRow(verb: FrontVerb): MenuRowEntry {
  const row = MENUS.flatMap(menuRows).find(one => one.type === 'action' && one.front === verb)
  if (!row) throw new Error(`No row for ${verb}`)
  return row
}

/** The nodes the graph draws, its starter graph's for a material that has none yet. */
function drawnNodes() {
  const held = materialDocuments.held(path).value
  if (held.type === 'instance') throw new Error(`${path} is an instance: it has no graph`)
  return shownGraph(held, table).graph.nodes
}

const ran: string[] = []

beforeAll(() => {
  registerActions(MATERIAL_ACTIONS)
  onAction(event => ran.push(event.name))
})

beforeEach(() => {
  ran.length = 0
  useMaterialNodes.setState({ table })
  useProjectStore.setState({ fs: memoryFileSystem(), roles: {} })
  materialDocuments.useEntries.setState({ entries: {} })
  materialDocuments.hold(path, newMaterial())
  useGraphClipboard.setState({ clip: null })
  useFrontDocument.setState({ id: documentId('material', path) })
})

describe('Édition on a material in front', () => {
  it('copies and pastes the picked nodes of its graph', async () => {
    const view = render(<MaterialDocument path={path} />)
    const before = drawnNodes()
    const first = before[0]?.id
    expect(first).toBeDefined()
    act(() => patchGraphView(path, { selected: [first ?? ''] }))

    expect(entryUnavailable(editRow('copy'))).toBeNull()
    act(() => runEntry(editRow('copy')))
    await waitFor(() => expect(ran).toContain('material.copyNodes'))
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    act(() => runEntry(editRow('paste')))

    await waitFor(() => expect(drawnNodes()).toHaveLength(before.length + 1))
    expect(ran).toEqual(['material.copyNodes', 'material.pasteNodes'])
    view.unmount()
  })

  it('pastes what an agent copied, one clipboard for both', async () => {
    const view = render(<MaterialDocument path={path} />)
    const before = drawnNodes()
    await act(async () => {
      await runAction('material.copyNodes', { path, ids: ['n1'] }, 'mcp')
    })
    act(() => runEntry(editRow('paste')))
    await waitFor(() => expect(drawnNodes()).toHaveLength(before.length + 1))
    view.unmount()
  })

  it('greys Coller saying there is nothing to paste, and offers it once something is copied', async () => {
    const view = render(<MaterialDocument path={path} />)
    expect(entryUnavailable(editRow('paste'))).toBe('Rien à coller')
    // Only Coller has its own reason: a command the tab lacks keeps the generic one.
    expect(entryUnavailable(editRow('cut'))).toBe(i18n.t('menus.notInFront'))
    await act(async () => {
      await runAction('material.copyNodes', { path, ids: ['n1'] }, 'mcp')
    })
    expect(entryUnavailable(editRow('paste'))).toBeNull()
    view.unmount()
  })

  it('duplicates beside the original, picks the copy, and leaves the clipboard alone', async () => {
    const view = render(<MaterialDocument path={path} />)
    const before = drawnNodes()
    await act(async () => {
      await runAction('material.copyNodes', { path, ids: ['n1'] }, 'mcp')
    })
    const clip = useGraphClipboard.getState().clip
    act(() => patchGraphView(path, { selected: ['n2'] }))

    act(() => runEntry(editRow('duplicate')))
    await waitFor(() => expect(drawnNodes()).toHaveLength(before.length + 1))

    const original = before.find(node => node.id === 'n2')
    const copy = drawnNodes().at(-1)
    expect({ x: copy?.x, y: copy?.y }).toEqual({
      x: (original?.x ?? 0) + 40,
      y: (original?.y ?? 0) + 40,
    })
    expect(useGraphClipboard.getState().clip).toBe(clip)
    expect(ran).toContain('material.duplicateNodes')
    await waitFor(() =>
      expect(graphViewOf(useMaterialViews.getState(), path).selected).toEqual([copy?.id]),
    )
    view.unmount()
  })

  it('greys what the graph has no command for, saying so', () => {
    const view = render(<MaterialDocument path={path} />)

    expect(entryUnavailable(editRow('cut'))).toBe(i18n.t('menus.notInFront'))
    view.unmount()
  })
})
