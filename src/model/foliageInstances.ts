import { bytesFromBase64, bytesToBase64 } from '@shared/base64'
import { cachedOn } from '@/engines/core/cachedOn'
import type { PackedReliefChunk } from './world'
import type { FoliageInstances } from './foliage'

/**
 * A foliage type's instances as the level holds them: one chunk per `FOLIAGE_CELL` metres square
 * of ground, its payload the base64 of `FOLIAGE_STRIDE` float32 per instance. A stroke decodes the
 * cells it touches, edits them, and writes back only those: the other chunks keep their identity,
 * so the undo history, the renderer and the save see what changed by reference.
 */

/** Metres a cell spans: ADS's grass cell, a few thousand instances at the densest. */
export const FOLIAGE_CELL = 32

/** x y z, rotation x y z (radians, XYZ), scale x y z, z offset, volume tag (0 = painted). */
export const FOLIAGE_STRIDE = 11
export const F = { x: 0, y: 1, z: 2, rx: 3, ry: 4, rz: 5, sx: 6, sy: 7, sz: 8, offset: 9, tag: 10 }

export type FoliageInstance = {
  x: number
  y: number
  z: number
  rx: number
  ry: number
  rz: number
  /** The settings' X, Z (height) and Y scales (Z up), in the editor's x, y, z. */
  sx: number
  sy: number
  sz: number
  /** The Z offset it was placed with, along its own up: the ground is that far below. */
  offset: number
  /** The procedural volume that placed it (its `tag`), or 0 when painted. */
  tag: number
}

/** Where one instance sits: its cell and its slot there, valid until that cell changes. */
export type InstanceRef = { column: number; row: number; index: number }

const cellOf = (value: number): number => Math.floor(value / FOLIAGE_CELL)
export const cellKey = (column: number, row: number): string => `${column},${row}`
export const refKey = (ref: InstanceRef): string => `${ref.column},${ref.row},${ref.index}`

export function parseRefKey(key: string): InstanceRef | null {
  const [column, row, index] = key.split(',').map(Number)
  if (![column, row, index].every(Number.isInteger)) return null
  return { column: column ?? 0, row: row ?? 0, index: index ?? 0 }
}

const decoded = new WeakMap<PackedReliefChunk, Float32Array>()

/** A chunk's floats, decoded once per chunk object. Never written: edits copy first. */
export function cellFloats(chunk: PackedReliefChunk): Float32Array {
  return cachedOn(decoded, chunk, () => {
    const bytes = chunk.payload === '' ? new Uint8Array(0) : bytesFromBase64(chunk.payload)
    const count = Math.floor(bytes.byteLength / 4 / FOLIAGE_STRIDE) * FOLIAGE_STRIDE
    // Copied into its own buffer: the decoded bytes need not be 4-byte aligned.
    const floats = new Float32Array(count)
    new Uint8Array(floats.buffer).set(bytes.subarray(0, count * 4))
    return floats
  })
}

/** How many instances a chunk holds. */
export const cellCount = (chunk: PackedReliefChunk): number =>
  cellFloats(chunk).length / FOLIAGE_STRIDE

/** A chunk's instances as a list of their own, which the caller may change. */
function readCell(chunk: PackedReliefChunk | undefined): FoliageInstance[] {
  if (!chunk) return []
  const floats = cellFloats(chunk)
  return Array.from({ length: cellCount(chunk) }, (_, index) => readInstance(floats, index))
}

export function packCell(column: number, row: number, floats: Float32Array): PackedReliefChunk {
  const chunk = {
    column,
    row,
    payload: floats.length
      ? bytesToBase64(new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength))
      : '',
  }
  decoded.set(chunk, floats)
  return chunk
}

/** How many instances a set holds, without decoding: base64 is 4 characters per 3 bytes. */
export function instanceCount(instances: FoliageInstances): number {
  let bytes = 0
  for (const chunk of instances.chunks) {
    const length = chunk.payload.length
    const padding = chunk.payload.endsWith('==') ? 2 : chunk.payload.endsWith('=') ? 1 : 0
    bytes += (length / 4) * 3 - padding
  }
  return Math.round(bytes / 4 / FOLIAGE_STRIDE)
}

