import { cachedOn } from '@/engines/core/cachedOn'
import { jsonRecords } from './gltfContainer'

/**
 * A glTF accessor read out of the file's binary: floats or integers, packed or strided, normalized
 * integers brought back to their share (`KHR_mesh_quantization`'s positions and texture
 * coordinates). Sparse accessors and data in another buffer than the binary are not read.
 */

type Json = Record<string, unknown>

/** A file's accessors and buffer views, listed once: a model reads thousands of accessors. */
const listed = new WeakMap<Json, { accessors: Json[]; views: Json[] }>()
const listsOf = (json: Json) =>
  cachedOn(listed, json, () => ({
    accessors: jsonRecords(json.accessors),
    views: jsonRecords(json.bufferViews),
  }))

/** Packed numbers of component type `type` seen in place (glTF's binary is little-endian, as the
 *  platforms the editor runs on). */
function packedView(type: number, buffer: ArrayBufferLike, start: number, length: number) {
  if (type === 5126) return new Float32Array(buffer, start, length)
  if (type === 5125) return new Uint32Array(buffer, start, length)
  if (type === 5123) return new Uint16Array(buffer, start, length)
  if (type === 5122) return new Int16Array(buffer, start, length)
  if (type === 5121) return new Uint8Array(buffer, start, length)
  return new Int8Array(buffer, start, length)
}

// A skin's inverse bind matrices are MAT4 of floats: no column padding to step over.
const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }
const BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }
/** What a normalized integer is divided by to read as a share. */
const NORMAL_RANGE: Record<number, number> = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }

/** An accessor's values in a row, `size` to an element. */
export type AccessorValues = { values: Float32Array; size: number }

/** Accessor `index` of `json`, its numbers in `bin`; null when it cannot be read. */
function readInto<T extends Float32Array | Uint32Array>(
  json: Json,
  bin: Uint8Array,
  index: number,
  make: (length: number) => T,
): { values: T; size: number } | null {
  const { accessors, views } = listsOf(json)
  const accessor = accessors[index]
  if (!accessor || accessor.sparse !== undefined) return null
  const view = views[Number(accessor.bufferView)]
  if (!view || (view.buffer ?? 0) !== 0) return null
  const size = SIZES[String(accessor.type)]
  const type = Number(accessor.componentType)
  const bytes = BYTES[type]
  if (!size || !bytes) return null
  const stride = Number(view.byteStride ?? 0) || size * bytes
  const start = bin.byteOffset + Number(view.byteOffset ?? 0) + Number(accessor.byteOffset ?? 0)
  const count = Number(accessor.count ?? 0)
  if (start + (count - 1) * stride + size * bytes > bin.byteOffset + bin.byteLength) return null
  const range = accessor.normalized === true ? (NORMAL_RANGE[type] ?? 1) : 1
  const values = make(count * size)
  // Packed and aligned, as most files lay them: copied at once rather than read one by one.
  if (stride === size * bytes && range === 1 && start % bytes === 0) {
    values.set(packedView(type, bin.buffer, start, count * size))
    return { values, size }
  }
  const data = new DataView(bin.buffer, start)
  const read = (at: number): number => {
    if (type === 5126) return data.getFloat32(at, true)
    if (type === 5125) return data.getUint32(at, true)
    if (type === 5123) return data.getUint16(at, true)
    if (type === 5122) return data.getInt16(at, true)
    if (type === 5121) return data.getUint8(at)
    return data.getInt8(at)
  }
  for (let row = 0; row < count; row++)
    for (let part = 0; part < size; part++)
      values[row * size + part] = read(row * stride + part * bytes) / range
  return { values, size }
}

/** Accessor `index` as floats: a position, a normal, a texture coordinate. */
export const readFloats = (json: Json, bin: Uint8Array, index: number): AccessorValues | null =>
  readInto(json, bin, index, length => new Float32Array(length))

/** Accessor `index` as whole numbers: a primitive's indices. */
export const readIndices = (json: Json, bin: Uint8Array, index: number): Uint32Array | null =>
  readInto(json, bin, index, length => new Uint32Array(length))?.values ?? null
