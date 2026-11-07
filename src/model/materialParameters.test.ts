import { describe, expect, it } from 'vitest'
import tableJson from '../../public/engine/material-graph.json'
import { newMaterial, STATIC_SWITCH, type NodeProp } from './materialAsset'
import { addNode, setNode } from './materialGraphEdits'
import { MaterialNodeTable } from './materialNodeTable'
import { fitsParameter, parametersOf, withOverrides } from './materialParameters'

const table = MaterialNodeTable.parse(tableJson)

const NODES: [string, Record<string, NodeProp>][] = [
  ['scalarParameter', { name: 'Roughness', value: 0.4 }],
  ['vectorParameter', { name: 'Tint', value: [1, 0, 0, 1] }],
  ['textureSample', { name: 'Albedo' }],
  [STATIC_SWITCH, { name: 'UseDetail', value: true }],
  ['textureSample', {}],
]

function graphed() {
  let file = newMaterial()
  for (const [kind, props] of NODES) file = addNode(file, table, kind, { x: 0, y: 0 }, props).file
  return setNode(file, table, 'n3', { texture: 'Images/a.png', group: 'Look' })
}

describe('the parameters of a material', () => {
  it('are the named parameter nodes of its graph, a texture sample only once named', () => {
    const names = parametersOf(graphed()).map(one => [one.name, one.type, one.value])
    expect(names).toEqual([
      ['Roughness', 'scalar', 0.4],
      ['Tint', 'vector', [1, 0, 0, 1]],
      ['Albedo', 'texture', 'Images/a.png'],
      ['UseDetail', 'switch', true],
    ])
    expect(parametersOf(graphed())[2]?.group).toBe('Look')
  })

  it('are every base attribute its kind reads, for a material without a graph', () => {
    const plain = parametersOf(
      newMaterial({ kind: 'phong', color: '#ff0000', roughness: 0.5, metalness: 0 }),
    )
    const names = plain.map(one => one.name)
    expect(names).toContain('shininess')
    expect(names).not.toContain('roughness')
    expect(plain.find(one => one.name === 'color')).toMatchObject({
      type: 'color',
      value: '#ff0000',
    })
    expect(plain.find(one => one.name === 'map')?.type).toBe('texture')
  })

  it('take an instance’s overrides, the wrong kind and the unknown names left out', () => {
    const drawn = withOverrides(graphed(), {
      Roughness: 0.9,
      Tint: [0, 1, 0, 1],
      Albedo: 'Images/b.png',
      UseDetail: false,
      Ghost: 1,
      // A colour where a number is wanted: a stale override, dropped.
      Roughness2: '#ffffff',
    })
    const values = Object.fromEntries(parametersOf(drawn).map(one => [one.name, one.value]))
    expect(values).toEqual({
      Roughness: 0.9,
      Tint: [0, 1, 0, 1],
      Albedo: 'Images/b.png',
      UseDetail: false,
    })
    expect(withOverrides(graphed(), { Roughness: 'red' })).toEqual(graphed())
  })

  it('write a plain material’s attributes, an empty image taking the map off', () => {
    const base = newMaterial({
      kind: 'standard',
      color: '#ffffff',
      roughness: 0.5,
      metalness: 0,
      map: 'Images/a.png',
    })
    const drawn = withOverrides(base, { color: '#123456', map: '' })
    expect(drawn.surface.color).toBe('#123456')
    expect(drawn.surface.map).toBeUndefined()
  })

  it('check a value against its kind', () => {
    expect(fitsParameter('scalar', 1)).toBe(true)
    expect(fitsParameter('scalar', Number.NaN)).toBe(false)
    expect(fitsParameter('color', '#a0b0c0')).toBe(true)
    expect(fitsParameter('color', 'red')).toBe(false)
    expect(fitsParameter('vector', [1, 2, 3, 4, 5])).toBe(false)
    expect(fitsParameter('switch', 0)).toBe(false)
  })
})
