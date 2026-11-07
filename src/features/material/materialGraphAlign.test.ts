import { describe, expect, it } from 'vitest'
import tableJson from '../../../public/engine/material-graph.json'
import type { GraphNodeDoc, MaterialGraphDoc } from '@/model/materialAsset'
import { RESULT_NODE } from '@/model/materialGraphEdits'
import { MaterialNodeTable } from '@/model/materialNodeTable'
import { alignMoves, drawnBoxes, type AlignHow } from './materialGraphAlign'
import { pinPoint, resultPlace, type NodeBox } from './materialGraphLayout'

const table = MaterialNodeTable.parse(tableJson)
const OUTPUTS = table.domains.surface ?? []

const node = (
  id: string,
  kind: string,
  x: number,
  y: number,
  inputs: GraphNodeDoc['inputs'] = {},
): GraphNodeDoc => ({ id, kind, x, y, props: {}, inputs })

/** Three nodes of three heights: a constant, a multiply (two rows), a lerp (three rows). */
const GRAPH: MaterialGraphDoc = {
  nodes: [
    node('a', 'constant', 0, 100),
    node('b', 'multiply', 300, 40),
    node('c', 'lerp', 150, 200),
  ],
  outputs: {},
  comments: [{ id: 'c1', text: '', x: -50, y: -50, width: 600, height: 400 }],
}

const boxesOf = (graph: MaterialGraphDoc) => drawnBoxes(graph, table, OUTPUTS, false)

function boxOf(boxes: ReadonlyMap<string, NodeBox>, id: string): NodeBox {
  const box = boxes.get(id)
  if (!box) throw new Error(`No box for ${id}`)
  return box
}

const align = (how: AlignHow, ids: readonly string[], graph = GRAPH) =>
  alignMoves(graph, boxesOf(graph), ids, how)

/**
 * The graph with its nodes where `moves` put them, and its boxes there. The material's own node
 * pinned where it was drawn, as an edit pins it: unpinned, it would follow the nodes moved.
 */
function moved(graph: MaterialGraphDoc, moves: Record<string, { x: number; y: number }>) {
  const next: MaterialGraphDoc = {
    ...graph,
    nodes: graph.nodes.map(one => ({ ...one, ...moves[one.id] })),
    result: moves[RESULT_NODE] ?? resultPlace(graph),
  }
  return boxesOf(next)
}

const height = (id: string) => boxOf(boxesOf(GRAPH), id).height

