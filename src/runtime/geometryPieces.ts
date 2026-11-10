import type { GeometryBlock } from './geometryBlocks'

/**
 * A geometry's loose pieces, as Blender's Separate by loose parts finds them: the runs of triangles
 * touching one another, vertices at one place counting as one — a hard edge's or a seam's split
 * vertices still join.
 */

/** Positions closer than this, in metres, are one place. */
const WELD = 1e-5

/** The triangles of `block` by piece, each piece as the vertex indices of its faces. */
export function piecesOf({ positions, indices }: GeometryBlock): Uint32Array[] {
  const vertices = positions.length / 3
  const faces = indices ?? Uint32Array.from({ length: vertices }, (_, at) => at)
  const root = new Int32Array(vertices).map((_, at) => at)
  const find = (at: number): number => {
    let top = at
    while (root[top] !== top) top = root[top] ?? top
    while (root[at] !== top) [at, root[at]] = [root[at] ?? top, top]
    return top
  }
  const join = (one: number, other: number) => {
    const [a, b] = [find(one), find(other)]
    if (a !== b) root[b] = a
  }
  // Vertices at one place: sorted by their welded coordinates, equal neighbours joined.
  const cell = new Int32Array(vertices * 3).map((_, at) => Math.round((positions[at] ?? 0) / WELD))
  const order = new Uint32Array(vertices).map((_, at) => at)
  const compare = (a: number, b: number) =>
    (cell[a * 3] ?? 0) - (cell[b * 3] ?? 0) ||
    (cell[a * 3 + 1] ?? 0) - (cell[b * 3 + 1] ?? 0) ||
    (cell[a * 3 + 2] ?? 0) - (cell[b * 3 + 2] ?? 0)
  order.sort(compare)
  for (let at = 1; at < vertices; at++) {
    const [before, here] = [order[at - 1] ?? 0, order[at] ?? 0]
    if (compare(before, here) === 0) join(before, here)
  }
  for (let at = 0; at + 2 < faces.length; at += 3) {
    join(faces[at] ?? 0, faces[at + 1] ?? 0)
    join(faces[at] ?? 0, faces[at + 2] ?? 0)
  }
  const pieces = new Map<number, number[]>()
  for (let at = 0; at + 2 < faces.length; at += 3) {
    const key = find(faces[at] ?? 0)
    const piece = pieces.get(key) ?? []
    pieces.set(key, piece)
    piece.push(faces[at] ?? 0, faces[at + 1] ?? 0, faces[at + 2] ?? 0)
  }
  return [...pieces.values()].map(piece => Uint32Array.from(piece))
}

/** The part of `block` that the faces `faces` draw, its vertices numbered anew. */
export function pieceBlock(block: GeometryBlock, faces: Uint32Array): GeometryBlock {
  const renumbered = new Int32Array(block.positions.length / 3).fill(-1)
  const kept: number[] = []
  const indices = faces.map(vertex => {
    if (renumbered[vertex] === -1) {
      renumbered[vertex] = kept.length
      kept.push(vertex)
    }
    return renumbered[vertex] ?? 0
  })
  const take = <T extends Float32Array | Uint16Array>(
    values: T | null,
    size: number,
    make: (length: number) => T,
  ): T | null => {
    if (!values) return null
    const taken = make(kept.length * size)
    kept.forEach((vertex, at) =>
      taken.set(values.subarray(vertex * size, vertex * size + size), at * size),
    )
    return taken
  }
  const floats = (length: number) => new Float32Array(length)
  return {
    positions: take(block.positions, 3, floats) ?? new Float32Array(),
    normals: take(block.normals, 3, floats),
    uvs: take(block.uvs, 2, floats),
    indices,
    // A piece of a skinned mesh follows its bones as it did.
    joints: take(block.joints, 4, length => new Uint16Array(length)),
    weights: take(block.weights, 4, floats),
  }
}
