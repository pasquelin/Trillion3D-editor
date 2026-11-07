import { describe, expect, it } from 'vitest'
import {
  cellFloats,
  createCellEdit,
  FOLIAGE_CELL,
  instanceCount,
  packCell,
  readInstance,
  type FoliageInstance,
} from './foliageInstances'

const at = (x: number, z: number, tag = 0): FoliageInstance => ({
  x,
  y: 1,
  z,
  rx: 0,
  ry: 0.5,
  rz: 0,
  sx: 1,
  sy: 2,
  sz: 1,
  offset: 0,
  tag,
})

describe('a foliage cell as the level holds it', () => {
  it('packs float32 as base64 and reads every field back', () => {
    const floats = new Float32Array(11)
    floats.set([1, 2, 3, 0.1, 0.2, 0.3, 1.5, 2.5, 3.5, -0.25, 7])
    const chunk = packCell(0, 0, floats)
    expect(typeof chunk.payload).toBe('string')
    // A copy that was never decoded, as a file read from disk is.
    const read = readInstance(cellFloats({ ...chunk }), 0)
    expect(read.x).toBeCloseTo(1)
    expect(read.sy).toBeCloseTo(2.5)
    expect(read.offset).toBeCloseTo(-0.25)
    expect(read.tag).toBe(7)
  })

  it('counts instances from the payload length, without decoding', () => {
    const cells = createCellEdit({ chunks: [] })
    for (let index = 0; index < 37; index++) cells.add(at(index * 0.5, 3))
    expect(instanceCount({ chunks: cells.chunks() })).toBe(37)
  })
})

describe('an edit of the cells', () => {
  it('rewrites only the cells it touched: the others keep their identity', () => {
    const first = createCellEdit({ chunks: [] })
    first.add(at(1, 1))
    first.add(at(FOLIAGE_CELL + 1, 1))
    const chunks = first.chunks()
    const edit = createCellEdit({ chunks })
    edit.add(at(2, 2))
    const next = edit.chunks()
    const far = chunks.find(chunk => chunk.column === 1)
    expect(next).toContain(far)
    expect(next).not.toContain(chunks.find(chunk => chunk.column === 0))
  })

  it('finds what a disc holds, and drops an emptied cell', () => {
    const edit = createCellEdit({ chunks: [] })
    edit.add(at(0.5, 0.5))
    edit.add(at(5, 5))
    const inside = edit.inside({ x: 0, z: 0, radius: 1 })
    expect(inside).toHaveLength(1)
    edit.remove(inside.map(one => one.ref))
    edit.remove(edit.inside({ x: 5, z: 5, radius: 1 }).map(one => one.ref))
    expect(edit.chunks()).toEqual([])
  })

  it('moves an instance to the cell it was moved into', () => {
    const edit = createCellEdit({ chunks: [] })
    const ref = edit.add(at(1, 1))
    const moved = edit.replace(ref, at(FOLIAGE_CELL * 2 + 1, 1))
    expect(moved.column).toBe(2)
    const chunks = edit.chunks()
    expect(chunks.map(chunk => chunk.column)).toEqual([2])
  })
})
