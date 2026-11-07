// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { renderHook, waitFor } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import tableJson from '../../../public/engine/material-graph.json'
import { newMaterial, type MaterialAsset } from '@/model/materialAsset'
import { moveNodes, setNode, withStarterGraph } from '@/model/materialGraphEdits'
import { MaterialNodeTable } from '@/model/materialNodeTable'
import { useNodePreviews } from './useNodePreviews'

const drawn = vi.hoisted(() => ({
  count: 0,
  /** The signal each shot was asked under. */
  signals: [] as (AbortSignal | undefined)[],
  /** How long a shot takes, as the capture queue makes it wait. */
  takes: 0,
}))
vi.mock('@/engine/materialNodePreviews', () => ({
  nodePreview: async (_file: unknown, signal?: AbortSignal) => {
    drawn.count += 1
    drawn.signals.push(signal)
    await new Promise(resolve => setTimeout(resolve, drawn.takes))
    return `blob:${drawn.count}`
  },
}))

const table = MaterialNodeTable.parse(tableJson)

describe('the node previews of a material graph', () => {
  it('draws no preview again when a node only moves on the canvas', async () => {
    const material = withStarterGraph(newMaterial(), table)
    const nodes = material.graph?.nodes ?? []
    const view = renderHook((asset: MaterialAsset) => useNodePreviews(asset, true), {
      initialProps: material,
    })
    await waitFor(() => expect(view.result.current.size).toBe(nodes.length))
    const before = drawn.count

    const first = nodes[0]
    if (!first) throw new Error('The starter graph has no node')
    view.rerender(moveNodes(material, { [first.id]: { x: first.x + 300, y: first.y + 40 } }))
    await new Promise(resolve => setTimeout(resolve, 500))

    expect(before).toBeGreaterThan(0)
    expect(drawn.count).toBe(before)
  })

  it('lets go of the shots an edit asked, not yet drawn, once the next edit replaces them', async () => {
    drawn.takes = 5_000
    const material = withStarterGraph(
      newMaterial({ kind: 'standard', color: '#335577', roughness: 0.3, metalness: 0.7 }),
      table,
    )
    const nodes = material.graph?.nodes ?? []
    const view = renderHook((asset: MaterialAsset) => useNodePreviews(asset, true), {
      initialProps: material,
    })
    const from = drawn.signals.length
    await waitFor(() => expect(drawn.signals.length - from).toBe(nodes.length))
    const asked = drawn.signals.slice(from)

    const color = nodes[0]
    if (!color) throw new Error('The starter graph has no node')
    view.rerender(setNode(material, table, color.id, { props: { value: [1, 0, 0, 1] } }))

    expect(asked.every(signal => signal?.aborted)).toBe(true)
    drawn.takes = 0
  })
})
