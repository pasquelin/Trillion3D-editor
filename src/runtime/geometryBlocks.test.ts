import { describe, expect, it } from 'vitest'
import { blockDigest, type GeometryBlock } from './geometryBlocks'

const block = (positions: number[]): GeometryBlock => ({
  positions: new Float32Array(positions),
  normals: null,
  uvs: null,
  indices: new Uint32Array([0, 1, 2]),
  joints: null,
  weights: null,
})

describe('a geometry block’s digest', () => {
  it('is the same for the same content, another for a reflection of it', () => {
    const triangle = [1, 2, 3, 4, 5, 6, 7, 8, 9]
    expect(blockDigest(block(triangle))).toBe(blockDigest(block(triangle)))
    expect(
      blockDigest(block(triangle.map((value, at) => (at % 3 === 0 ? -value : value)))),
    ).not.toBe(blockDigest(block(triangle)))
  })
})