describe('aligning the picked nodes of a material graph', () => {
  it('lines their tops up on the highest, leaving what is already there', () => {
    expect(align('top', ['a', 'b', 'c'])).toEqual({ a: { x: 0, y: 40 }, c: { x: 150, y: 40 } })
  })

  it('lines their bottoms up on the lowest, each by its own height', () => {
    const bottom = 200 + height('c')
    expect(align('bottom', ['a', 'b', 'c'])).toEqual({
      a: { x: 0, y: bottom - height('a') },
      b: { x: 300, y: bottom - height('b') },
    })
  })

  it('lines their middles up on the average of their middles', () => {
    const middles = ['a', 'b', 'c'].map(id => {
      const box = boxOf(boxesOf(GRAPH), id)
      return box.y + box.height / 2
    })
    const average = middles.reduce((sum, one) => sum + one, 0) / 3
    const boxes = moved(GRAPH, align('middle', ['a', 'b', 'c']))
    for (const id of ['a', 'b', 'c']) {
      const box = boxOf(boxes, id)
      expect(box.y + box.height / 2).toBeCloseTo(average)
      expect(box.x).toBe(boxOf(boxesOf(GRAPH), id).x)
    }
  })

  it('lines their left edges up on the leftmost', () => {
    expect(align('left', ['a', 'b', 'c'])).toEqual({ b: { x: 0, y: 40 }, c: { x: 0, y: 200 } })
  })

  it('lines their right edges up on the rightmost, the material’s own node by its width', () => {
    const result = boxOf(boxesOf(GRAPH), RESULT_NODE)
    const right = Math.max(476, result.x + result.width)
    const moves = align('right', ['a', 'b', RESULT_NODE])
    expect(moves.a?.x).toBe(right - 176)
    const boxes = moved(GRAPH, moves)
    expect(boxOf(boxes, RESULT_NODE).x + boxOf(boxes, RESULT_NODE).width).toBe(right)
  })

  it('lines their centres up on the average of their centres', () => {
    const average = (0 + 300 + 150) / 3 + 176 / 2
    const boxes = moved(GRAPH, align('center', ['a', 'b', 'c']))
    for (const id of ['a', 'b', 'c']) {
      const box = boxOf(boxes, id)
      expect(box.x + box.width / 2).toBeCloseTo(average)
    }
  })

  it('spreads them across, the first and the last kept, the gaps between them equal', () => {
    const graph: MaterialGraphDoc = {
      ...GRAPH,
      nodes: [
        node('a', 'constant', 0, 0),
        node('b', 'multiply', 600, 0),
        node('c', 'lerp', 100, 0),
      ],
    }
    // From a's left edge to b's right one: 776 px, 3 × 176 of nodes, two gaps of 124.
    expect(align('distributeH', ['a', 'b', 'c'], graph)).toEqual({ c: { x: 176 + 124, y: 0 } })
  })

  it('spreads them down, the first and the last kept, the gaps between them equal', () => {
    const graph: MaterialGraphDoc = {
      ...GRAPH,
      nodes: [
        node('a', 'constant', 0, 60),
        node('b', 'multiply', 0, 40),
        node('c', 'lerp', 0, 200),
      ],
    }
    const boxes = moved(graph, align('distributeV', ['a', 'b', 'c'], graph))
    const [first, middle, last] = ['b', 'a', 'c'].map(id => boxOf(boxes, id))
    if (!first || !middle || !last) throw new Error('Three boxes')
    expect(first.y).toBe(40)
    expect(last.y).toBe(200)
    expect(middle.y - (first.y + first.height)).toBeCloseTo(last.y - (middle.y + middle.height))
  })

  it('refuses fewer nodes than it needs, a comment box counting for none', () => {
    expect(() => align('top', ['a', 'c1'])).toThrow(/2/)
    expect(() => align('distributeH', ['a', 'b'])).toThrow(/3/)
    expect(() => align('straighten', ['a'])).toThrow(/2/)
  })

  it('leaves the comment boxes picked with them where they stand', () => {
    expect(align('left', ['a', 'b', 'c1'])).toEqual({ b: { x: 0, y: 40 } })
  })
})

describe('straightening the wires between the picked nodes', () => {
  // a → b.a → the material's baseColor; d picked too, wired to nothing picked.
  const graph: MaterialGraphDoc = {
    nodes: [
      node('a', 'constant', 0, 0),
      node('b', 'multiply', 300, 130, { a: { node: 'a', output: 0 } }),
      node('d', 'constant', 0, 500),
    ],
    outputs: { baseColor: { node: 'b', output: 0 } },
    result: { x: 700, y: 10 },
  }

  it('keeps the node most wired still and brings each neighbour level with it, vertically', () => {
    const moves = alignMoves(graph, boxesOf(graph), ['a', 'b', 'd', RESULT_NODE], 'straighten')
    expect(Object.keys(moves).sort()).toEqual(['@result', 'a'])
    const boxes = moved(graph, moves)
    const b = boxOf(boxes, 'b')
    expect(pinPoint(boxOf(boxes, 'a'), 'output', 0).y).toBe(pinPoint(b, 'input', 0).y)
    const rank = OUTPUTS.indexOf('baseColor')
    expect(pinPoint(boxOf(boxes, RESULT_NODE), 'input', rank).y).toBe(pinPoint(b, 'output', 0).y)
    expect(boxOf(boxes, 'a').x).toBe(0)
    expect(boxOf(boxes, RESULT_NODE).x).toBe(700)
  })

  it('meets two wires between the same nodes halfway', () => {
    const twice: MaterialGraphDoc = {
      nodes: [
        node('a', 'constant', 0, 0),
        node('b', 'multiply', 300, 130, {
          a: { node: 'a', output: 0 },
          b: { node: 'a', output: 0 },
        }),
      ],
      outputs: {},
    }
    const boxes = moved(twice, alignMoves(twice, boxesOf(twice), ['a', 'b'], 'straighten'))
    const b = boxOf(boxes, 'b')
    const halfway = (pinPoint(b, 'input', 0).y + pinPoint(b, 'input', 1).y) / 2
    expect(pinPoint(boxOf(boxes, 'a'), 'output', 0).y).toBe(halfway)
    expect(b.y).toBe(130)
  })

  it('moves nothing when no wire joins two of the picked nodes', () => {
    expect(alignMoves(graph, boxesOf(graph), ['a', 'd'], 'straighten')).toEqual({})
  })
})
