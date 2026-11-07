import { describe, expect, it } from 'vitest'
import {
  FUNCTION_CALL,
  FUNCTION_INPUT,
  FUNCTION_OUTPUT,
  newMaterial,
  type GraphNodeDoc,
  type MaterialAsset,
  type MaterialFunctionFile,
  type MaterialGraphDoc,
} from './materialAsset'
import { flattenFunctions, functionPins, functionPreview } from './materialFunctions'

const node = (id: string, kind: string, extra: Partial<GraphNodeDoc> = {}): GraphNodeDoc => ({
  id,
  kind,
  x: 0,
  y: 0,
  props: {},
  inputs: {},
  ...extra,
})

/** Tint: its Color input times one half, given as Out. */
const TINT: MaterialFunctionFile = {
  type: 'function',
  version: 1,
  description: '',
  preview: { shape: 'sphere', background: true, spin: false },
  graph: {
    nodes: [
      node('i', FUNCTION_INPUT, { props: { name: 'Color', value: [1, 0, 0] } }),
      node('m', 'multiply', { props: { constB: 0.5 }, inputs: { a: { node: 'i', output: 0 } } }),
      node('o', FUNCTION_OUTPUT, {
        props: { name: 'Out' },
        inputs: { input: { node: 'm', output: 0 } },
      }),
    ],
    outputs: {},
  },
}

const call = (id: string, path: string, extra: Partial<GraphNodeDoc> = {}) =>
  node(id, FUNCTION_CALL, {
    function: path,
    pins: { inputs: ['Color'], outputs: ['Out'] },
    ...extra,
  })

const reader =
  (files: Record<string, MaterialAsset>) =>
  async (path: string): Promise<MaterialAsset> => {
    const file = files[path]
    if (!file) throw new Error(`No file ${path}`)
    return file
  }

const ids = (graph: MaterialGraphDoc) => graph.nodes.map(one => one.id)

describe('a material function, flattened into the graph that calls it', () => {
  it('names its pins from its input and output nodes', () => {
    expect(functionPins(TINT)).toEqual({ inputs: ['Color'], outputs: ['Out'] })
  })

  it('replaces a call by its nodes, its input by what the call feeds it', async () => {
    const graph: MaterialGraphDoc = {
      nodes: [
        node('p', 'vectorParameter', { props: { name: 'Base', value: [0, 1, 0, 1] } }),
        call('c', 'Functions/Tint.mtlx', { inputs: { Color: { node: 'p', output: 0 } } }),
      ],
      outputs: { baseColor: { node: 'c', output: 0 } },
    }

    const flat = await flattenFunctions(graph, reader({ 'Functions/Tint.mtlx': TINT }))

    expect(flat.faults).toEqual([])
    expect(ids(flat.graph)).toEqual(['p', 'c/m'])
    expect(flat.graph.nodes[1]?.inputs).toEqual({ a: { node: 'p', output: 0 } })
    expect(flat.graph.outputs).toEqual({ baseColor: { node: 'c/m', output: 0 } })
    expect(flat.paths).toEqual(['Functions/Tint.mtlx'])
  })

  it('makes an input the call feeds nothing its own value', async () => {
    const graph: MaterialGraphDoc = {
      nodes: [call('c', 'Functions/Tint.mtlx')],
      outputs: { emissive: { node: 'c', output: 0 } },
    }

    const flat = await flattenFunctions(graph, reader({ 'Functions/Tint.mtlx': TINT }))

    expect(flat.graph.nodes.find(one => one.id === 'c/i')).toMatchObject({
      kind: 'constant',
      props: { value: [1, 0, 0] },
    })
    expect(flat.graph.nodes.find(one => one.id === 'c/m')?.inputs.a).toEqual({
      node: 'c/i',
      output: 0,
    })
  })

  it('flattens a function that calls another, and a call fed by a call', async () => {
    const twice: MaterialFunctionFile = {
      ...TINT,
      graph: {
        nodes: [
          node('i', FUNCTION_INPUT, { props: { name: 'Color', value: [1, 1, 1] } }),
          call('a', 'Functions/Tint.mtlx', { inputs: { Color: { node: 'i', output: 0 } } }),
          call('b', 'Functions/Tint.mtlx', { inputs: { Color: { node: 'a', output: 0 } } }),
          node('o', FUNCTION_OUTPUT, {
            props: { name: 'Out' },
            inputs: { input: { node: 'b', output: 0 } },
          }),
        ],
        outputs: {},
      },
    }
    const graph: MaterialGraphDoc = {
      nodes: [call('c', 'Functions/Twice.mtlx')],
      outputs: { baseColor: { node: 'c', output: 0 } },
    }

    const flat = await flattenFunctions(
      graph,
      reader({ 'Functions/Tint.mtlx': TINT, 'Functions/Twice.mtlx': twice }),
    )

    expect(flat.faults).toEqual([])
    expect(ids(flat.graph).sort()).toEqual(['c/a/m', 'c/b/m', 'c/i'])
    expect(flat.graph.nodes.find(one => one.id === 'c/b/m')?.inputs.a).toEqual({
      node: 'c/a/m',
      output: 0,
    })
    expect(flat.graph.outputs.baseColor).toEqual({ node: 'c/b/m', output: 0 })
    expect(flat.paths.sort()).toEqual(['Functions/Tint.mtlx', 'Functions/Twice.mtlx'])
  })

  it('stops a function that calls itself, on the call', async () => {
    const loop: MaterialFunctionFile = {
      ...TINT,
      graph: { nodes: [call('again', 'Functions/Loop.mtlx')], outputs: {} },
    }
    const graph: MaterialGraphDoc = {
      nodes: [call('c', 'Functions/Loop.mtlx')],
      outputs: { baseColor: { node: 'c', output: 0 } },
    }

    const flat = await flattenFunctions(graph, reader({ 'Functions/Loop.mtlx': loop }))

    expect(
      flat.faults.some(fault => fault.node === 'c' && /calls itself/.test(fault.message)),
    ).toBe(true)
    expect(flat.graph.outputs).toEqual({})
  })

  it('names on the call a file that is no function, and an output it lost', async () => {
    const graph: MaterialGraphDoc = {
      nodes: [
        call('m', 'Materials/Rock.mtlx'),
        call('t', 'Functions/Tint.mtlx', { pins: { inputs: [], outputs: ['Gone'] } }),
      ],
      outputs: {},
    }

    const flat = await flattenFunctions(
      graph,
      reader({ 'Materials/Rock.mtlx': newMaterial(), 'Functions/Tint.mtlx': TINT }),
    )

    expect(flat.faults).toEqual([
      { node: 'm', message: 'Materials/Rock.mtlx is not a material function' },
      { node: 't', message: 'Functions/Tint.mtlx has no output "Gone"' },
    ])
  })

  it('previews its first output as the glow of a black material', () => {
    const preview = functionPreview(TINT)

    expect(preview.graph?.outputs).toEqual({ emissive: { node: 'm', output: 0 } })
    expect(preview.graph?.nodes.find(one => one.id === 'i')).toMatchObject({
      kind: 'constant',
      props: { value: [1, 0, 0] },
    })
    expect(preview.graph?.nodes.some(one => one.kind === FUNCTION_OUTPUT)).toBe(false)
  })
})
