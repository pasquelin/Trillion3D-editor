import type { ParticleMeshShape } from '@/model/particleSystem'

/** A particle's mesh as the engine takes it (`ParticleMeshDraw`): metres at a size of 1. */
type ParticleMesh = { positions: Float32Array; indices: Uint16Array }

type Vec = [number, number, number]

/**
 * Triangles turned to face out of a closed shape about its origin, counterclockwise seen from
 * outside as the engine draws them (it skips the faces turned away): each corner order checked
 * against the triangle's centre rather than written by hand.
 */
function outward(points: readonly Vec[], triangles: readonly Vec[]): ParticleMesh {
  const at = (index: number): Vec => points[index] ?? [0, 0, 0]
  const indices = triangles.flatMap(([a, b, c]) => {
    const [ax, ay, az] = at(a)
    const [bx, by, bz] = at(b)
    const [cx, cy, cz] = at(c)
    const [ux, uy, uz] = [bx - ax, by - ay, bz - az]
    const [vx, vy, vz] = [cx - ax, cy - ay, cz - az]
    const normal: Vec = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const facing =
      normal[0] * (ax + bx + cx) + normal[1] * (ay + by + cy) + normal[2] * (az + bz + cz)
    return facing >= 0 ? [a, b, c] : [a, c, b]
  })
  return { positions: new Float32Array(points.flat()), indices: new Uint16Array(indices) }
}

/** A cube within the particle's radius, its corners on the sphere. */
const CORNER = 1 / Math.sqrt(3)
const CUBE = outward(
  [
    [-CORNER, -CORNER, -CORNER],
    [CORNER, -CORNER, -CORNER],
    [CORNER, CORNER, -CORNER],
    [-CORNER, CORNER, -CORNER],
    [-CORNER, -CORNER, CORNER],
    [CORNER, -CORNER, CORNER],
    [CORNER, CORNER, CORNER],
    [-CORNER, CORNER, CORNER],
  ],
  [
    [0, 1, 2],
    [0, 2, 3],
    [4, 6, 5],
    [4, 7, 6],
    [0, 4, 5],
    [0, 5, 1],
    [3, 2, 6],
    [3, 6, 7],
    [0, 3, 7],
    [0, 7, 4],
    [1, 5, 6],
    [1, 6, 2],
  ],
)

/** A splinter: a long, thin four-faced point along x, its velocity's axis when it faces it. */
const SHARD = outward(
  [
    [1, 0, 0],
    [-0.6, 0.3, 0],
    [-0.6, -0.15, 0.26],
    [-0.6, -0.15, -0.26],
  ],
  [
    [0, 1, 2],
    [0, 2, 3],
    [0, 3, 1],
    [1, 3, 2],
  ],
)

/** An eight-faced gem, a pebble or a crystal. */
const GEM = outward(
  [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ],
  [
    [0, 2, 4],
    [0, 4, 3],
    [0, 3, 5],
    [0, 5, 2],
    [1, 4, 2],
    [1, 3, 4],
    [1, 5, 3],
    [1, 2, 5],
  ],
)

/** A flat leaf along x, a diamond seen from both sides: its back is a face of its own. */
const LEAF: ParticleMesh = {
  positions: new Float32Array([1, 0, 0, 0, 0, 0.45, -1, 0, 0, 0, 0, -0.45]),
  indices: new Uint16Array([0, 3, 2, 0, 2, 1, 0, 1, 2, 0, 2, 3]),
}

/** Each shape's mesh, made once: a pool keeps the same arrays from one update to the next. */
export const PARTICLE_MESHES: Record<ParticleMeshShape, ParticleMesh> = {
  cube: CUBE,
  shard: SHARD,
  gem: GEM,
  leaf: LEAF,
}
