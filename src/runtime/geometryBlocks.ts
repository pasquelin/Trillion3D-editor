import type { Geometry } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'

/**
 * Geometry held in memory, as Blender holds mesh data: what a mesh actor draws in place of its
 * shape (`geometry`). A block never changes once held — a split or a sculpt stroke holds new ones —,
 * so undoing is an actor naming its old block again. glTF nodes drawing one mesh name one block.
 * Each block belongs to the document that read it (`owner`), and goes with it.
 */

export type GeometryBlock = {
  /** Three numbers a vertex. */
  positions: Float32Array
  normals: Float32Array | null
  /** Two numbers a vertex: the file's first texture coordinates. */
  uvs: Float32Array | null
  /** Three a triangle; null draws the vertices in order. */
  indices: Uint32Array | null
  /** Four a vertex, a skinned mesh's: the bones it follows, by their rank in its skin's joints. */
  joints: Uint16Array | null
  /** Four a vertex beside `joints`: how far it follows each of them. */
  weights: Float32Array | null
}

const blocks = new Map<string, { owner: string; block: GeometryBlock }>()
let held = 0

/** `block` held for the document `owner`, under the id an actor names it by. */
export function holdGeometry(owner: string, block: GeometryBlock): string {
  const id = `geometry-${++held}`
  blocks.set(id, { owner, block })
  return id
}

/** The block `id` names; null once its document is gone. */
export const heldGeometry = (id: string): GeometryBlock | null => blocks.get(id)?.block ?? null

/** Lets go of every block the document `owner` held; of every block, as a project goes, without. */
export function releaseGeometry(owner?: string): void {
  for (const [id, entry] of blocks)
    if (owner === undefined || entry.owner === owner) blocks.delete(id)
}

/** The blocks the document `from` held, held for `to`: the same document, its file moved. */
export function renameGeometryOwner(from: string, to: string): void {
  for (const entry of blocks.values()) if (entry.owner === from) entry.owner = to
}

/** An engine geometry's numbers, as a block the writer lays into the file. */
export function blockOf(geometry: Geometry): GeometryBlock {
  const read = (name: string): Float32Array | null => {
    const attribute = geometry.attributes[name]
    if (!attribute) return null
    const values = new Float32Array(attribute.count * attribute.itemSize)
    for (let at = 0; at < attribute.count; at++)
      for (let part = 0; part < attribute.itemSize; part++)
        values[at * attribute.itemSize + part] = attribute.getComponent(at, part)
    return values
  }
  const index = geometry.index
  return {
    positions: read('position') ?? new Float32Array(),
    normals: read('normal'),
    uvs: read('uv'),
    indices: index
      ? Uint32Array.from({ length: index.count }, (_, at) => index.getComponent(at, 0))
      : null,
    // A shape made in the editor: no bone bends it.
    joints: null,
    weights: null,
  }
}

const digests = new WeakMap<GeometryBlock, string>()

/**
 * A block's content as a short text — its vertices, normals, coordinates and indices, hashed in
 * 64 bits (two 32-bit accumulators over the 32-bit words, one pass) once per block, which never
 * changes once held: the same text for the same geometry in any session, which a held block's id
 * is not. A few ms for a million vertices.
 */
export function blockDigest(block: GeometryBlock): string {
  const known = digests.get(block)
  if (known !== undefined) return known
  let low = 0x811c9dc5
  let high = 0x9e3779b9
  const sums: number[] = []
  for (const part of [block.positions, block.normals, block.uvs, block.indices]) {
    sums.push(part?.length ?? -1)
    if (!part) continue
    const words = new Uint32Array(part.buffer, part.byteOffset, part.byteLength >> 2)
    for (let at = 0; at < words.length; at++) {
      const word = words[at] ?? 0
      low = Math.imul(low ^ word, 0x01000193)
      high = Math.imul(high ^ word, 0x85ebca6b)
      // Folded: a flipped sign bit (a reflection) would otherwise stay in the top bit alone.
      low ^= low >>> 15
      high ^= high >>> 15
    }
  }
  const hex = (half: number) => (half >>> 0).toString(16).padStart(8, '0')
  const text = `${hex(high)}${hex(low)}.${sums.join('.')}`
  digests.set(block, text)
  return text
}

/** The box around a block's vertices: its least and its greatest corner. */
export function geometryBounds({ positions }: GeometryBlock): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let at = 0; at < positions.length; at += 3)
    for (let axis = 0; axis < 3; axis++) {
      const value = positions[at + axis] ?? 0
      min[axis] = Math.min(min[axis] ?? value, value)
      max[axis] = Math.max(max[axis] ?? value, value)
    }
  return positions.length ? { min, max } : { min: [0, 0, 0], max: [0, 0, 0] }
}

/** The box around a block as a mesh's size reads it: what its shape and its collider stand for. */
export function boxSizeOf(block: GeometryBlock): Record<string, number> {
  const { min, max } = geometryBounds(block)
  const extent = (axis: number) =>
    Math.round(Math.max((max[axis] ?? 0) - (min[axis] ?? 0), 0.001) * 1e6) / 1e6
  return { width: extent(0), height: extent(1), depth: extent(2) }
}

/**
 * A block as the engine draws it: normals made from its faces when the file gave none. Each
 * geometry owns copies of the block's numbers: a session failed on two geometries sharing one
 * array (`HELD_PAGE_RELEASED`, `ecarts-moteur.md`), kept until the viewport shows the engine's fix
 * (406f40a31a) holds.
 */
export function engineGeometry(engine: Engine, block: GeometryBlock): Geometry {
  const attribute = (values: Float32Array | Uint16Array | Uint32Array, size: number) =>
    new engine.BufferAttribute(values.slice(), size)
  const geometry = engine.geometry.createBuffer({
    position: attribute(block.positions, 3),
    ...(block.normals ? { normal: attribute(block.normals, 3) } : {}),
    ...(block.uvs ? { uv: attribute(block.uvs, 2) } : {}),
    ...(block.indices ? { index: attribute(block.indices, 1) } : {}),
    ...(block.joints && block.weights
      ? { skinIndex: attribute(block.joints, 4), skinWeight: attribute(block.weights, 4) }
      : {}),
  })
  if (!block.normals) geometry.computeVertexNormals()
  return geometry
}
