import { describe, expect, it } from 'vitest'
import { CROSS_CELLS, CUBE_FACES, FACE_BASES } from '@shared/domain/skybox'
import { faceTable } from '@/runtime/sky/panorama'
import { fitted, LAYOUT_ASPECT, layoutOf, sampleFace, turnedSlices } from './skyboxProjection'

const close = (value: number, expected: number) => expect(value).toBeCloseTo(expected, 5)

/** A panorama whose red is its column and whose green is its row, in floats. */
function ramp(width: number, height: number) {
  const pixels = new Float32Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      pixels[at] = (x + 0.5) / width
      pixels[at + 1] = (y + 0.5) / height
      pixels[at + 3] = 1
    }
  }
  return { width, height, pixels }
}

describe('the faces', () => {
  /** A face drawn on any other basis lands mirrored or a quarter turn out. */
  it('are right-handed: forward = right × up', () => {
    for (const face of CUBE_FACES) {
      const { forward, right, up } = FACE_BASES[face]
      close(right[1] * up[2] - right[2] * up[1], forward[0])
      close(right[2] * up[0] - right[0] * up[2], forward[1])
      close(right[0] * up[1] - right[1] * up[0], forward[2])
    }
  })

  /** Where three's `equirectUv` says each axis is: anything else turns the sky against itself. */
  it('look at their own axis from their centre', () => {
    const middle = (face: (typeof CUBE_FACES)[number]) => {
      const size = 3
      const table = faceTable(face, size)
      return { u: table[(1 * size + 1) * 2], down: table[(1 * size + 1) * 2 + 1] }
    }
    close(middle('px').u, 0.5)
    close(middle('px').down, 0.5)
    close(middle('pz').u, 0.75)
    close(middle('nz').u, 0.25)
    close(middle('py').down, 0)
    close(middle('ny').down, 1)
    // Straight behind +X is the seam, one end of the row or the other.
    expect([0, 1]).toContainEqual(Math.round(middle('nx').u))
  })

  it('climb with the picture: a texel near the top of a side face looks up', () => {
    const size = 8
    const table = faceTable('pz', size)
    const topRow = table[(0 * size + 4) * 2 + 1]
    const bottomRow = table[(7 * size + 4) * 2 + 1]
    expect(topRow).toBeLessThan(0.5)
    expect(bottomRow).toBeGreaterThan(0.5)
  })

  it('read right as right: going right on +Z travels towards +X, u falling', () => {
    const size = 8
    const table = faceTable('pz', size)
    const left = table[(4 * size + 1) * 2]
    const right = table[(4 * size + 6) * 2]
    expect(right).toBeLessThan(left)
  })

  /** Two faces share an edge: the panorama reads nearly the same pixel on both sides of it. */
  it('meet at their shared edge', () => {
    const size = 32
    const front = faceTable('pz', size)
    const side = faceTable('px', size)
    // The right edge of +Z meets the left edge of +X.
    const row = 16
    const a = front[(row * size + size - 1) * 2]
    const b = side[(row * size + 0) * 2]
    expect(Math.abs(a - b)).toBeLessThan(0.02)
  })

  it('sample the picture without a line at the seam', () => {
    const image = ramp(16, 8)
    const out = new Float32Array(4)
    // Either side of u = 0 reads a blend of the first and last columns, never a jump to a third.
    const table = new Float32Array([0, 0.5])
    sampleFace(image, table, 0, out, { size: 1, start: 0, stride: 4, alpha: 1 })
    const first = (0.5 / 16 + 15.5 / 16) / 2
    close(out[0], first)
    expect(out[3]).toBe(1)
  })

  it('turn with the horizon: the panorama is read further along its row', () => {
    const image = ramp(16, 8)
    const out = new Float32Array(4)
    const table = new Float32Array([0.25 + 0.5 / 16, 0.5])
    sampleFace(image, table, 0.25, out, { size: 1, start: 0, stride: 4, alpha: 1 })
    close(out[0], 0.5 + 0.5 / 16)
  })
})

describe('the layouts', () => {
  it('know the shape each one wants', () => {
    expect(LAYOUT_ASPECT.equirect).toBe(2)
    expect(LAYOUT_ASPECT.cross).toBe(4 / 3)
    expect(LAYOUT_ASPECT.faces).toBe(3 / 2)
  })

  it('letterbox on the axis the frame has to spare', () => {
    expect(fitted(400, 100, 2)).toEqual({ x: 100, y: 0, width: 200, height: 100 })
    expect(fitted(200, 400, 2)).toEqual({ x: 0, y: 150, width: 200, height: 100 })
    expect(fitted(200, 100, 2)).toEqual({ x: 0, y: 0, width: 200, height: 100 })
  })

  it('place every face of the cross where the domain says', () => {
    const { columns, rows, cells } = layoutOf('cross')
    expect(columns).toBe(4)
    expect(rows).toBe(3)
    expect(cells).toHaveLength(6)
    for (const { face, column, row } of cells) expect({ column, row }).toEqual(CROSS_CELLS[face])
  })

  it('lay the faces out in the domain order, row by row', () => {
    const { columns, rows, cells } = layoutOf('faces')
    expect(columns * rows).toBe(6)
    expect(cells.map(cell => cell.face)).toEqual([...CUBE_FACES])
    expect(cells[3]).toEqual({ face: 'ny', column: 0, row: 1 })
  })

  it('cut a turned panorama where it closes on itself', () => {
    expect(turnedSlices(0)).toEqual([{ from: 0, to: 0, width: 1 }])
    expect(turnedSlices(1)).toEqual([{ from: 0, to: 0, width: 1 }])
    const slices = turnedSlices(0.25)
    expect(slices[0]).toEqual({ from: 0.25, to: 0, width: 0.75 })
    expect(slices[1]).toEqual({ from: 0, to: 0.75, width: 0.25 })
    expect(turnedSlices(-0.25)[0].from).toBe(0.75)
  })
})
