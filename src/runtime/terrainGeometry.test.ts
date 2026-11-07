import { describe, expect, it } from 'vitest'
import { chunkLayout } from '@/shared/domain/relief'
import { fastReliefReader } from '@/shared/domain/reliefFastRead'
import { chunkLists } from './terrainGeometry'

const extent = { origin: { x: -1, z: -1 }, size: { x: 2, z: 2 }, elevation: { min: 0, max: 2 } }

describe('chunkLists', () => {
  it('places the samples on the extent and maps them through the elevation', () => {
    const samples = { width: 3, height: 3, values: new Float32Array(9).fill(0.5) }
    const lists = chunkLists(
      samples,
      extent,
      chunkLayout(0, 0, 3, 3, 64),
      fastReliefReader(samples, 64, [], extent),
    )
    expect([...lists.position.slice(0, 3)]).toEqual([-1, 1, -1])
    expect([...lists.position.slice(-3)]).toEqual([1, 1, 1])
    expect([...lists.uv.slice(-2)]).toEqual([1, 1])
  })

  it('winds every triangle to face up, as the engine culls by winding', () => {
    const samples = { width: 3, height: 3, values: new Float32Array(9) }
    const { position, index } = chunkLists(
      samples,
      extent,
      chunkLayout(0, 0, 3, 3, 64),
      fastReliefReader(samples, 64, [], extent),
    )
    const x = (i: number) => position[(index[i] ?? 0) * 3] ?? 0
    const z = (i: number) => position[(index[i] ?? 0) * 3 + 2] ?? 0
    for (let at = 0; at < index.length; at += 3) {
      const e1 = { x: x(at + 1) - x(at), z: z(at + 1) - z(at) }
      const e2 = { x: x(at + 2) - x(at), z: z(at + 2) - z(at) }
      // y of e1 × e2 for edges lying in the xz plane: z1·x2 − x1·z2.
      expect(e1.z * e2.x - e1.x * e2.z).toBeGreaterThan(0)
    }
  })

  it('tilts the normals against a slope', () => {
    const samples = {
      width: 3,
      height: 3,
      values: Float32Array.from([0, 0.5, 1, 0, 0.5, 1, 0, 0.5, 1]),
    }
    const { normal } = chunkLists(
      samples,
      extent,
      chunkLayout(0, 0, 3, 3, 64),
      fastReliefReader(samples, 64, [], extent),
    )
    // Rising 1 m per metre along +x: the centre normal leans to −x at 45°.
    expect(normal[12]).toBeCloseTo(-Math.SQRT1_2)
    expect(normal[13]).toBeCloseTo(Math.SQRT1_2)
    expect(normal[14]).toBeCloseTo(0)
  })
})
