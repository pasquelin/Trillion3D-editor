// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import type { GraphNodeDoc } from '@/model/materialAsset'
import type { NodeBox } from '../materialGraphLayout'
import { MaterialGraphNode } from './MaterialGraphNode'

/**
 * The canvas works out every box and pin table again when the file changes. A node those leave as
 * it was is not drawn again: one edit in a graph of hundreds draws one node.
 */

const onHeaderDown = vi.fn()
const onOutputDown = vi.fn()

const boxAt = (x: number): NodeBox => ({
  x,
  y: 0,
  width: 120,
  height: 60,
  inputs: ['a'],
  outputs: [''],
  channels: [''],
  rowsTop: 30,
})

type Shown = { x: number; wired: [string, string][]; linked: number[] }

/** A node that counts each time it is read, which only drawing it does. */
function countedNode(): { node: GraphNodeDoc; reads: () => number } {
  let reads = 0
  const node: GraphNodeDoc = {
    id: 'n1',
    get kind() {
      reads++
      return 'add'
    },
    x: 0,
    y: 0,
    props: {},
    inputs: {},
  }
  return { node, reads: () => reads }
}

function drawn(node: GraphNodeDoc, { x, wired, linked }: Shown) {
  return (
    <MaterialGraphNode
      node={node}
      box={boxAt(x)}
      selected={false}
      fault={null}
      wired={new Map(wired)}
      linked={new Set(linked)}
      onHeaderDown={onHeaderDown}
      onOutputDown={onOutputDown}
    />
  )
}

const AT_REST: Shown = { x: 0, wired: [['a', '']], linked: [0] }

describe('MaterialGraphNode, given new boxes and pin tables', () => {
  it('is not drawn again when they hold the same', () => {
    const counted = countedNode()
    const view = render(drawn(counted.node, AT_REST))
    const first = counted.reads()

    view.rerender(drawn(counted.node, AT_REST))

    expect(counted.reads()).toBe(first)
  })

  it.each<[string, Shown]>([
    ['moved', { ...AT_REST, x: 40 }],
    ['wired into', { ...AT_REST, wired: [] }],
    ['wired from another channel', { ...AT_REST, wired: [['a', 'r']] }],
    ['wired out of', { ...AT_REST, linked: [] }],
  ])('is drawn again when %s', (_, shown) => {
    const counted = countedNode()
    const view = render(drawn(counted.node, AT_REST))
    const first = counted.reads()

    view.rerender(drawn(counted.node, shown))

    expect(counted.reads()).toBeGreaterThan(first)
  })
})