export function readInstance(floats: Float32Array, index: number): FoliageInstance {
  const at = index * FOLIAGE_STRIDE
  return {
    x: floats[at] ?? 0,
    y: floats[at + F.y] ?? 0,
    z: floats[at + F.z] ?? 0,
    rx: floats[at + F.rx] ?? 0,
    ry: floats[at + F.ry] ?? 0,
    rz: floats[at + F.rz] ?? 0,
    sx: floats[at + F.sx] ?? 1,
    sy: floats[at + F.sy] ?? 1,
    sz: floats[at + F.sz] ?? 1,
    offset: floats[at + F.offset] ?? 0,
    tag: floats[at + F.tag] ?? 0,
  }
}

function writeInstance(floats: Float32Array, index: number, instance: FoliageInstance): void {
  const at = index * FOLIAGE_STRIDE
  floats[at] = instance.x
  floats[at + F.y] = instance.y
  floats[at + F.z] = instance.z
  floats[at + F.rx] = instance.rx
  floats[at + F.ry] = instance.ry
  floats[at + F.rz] = instance.rz
  floats[at + F.sx] = instance.sx
  floats[at + F.sy] = instance.sy
  floats[at + F.sz] = instance.sz
  floats[at + F.offset] = instance.offset
  floats[at + F.tag] = instance.tag
}

type Disc = { x: number; z: number; radius: number }

/**
 * A working copy of a type's cells for one edit: reads go to the level's chunks, writes to fresh
 * arrays, and `chunks()` hands back the level's list with only the written cells replaced.
 */
