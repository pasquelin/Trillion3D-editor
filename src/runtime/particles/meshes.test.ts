import { describe, expect, it } from 'vitest'
import type { ParticleMeshShape } from '@/model/particleSystem'
import { PARTICLE_MESHES } from './meshes'

const CLOSED: ParticleMeshShape[] = ['cube', 'shard', 'gem']

/** Six times the volume a mesh encloses, its faces' turn summed: above 0 when they all face out. */
function signedVolume(positions: Float32Array, indices: Uint16Array): number {
  const at = (index: number) => [0, 1, 2].map(axis => positions[index * 3 + axis] ?? 0)
  let volume = 0
  for (let start = 0; start < indices.length; start += 3) {
    const [a = [], b = [], c = []] = [0, 1, 2].map(corner => at(indices[start + corner] ?? 0))
    const [ax = 0, ay = 0, az = 0] = a
    const [bx = 0, by = 0, bz = 0] = b
    const [cx = 0, cy = 0, cz = 0] = c
    volume += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)
  }
  return volume
}

describe('the meshes a particle is drawn as', () => {
  it('hold whole triangles over their own vertices, within the particle radius', () => {
    for (const { positions, indices } of Object.values(PARTICLE_MESHES)) {
      expect(indices.length % 3).toBe(0)
      expect(Math.max(...indices)).toBeLessThan(positions.length / 3)
      for (let at = 0; at < positions.length; at += 3)
        expect(
          Math.hypot(positions[at] ?? 0, positions[at + 1] ?? 0, positions[at + 2] ?? 0),
        ).toBeLessThanOrEqual(1 + 1e-6)
    }
  })

  it('face out on every closed shape, the engine skipping the faces turned away', () => {
    for (const shape of CLOSED)
      expect(
        signedVolume(PARTICLE_MESHES[shape].positions, PARTICLE_MESHES[shape].indices),
      ).toBeGreaterThan(0)
  })

  it('give a flat leaf a face on each side', () => {
    const { positions, indices } = PARTICLE_MESHES.leaf
    // Both sides: the turns cancel out, a face for every face.
    expect(signedVolume(positions, indices)).toBeCloseTo(0)
    expect(indices.length).toBe(12)
  })
})
