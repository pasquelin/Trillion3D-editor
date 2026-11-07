import { describe, expect, it } from 'vitest'
import tableJson from '../../../public/engine/material-graph.json'
import { newMaterial } from '@/model/materialAsset'
import { addNode } from '@/model/materialGraphEdits'
import { MaterialNodeTable } from '@/model/materialNodeTable'
import {
  HEADER,
  NODE_BORDER,
  NODE_WIDTH,
  PAD,
  nodeBox,
  pinPoint,
  resultPlace,
  ROW,
  SUBTITLE,
} from './materialGraphLayout'

const table = MaterialNodeTable.parse(tableJson)

describe('where a material graph is drawn', () => {
  it('puts each pin on its row, under the title and what the node holds', () => {
    const { file } = addNode(newMaterial(), table, 'lerp', { x: 100, y: 50 })
    const { file: both } = addNode(file, table, 'scalarParameter', { x: 0, y: 0 })
    const lerp = nodeBox(
      table,
      both.graph?.nodes[0] ?? { id: '', kind: '', x: 0, y: 0, props: {}, inputs: {} },
    )
    expect(lerp.inputs).toEqual(['a', 'b', 'alpha'])
    const first = pinPoint(lerp, 'input', 0)
    expect(first.x).toBe(100)
    expect(first.y).toBeGreaterThan(50 + HEADER)
    expect(pinPoint(lerp, 'input', 2).y - first.y).toBe(2 * ROW)
    // One output and nothing to wire in: the pin stands on the line that says the value.
    const parameter = nodeBox(
      table,
      both.graph?.nodes[1] ?? { id: '', kind: '', x: 0, y: 0, props: {}, inputs: {} },
    )
    expect(pinPoint(parameter, 'output', 0)).toEqual({
      x: NODE_WIDTH,
      y: NODE_BORDER + HEADER + PAD + SUBTITLE / 2,
    })
    expect(parameter.height).toBeLessThan(HEADER + SUBTITLE + ROW)
  })

  it('stands the material’s own node right of the graph until it is moved', () => {
    const { file } = addNode(newMaterial(), table, 'abs', { x: 100, y: 30 })
    const graph = file.graph ?? { nodes: [], outputs: {} }
    expect(resultPlace(graph)).toEqual({ x: 100 + NODE_WIDTH + 120, y: 30 })
    expect(resultPlace({ ...graph, result: { x: 5, y: 6 } })).toEqual({ x: 5, y: 6 })
  })
})
