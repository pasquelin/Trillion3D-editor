// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import tableJson from '../../../../public/engine/material-graph.json'
import { act, render, waitFor } from '@/testing/library-fixtures'
import { useMaterialNodes } from '@/engine/materialNodes'
import { newMaterial } from '@/model/materialAsset'
import { MaterialNodeTable } from '@/model/materialNodeTable'
import { materialDocuments } from '../materialDocuments'
import { useMaterialReadouts } from '../materialReadout'
import { MaterialDocument } from './MaterialDocument'

vi.mock('@/engine/materialCheck', async () =>
  (await import('@/testing/materialCheck-fixtures')).materialCheckMock(),
)

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('the material editor', () => {
  it('publishes what it worked out once, and takes it away when its tab closes', async () => {
    const path = 'Materials/Closed.mtlx'
    useMaterialNodes.setState({ table: MaterialNodeTable.parse(tableJson) })
    // A material without a graph: drawn as its starter graph, which is made once per file read.
    materialDocuments.hold(path, newMaterial())
    const view = render(<MaterialDocument path={path} />)
    await waitFor(() => expect(useMaterialReadouts.getState()[path]?.file?.graph).toBeTruthy())
    const published = useMaterialReadouts.getState()[path]

    view.rerender(<MaterialDocument path={path} />)
    expect(useMaterialReadouts.getState()[path]).toBe(published)

    act(() => view.unmount())

    // Opened again, its Statistiques start from nothing, not from the last visit's numbers.
    expect(useMaterialReadouts.getState()[path]).toBeUndefined()
  })
})
