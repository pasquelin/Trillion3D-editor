import { describe, expect, it } from 'vitest'
import type { GeometryBlock } from './geometryBlocks'
import { pieceBlock, piecesOf } from './geometryPieces'

/** Two triangles: far apart, or sharing an edge by position alone (its vertices split). */
const triangles = (apart: boolean): GeometryBlock => ({
  positions: new Float32Array(
    apart
      ? [0, 0, 0, 1, 0, 0, 0, 1, 0, 10, 0, 0, 11, 0, 0, 10, 1, 0]
      : [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
  ),
  normals: null,
  uvs: new Float32Array([0, 0, 1, 0, 0, 1, 0.5, 0, 1, 1, 0, 0.5]),
  indices: new Uint32Array([0, 1, 2, 3, 4, 5]),
  joints: null,
  weights: null,
})

describe('a geometry cut into its loose pieces', () => {
  it('finds the faces that touch none of the others', () => {
    expect(piecesOf(triangles(true)).map(piece => [...piece])).toEqual([
      [0, 1, 2],
      [3, 4, 5],
    ])
  })

  it('keeps together faces joined at one place, their vertices split', () => {
    expect(piecesOf(triangles(false))).toHaveLength(1)
  })

  it('makes a piece of its own vertices, numbered anew, their coordinates kept', () => {
    const [, second] = piecesOf(triangles(true))
    if (!second) throw new Error('one piece')
    const piece = pieceBlock(triangles(true), second)
    expect([...piece.positions]).toEqual([10, 0, 0, 11, 0, 0, 10, 1, 0])
    expect([...(piece.uvs ?? [])]).toEqual([0.5, 0, 1, 1, 0, 0.5])
    expect([...(piece.indices ?? [])]).toEqual([0, 1, 2])
  })
})
