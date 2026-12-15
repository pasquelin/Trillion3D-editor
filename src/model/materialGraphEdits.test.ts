import { describe, expect, it } from 'vitest'
import tableJson from '../../public/engine/material-graph.json'
import { resolveGraph } from '@/runtime/materialGraph'
import { newMaterial, REROUTE, STATIC_SWITCH, type MaterialFile } from './materialAsset'
import {
  addComment,
  addNode,
  connect,
  copyNodes,
  disconnect,
  insertReroute,
  pasteNodes,
  setComment,
  moveNodes,
  removeNodes,
  RESULT_NODE,
  setNode,
  withStarterGraph,
} from './materialGraphEdits'
import { categoryOf, MaterialNodeTable, outputsOf, paletteKinds } from './materialNodeTable'

const table = MaterialNodeTable.parse(tableJson)

/** A material with the nodes asked for, in order, each at the origin. */
function withNodes(kinds: string[], file: MaterialFile = newMaterial()) {
  let next = file
  const ids: string[] = []
  for (const kind of kinds) {
    const added = addNode(next, table, kind, { x: 0, y: 0 })
    next = added.file
    ids.push(added.id)
  }
  return { file: next, ids }
}

describe('the material graph edits', () => {
  it('adds a node on its kind’s defaults, a parameter named apart from the others', () => {
    const { file, ids } = withNodes(['add', 'scalarParameter', 'scalarParameter'])
    const [add, first, second] = (file.graph?.nodes ?? []).map(node => node)
    expect(ids).toEqual(['n1', 'n2', 'n3'])
    expect(add?.props).toEqual({ constA: 0, constB: 1 })
    expect(first?.props.name).toBe('Param')
    expect(second?.props.name).toBe('Param2')
  })

  it('refuses a kind the engine does not have, and a property its kind does not hold', () => {
    expect(() => addNode(newMaterial(), table, 'teleport', { x: 0, y: 0 })).toThrow(/not a node/)
    expect(() => addNode(newMaterial(), table, 'add', { x: 0, y: 0 }, { speed: 1 })).toThrow(
      /no property "speed"/,
    )
  })

  it('wires an output into an input, and refuses a loop, an unknown input or an output the domain does not read', () => {
    const { file, ids } = withNodes(['texCoord', 'sine', 'abs'])
    const [uv = '', wave = '', abs = ''] = ids
    let next = connect(file, table, { node: uv, output: 0 }, { node: wave, input: 'input' })
    next = connect(next, table, { node: wave, output: 0 }, { node: abs, input: 'input' })
    expect(next.graph?.nodes[1]?.inputs.input).toEqual({ node: uv, output: 0 })
    expect(() =>
      connect(next, table, { node: abs, output: 0 }, { node: wave, input: 'input' }),
    ).toThrow(/loop/)
    expect(() => connect(next, table, { node: uv, output: 0 }, { node: abs, input: 'b' })).toThrow(
      /no input "b"/,
    )
    const light = { ...next, domain: 'lightPattern' as MaterialFile['domain'] } // a domain swap
    expect(() => connect(light, table, { node: abs, output: 0 }, { output: 'baseColor' })).toThrow(
      /does not read "baseColor"/,
    )
    expect(
      connect(light, table, { node: abs, output: 0 }, { output: 'emissive' }).graph?.outputs,
    ).toEqual({ emissive: { node: abs, output: 0 } })
  })

  it('removes nodes with every wire into them and every output they fed', () => {
    const { file, ids } = withNodes(['constant', 'abs'])
    const [value = '', abs = ''] = ids
    let next = connect(file, table, { node: value, output: 0 }, { node: abs, input: 'input' })
    next = connect(next, table, { node: value, output: 0 }, { output: 'roughness' })
    const left = removeNodes(next, [value])
    expect(left.graph?.nodes.map(node => node.id)).toEqual([abs])
    expect(left.graph?.nodes[0]?.inputs).toEqual({})
    expect(left.graph?.outputs).toEqual({})
  })

  it('leaves a node that loses no wire the same object, so the canvas keeps its render', () => {
    const { file, ids } = withNodes(['constant', 'abs', 'abs'])
    const [value = '', cut = '', kept = ''] = ids
    const wired = connect(file, table, { node: value, output: 0 }, { node: cut, input: 'input' })
    const left = removeNodes(wired, [value])
    expect(left.graph?.nodes.find(node => node.id === kept)).toBe(
      wired.graph?.nodes.find(node => node.id === kept),
    )
    expect(left.graph?.nodes.find(node => node.id === cut)?.inputs).toEqual({})
  })

  it('keeps a vector parameter’s outputs the engine’s whatever its width', () => {
    // The engine compiles every vector parameter four numbers wide, with the colour masks: the
    // width fits the value and the refusal, not the outputs, which stay the engine's own list.
    const { file, ids } = withNodes(['vectorParameter', 'abs'])
    const [tint = '', abs = ''] = ids
    const wired = connect(file, table, { node: tint, output: 4 }, { node: abs, input: 'input' })
    const narrow = setNode(wired, table, tint, { width: 3 })
    expect(narrow.graph?.nodes[1]?.inputs.input).toEqual({ node: tint, output: 4 })
    expect(outputsOf(table, 'vectorParameter', { width: 3 })).toEqual(
      outputsOf(table, 'vectorParameter', {}),
    )
  })

  it('gives each vector parameter of a name the width one is given, a renamed one its name’s', () => {
    const { file, ids } = withNodes(['vectorParameter', 'vectorParameter', 'vectorParameter'])
    const [first = '', second = '', third = ''] = ids
    const named = [first, second].reduce(
      (held, id) => setNode(held, table, id, { props: { name: 'Tint' } }),
      file,
    )
    const narrow = setNode(named, table, first, { width: 2 })
    const widthOfNode = (at: number) => narrow.graph?.nodes[at]?.width
    expect([widthOfNode(0), widthOfNode(1), widthOfNode(2)]).toEqual([2, 2, undefined])
    expect(narrow.graph?.nodes[1]?.props.value).toHaveLength(2)
    // A third node renamed onto the name takes the name's width.
    const joined = setNode(narrow, table, third, { props: { name: 'Tint' } })
    expect(joined.graph?.nodes[2]?.width).toBe(2)
    expect(joined.graph?.nodes[2]?.props.value).toHaveLength(2)
    // Back to the default four: no width is declared.
    expect(setNode(joined, table, second, { width: 4 }).graph?.nodes.map(one => one.width)).toEqual(
      [undefined, undefined, undefined],
    )
  })

  it('lets go of the wires a constant made shorter no longer gives', () => {
    const { file, ids } = withNodes(['constant', 'abs'])
    const [value = '', abs = ''] = ids
    const wide = setNode(file, table, value, { props: { value: [1, 0, 0] } })
    expect(outputsOf(table, 'constant', { value: [1, 0, 0] })).toEqual(['rgb', 'r', 'g', 'b'])
    const wired = connect(wide, table, { node: value, output: 3 }, { node: abs, input: 'input' })
    const narrow = setNode(wired, table, value, { props: { value: [1] } })
    expect(narrow.graph?.nodes[1]?.inputs).toEqual({})
  })

  it('disconnects an input and an output, and sets a texture and a group', () => {
    const { file, ids } = withNodes(['textureSample', 'abs'])
    const [sample = '', abs = ''] = ids
    let next = connect(file, table, { node: sample, output: 1 }, { node: abs, input: 'input' })
    next = connect(next, table, { node: abs, output: 0 }, { output: 'roughness' })
    next = disconnect(disconnect(next, { node: abs, input: 'input' }), { output: 'roughness' })
    expect(next.graph?.nodes[1]?.inputs).toEqual({})
    expect(next.graph?.outputs).toEqual({})
    const textured = setNode(next, table, sample, { texture: 'Images/rock.png', group: 'Rock' })
    expect(textured.graph?.nodes[0]).toMatchObject({ texture: 'Images/rock.png', group: 'Rock' })
    expect(
      setNode(textured, table, sample, { texture: null }).graph?.nodes[0]?.texture,
    ).toBeUndefined()
  })

  it('moves nodes and the material’s own node, and keeps that place through other edits', () => {
    const { file, ids } = withNodes(['abs'])
    const moved = moveNodes(file, {
      [ids[0] ?? '']: { x: 10.4, y: 20.6 },
      [RESULT_NODE]: { x: 400, y: 0 },
    })
    expect(moved.graph?.nodes[0]).toMatchObject({ x: 10, y: 21 })
    expect(moved.graph?.result).toEqual({ x: 400, y: 0 })
    expect(removeNodes(moved, [ids[0] ?? '']).graph?.result).toEqual({ x: 400, y: 0 })
  })

  it('gives a plain material the starting graph, its emission alone for a light pattern', () => {
    const surface = withStarterGraph(newMaterial(), table)
    expect(Object.keys(surface.graph?.outputs ?? {}).sort()).toEqual([
      'baseColor',
      'metallic',
      'roughness',
    ])
    const light = withStarterGraph({ ...newMaterial(), domain: 'lightPattern' }, table)
    expect(Object.keys(light.graph?.outputs ?? {})).toEqual(['emissive'])
  })

  it('files the view’s focal length with the world nodes beside the camera', () => {
    expect(categoryOf('viewFocal')).toBe(categoryOf('cameraVector'))
    expect(categoryOf('viewFocal')).toBe('world')
  })

  it('offers the editor’s switch and leaves out what the engine cannot draw here', () => {
    const kinds = paletteKinds(table, 'surface')
    expect(kinds[0]).toBe(STATIC_SWITCH)
    expect(kinds).toContain('lerp')
    expect(kinds).not.toContain('sceneTexture')
    expect(kinds).toContain('vertexColor')
    expect(kinds).toContain(REROUTE)
    expect(paletteKinds(table, 'postProcess')).toContain('sceneTexture')
  })

  it('bends a wire through a reroute, which the build reads through', () => {
    const { file, ids } = withNodes(['constant'])
    const wired = connect(file, table, { node: ids[0] ?? '', output: 0 }, { output: 'roughness' })

    const bent = insertReroute(wired, table, { output: 'roughness' }, { x: 100, y: 0 })

    expect(bent.file.graph?.outputs.roughness).toEqual({ node: bent.id, output: 0 })
    const reroute = bent.file.graph?.nodes.find(node => node.id === bent.id)
    expect(reroute).toMatchObject({ kind: REROUTE, inputs: { input: { node: ids[0] } } })
    const resolved = resolveGraph(bent.file.graph ?? { nodes: [], outputs: {} })
    expect(resolved.outputs.roughness).toEqual({ node: ids[0], output: 0 })
    expect(resolved.nodes.map(node => node.kind)).toEqual(['constant'])
  })

  it('frames nodes in a comment box, moves and removes it like a node', () => {
    const framed = addComment(newMaterial(), { x: 0, y: 0, width: 300, height: 200 }, 'Base')

    const moved = moveNodes(framed.file, { [framed.id]: { x: 50, y: 60 } })
    const named = setComment(moved, framed.id, { text: 'Colour', color: '#ff0000' })

    expect(named.graph?.comments).toEqual([
      { id: 'c1', text: 'Colour', x: 50, y: 60, width: 300, height: 200, color: '#ff0000' },
    ])
    expect(removeNodes(named, ['c1']).graph?.comments).toEqual([])
  })

  it('copies nodes with the wires between them, and pastes them under new ids', () => {
    const { file, ids } = withNodes(['constant', 'multiply', 'constant'])
    const [a = '', times = '', b = ''] = ids
    let wired = connect(file, table, { node: a, output: 0 }, { node: times, input: 'a' })
    wired = connect(wired, table, { node: b, output: 0 }, { node: times, input: 'b' })

    const clip = copyNodes(wired, [a, times])
    const pasted = pasteNodes(wired, clip, { x: 40, y: 40 })

    expect(clip.nodes.find(node => node.id === times)?.inputs).toEqual({
      a: { node: a, output: 0 },
    })
    expect(pasted.ids).toEqual(['n4', 'n5'])
    expect(pasted.file.graph?.nodes.find(node => node.id === 'n5')).toMatchObject({
      x: 40,
      y: 40,
      inputs: { a: { node: 'n4', output: 0 } },
    })
  })

  it('refuses to copy what the graph does not hold, rather than keep an empty clip', () => {
    const { file } = withNodes(['constant'])
    expect(() => copyNodes(file, ['gone'])).toThrow(/gone/)
  })
})