export function createCellEdit(instances: FoliageInstances) {
  const held = new Map<string, PackedReliefChunk>()
  for (const chunk of instances.chunks) held.set(cellKey(chunk.column, chunk.row), chunk)
  /** Cells written in this edit: the whole list of their instances, as plain objects. */
  const written = new Map<string, { column: number; row: number; items: FoliageInstance[] }>()
  /** Where `replace` carried an instance out of its cell, by the key of the slot it left. */
  const forward = new Map<string, InstanceRef>()
  /**
   * Cells read and not written, decoded once: a brush asks the same cells again for every spot
   * it tries, and the gizmo for every selected instance.
   */
  const decoded = new Map<string, readonly FoliageInstance[]>()

  const read = (column: number, row: number): readonly FoliageInstance[] => {
    const key = cellKey(column, row)
    const known = written.get(key)?.items ?? decoded.get(key)
    if (known) return known
    const items = readCell(held.get(key))
    decoded.set(key, items)
    return items
  }

  const itemsOf = (column: number, row: number): FoliageInstance[] => {
    const key = cellKey(column, row)
    const known = written.get(key)
    if (known) return known.items
    // A list of its own: what `read` handed out before the first write stays as it was.
    const items = [...read(column, row)]
    decoded.delete(key)
    written.set(key, { column, row, items })
    return items
  }

  /** The cells a disc touches, as column/row pairs. */
  const cellsOf = (disc: Disc): { column: number; row: number }[] => {
    const out: { column: number; row: number }[] = []
    for (let row = cellOf(disc.z - disc.radius); row <= cellOf(disc.z + disc.radius); row++)
      for (
        let column = cellOf(disc.x - disc.radius);
        column <= cellOf(disc.x + disc.radius);
        column++
      )
        out.push({ column, row })
    return out
  }

  return {
    /** Every instance in the disc (on the ground plane), with where it is. */
    inside(disc: Disc): { ref: InstanceRef; instance: FoliageInstance }[] {
      const out: { ref: InstanceRef; instance: FoliageInstance }[] = []
      const reach = disc.radius * disc.radius
      for (const { column, row } of cellsOf(disc)) {
        read(column, row).forEach((instance, index) => {
          const dx = instance.x - disc.x
          const dz = instance.z - disc.z
          if (dx * dx + dz * dz <= reach) out.push({ ref: { column, row, index }, instance })
        })
      }
      return out
    },
    /** Whether an instance stands within `radius` of (x, z). */
    anyWithin(x: number, z: number, radius: number): boolean {
      const reach = radius * radius
      for (const { column, row } of cellsOf({ x, z, radius }))
        for (const instance of read(column, row)) {
          const dx = instance.x - x
          const dz = instance.z - z
          if (dx * dx + dz * dz < reach) return true
        }
      return false
    },
    get(ref: InstanceRef): FoliageInstance | undefined {
      return read(ref.column, ref.row)[ref.index]
    },
    /** Every instance of every cell, with where it is. */
    all(): { ref: InstanceRef; instance: FoliageInstance }[] {
      const cells = new Map<string, { column: number; row: number }>([...held, ...written])
      const out: { ref: InstanceRef; instance: FoliageInstance }[] = []
      for (const { column, row } of cells.values())
        read(column, row).forEach((instance, index) => {
          if (instance !== REMOVED) out.push({ ref: { column, row, index }, instance })
        })
      return out
    },
    /** Where the instances a procedural volume placed stand, by its tag. */
    tagged(tag: number): InstanceRef[] {
      return this.all().flatMap(({ ref, instance }) => (instance.tag === tag ? [ref] : []))
    },
    add(instance: FoliageInstance): InstanceRef {
      const column = cellOf(instance.x)
      const row = cellOf(instance.z)
      const items = itemsOf(column, row)
      items.push(instance)
      return { column, row, index: items.length - 1 }
    },
    /** Rewrites one instance in place; one that leaves its cell moves to the new one. */
    replace(ref: InstanceRef, instance: FoliageInstance): InstanceRef {
      const column = cellOf(instance.x)
      const row = cellOf(instance.z)
      if (column === ref.column && row === ref.row) {
        itemsOf(column, row)[ref.index] = instance
        return ref
      }
      // Marked rather than spliced: the other refs of this edit keep their slots.
      itemsOf(ref.column, ref.row)[ref.index] = REMOVED
      const moved = this.add(instance)
      forward.set(refKey(ref), moved)
      return moved
    },
    /** Takes instances out; refs into the same cells are spent by it, so call it once, last. */
    remove(refs: readonly InstanceRef[]): void {
      for (const ref of refs) {
        const items = itemsOf(ref.column, ref.row)
        if (ref.index < items.length) items[ref.index] = REMOVED
      }
    },
    /** The level's chunks with the written cells replaced; an emptied cell is dropped. */
    chunks(): PackedReliefChunk[] {
      const out: PackedReliefChunk[] = []
      for (const [key, chunk] of held) if (!written.has(key)) out.push(chunk)
      for (const { column, row, items } of written.values()) {
        const kept = items.filter(item => item !== REMOVED)
        if (!kept.length) continue
        const floats = new Float32Array(kept.length * FOLIAGE_STRIDE)
        kept.forEach((item, index) => writeInstance(floats, index, item))
        out.push(packCell(column, row, floats))
      }
      return out
    },
    /**
     * Where refs of this edit stand in what `chunks()` hands back: one `replace` carried to another
     * cell follows it there, a removed one is dropped, and the removed slots before the rest go.
     */
    packed(refs: readonly InstanceRef[]): InstanceRef[] {
      const slots = new Map<string, number[]>()
      return refs.flatMap(start => {
        let ref = start
        for (let next = forward.get(refKey(ref)); next; next = forward.get(refKey(ref))) ref = next
        const key = cellKey(ref.column, ref.row)
        const cell = written.get(key)
        if (!cell) return [ref]
        let slot = slots.get(key)
        if (!slot) {
          slot = []
          let kept = 0
          for (const item of cell.items) {
            slot.push(item === REMOVED ? -1 : kept)
            if (item !== REMOVED) kept += 1
          }
          slots.set(key, slot)
        }
        const index = slot[ref.index] ?? -1
        return index < 0 ? [] : [{ ...ref, index }]
      })
    },
    /** Whether anything was written. */
    changed(): boolean {
      return written.size > 0
    },
  }
}

export type CellEdit = ReturnType<typeof createCellEdit>

/** A removed slot: kept in place until `chunks()` so refs taken earlier stay right. */
const REMOVED: FoliageInstance = Object.freeze({
  x: NaN,
  y: NaN,
  z: NaN,
  rx: 0,
  ry: 0,
  rz: 0,
  sx: 0,
  sy: 0,
  sz: 0,
  offset: 0,
  tag: -1,
})

export const isRemoved = (instance: FoliageInstance): boolean => instance === REMOVED

/** Every instance of a set, read straight from its chunks (the renderer and the counts). */
export function eachInstance(
  instances: FoliageInstances,
  visit: (instance: FoliageInstance, ref: InstanceRef) => void,
): void {
  for (const chunk of instances.chunks) {
    const floats = cellFloats(chunk)
    const count = cellCount(chunk)
    for (let index = 0; index < count; index++)
      visit(readInstance(floats, index), { column: chunk.column, row: chunk.row, index })
  }
}
