import { describe, expect, it } from 'vitest'
import tableJson from '../../public/engine/material-graph.json'
import { newMaterial, STATIC_SWITCH, type NodeProp } from './materialAsset'
import { addNode, setNode } from './materialGraphEdits'
import { MaterialNodeTable } from './materialNodeTable'
import {
  fitsParameter,
  parametersOf,
  refusedValue,
  withOverrides,
  type MaterialParameter,
} from './materialParameters'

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

  it('show an unset field as the engine draws it, as the Details do', () => {
    const valueOf = (shadingModel: 'eye' | 'subsurface', name: string) =>
      parametersOf(
        newMaterial({
          kind: 'standard',
          color: '#ffffff',
          roughness: 0.5,
          metalness: 0,
          shadingModel,
        }),
      ).find(one => one.name === name)?.value

    expect(valueOf('eye', 'irisMask')).toBe(1)
    expect(valueOf('eye', 'irisDistance')).toBe(0.1)
    expect(valueOf('subsurface', 'subsurfaceColor')).toBe('#000000')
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

  it('refuse a vector of another length than the one declared, with the reason', () => {
    expect(fitsParameter('vector', [1, 2, 3], [0, 0, 0, 1])).toBe(false)
    expect(fitsParameter('vector', [1, 2, 3, 0.5], [0, 0, 0, 1])).toBe(true)
    expect(refusedValue({ name: 'Tint', type: 'vector' }, [1, 2], [0, 0, 0, 1])).toContain(
      'needs 4 numbers',
    )
    expect(refusedValue({ name: 'Rough', type: 'scalar' }, 'x')).toBe(
      '"Rough" is a scalar parameter',
    )
  })

  it('report a vector as its program uses it, and say the true reason of a refusal', () => {
    const old = (value: NodeProp) => {
      const props = { name: 'Tint', value }
      const { file } = addNode(newMaterial(), table, 'vectorParameter', { x: 0, y: 0 }, props)
      return parametersOf(file)[0]
    }
    expect(old([0.5])?.value).toEqual([0.5, 0, 0, 1])
    expect(old(0.5)?.value).toEqual([0.5, 0, 0, 1])
    expect(old([1, 2, 3, 4, 5])?.value).toEqual([1, 2, 3, 4])
    const parameter: Pick<MaterialParameter, 'name' | 'type'> = { name: 'Tint', type: 'vector' }
    expect(refusedValue(parameter, [1, Number.NaN], [0, 0])).toContain('finite')
    expect(refusedValue(parameter, [1], [0, 0])).toContain('2 to 4')
    expect(refusedValue(parameter, [1, 2, 3], [0, 0])).toContain('needs 2 numbers')
    expect(refusedValue({ name: 'R', type: 'scalar' }, Number.NaN)).toContain('finite')
    expect(refusedValue(parameter, [1, 2], [0, 0])).toBeNull()
  })

  it('report a declared width, and a vector without one as four numbers', () => {
    const props = { name: 'Tint', value: [0.2, 0.4, 0.6, 0.8] }
    const { file, id } = addNode(newMaterial(), table, 'vectorParameter', { x: 0, y: 0 }, props)
    const wide = (width: number, from = file) => setNode(from, table, id, { width })
    expect(parametersOf(wide(2))[0]?.value).toEqual([0.2, 0.4])
    expect(parametersOf(wide(3))[0]?.value).toEqual([0.2, 0.4, 0.6])
    expect(parametersOf(wide(4, wide(2)))[0]?.value).toEqual([0.2, 0.4, 0, 1])
    expect(() => wide(5)).toThrow()
  })

  it('fit an instance’s vector override to the declared length, keeping its numbers', () => {
    const tint = (overrides: Record<string, number | number[]>) =>
      parametersOf(withOverrides(graphed(), overrides)).find(one => one.name === 'Tint')?.value
    expect(tint({ Tint: [0.5] })).toEqual([0.5, 0, 0, 1])
    expect(tint({ Tint: [0.1, 0.2, 0.3, 0.4, 0.5] })).toEqual([0.1, 0.2, 0.3, 0.4])
    expect(tint({ Tint: [] })).toEqual([1, 0, 0, 1])
    expect(tint({ Tint: 0.5 })).toEqual([0.5, 0, 0, 1])
  })
})
