import { bytesFromBase64 } from '@shared/base64'
import { isPlainRecord } from '@shared/guards'
import { basename } from '@/vfs/types'

/**
 * A glTF file as a container: a `.glb`, chunks of JSON and binary, or a `.gltf`, the JSON alone, and
 * where each of its buffers keeps its bytes. What the JSON says, and what the binary holds, is for
 * its readers (`animation/motionGlb.ts`, a model's source edits, its images: `gltfImages.ts`).
 */

const GLB_MAGIC = 0x46546c67
const JSON_CHUNK = 0x4e4f534a
const BIN_CHUNK = 0x004e4942

export const GLTF_FILE = /\.(glb|gltf)$/i

export const isGltfPath = (path: string): boolean => GLTF_FILE.test(path)

/** The objects of a glTF list (`nodes`, `meshes`…), what is no object left out. */
export const jsonRecords = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isPlainRecord) : []

/** A glTF object, or an empty one for what is none. */
export const jsonRecord = (value: unknown): Record<string, unknown> =>
  isPlainRecord(value) ? value : {}

/** A glTF file's name without its extension: `Car` for `Models/Car.glb`. */
export const gltfName = (path: string): string => basename(path).replace(GLTF_FILE, '')

/** Why a file is refused, in words an agent and the log can act on. */
export class GltfFileError extends Error {}

const isGlb = (bytes: Uint8Array): boolean =>
  bytes.byteLength >= 12 &&
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true) === GLB_MAGIC

const pad4 = (length: number) => (length + 3) & ~3

/** A chunk of a `.glb` as stored: its type, and its bytes, the padding they carry included. */
type GlbChunk = { type: number; data: Uint8Array }

/**
 * A chunk to write: its bytes in pieces laid one after the other, so that an image put between
 * the bytes around it costs one copy of the file, the one into the file itself.
 */
type ChunkPieces = { type: number; pieces: readonly Uint8Array[] }

/** The chunks of a `.glb`, in their order, each a view on its bytes. */
function glbChunks(bytes: Uint8Array): GlbChunk[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const length = Math.min(view.getUint32(8, true), bytes.byteLength)
  const chunks: GlbChunk[] = []
  for (let at = 12; at + 8 <= length;) {
    const size = view.getUint32(at, true)
    chunks.push({ type: view.getUint32(at + 4, true), data: bytes.subarray(at + 8, at + 8 + size) })
    at += 8 + size
  }
  return chunks
}

/** A `.glb` of these chunks, each padded to four as the format asks: JSON with spaces, the rest with zeros. */
function glbOfChunks(chunks: readonly ChunkPieces[]): Uint8Array {
  const lengths = chunks.map(({ pieces }) =>
    pad4(pieces.reduce((sum, piece) => sum + piece.byteLength, 0)),
  )
  const total = 12 + lengths.reduce((sum, length) => sum + 8 + length, 0)
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint32(0, GLB_MAGIC, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, total, true)
  let at = 12
  chunks.forEach(({ type, pieces }, rank) => {
    const length = lengths[rank] ?? 0
    view.setUint32(at, length, true)
    view.setUint32(at + 4, type, true)
    let into = at + 8
    for (const piece of pieces) {
      out.set(piece, into)
      into += piece.byteLength
    }
    if (type === JSON_CHUNK) out.fill(0x20, into, at + 8 + length)
    at += 8 + length
  })
  return out
}

/** A JSON chunk of `json`. */
const jsonChunk = (json: unknown): ChunkPieces => ({
  type: JSON_CHUNK,
  pieces: [new TextEncoder().encode(JSON.stringify(json))],
})

/** A glTF file opened as it is stored: its JSON, and the chunks of a `.glb` or a `.gltf`'s text. */
export type GltfFile =
  | { json: Record<string, unknown>; chunks: GlbChunk[]; text: null }
  | { json: Record<string, unknown>; chunks: null; text: string }

const BOM = '﻿'

/** A JSON object, refused by name when it is not one. */
function parseJson(text: string): Record<string, unknown> {
  let json: unknown
  try {
    json = JSON.parse(text.startsWith(BOM) ? text.slice(BOM.length) : text)
  } catch {
    throw new GltfFileError('the file is not glTF: its JSON does not read')
  }
  if (!isPlainRecord(json))
    throw new GltfFileError('the file is not glTF: its JSON is not an object')
  return json
}

/** A `.glb` or a `.gltf` opened, as it is stored — a `.gltf`'s text with its byte order mark. */
export function openGltf(bytes: Uint8Array): GltfFile {
  if (!isGlb(bytes)) {
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
    return { json: parseJson(text), chunks: null, text }
  }
  const chunks = glbChunks(bytes)
  const json = chunks.find(chunk => chunk.type === JSON_CHUNK)
  if (!json) throw new GltfFileError('the file has no glTF JSON chunk')
  return { json: parseJson(new TextDecoder().decode(json.data)), chunks, text: null }
}

/** The media type a data address says, `image/png`; null when it says none. */
export const dataMime = (uri: string): string | null => /^data:([^;,]+)/.exec(uri)?.[1] ?? null

/** Where an address points: a data address, or a file beside the glTF. */
export type UriPlace = { kind: 'data'; uri: string } | { kind: 'file'; uri: string }

/** An address: a data address, or a file beside the glTF as its project path reads after it. */
export function uriPlace(uri: string): UriPlace {
  if (uri.startsWith('data:')) return { kind: 'data', uri }
  try {
    return { kind: 'file', uri: decodeURIComponent(uri) }
  } catch {
    // Not encoded at all: `100%.png`.
    return { kind: 'file', uri }
  }
}

/** A data address whose bytes are written in base64: the only kind a glTF reader decodes. */
export const isBase64Data = (uri: string): boolean => /^data:[^,]*;base64,/.test(uri)

/** The bytes of a data address in base64; refused for another. */
export function bytesOfData(uri: string): Uint8Array<ArrayBuffer> {
  if (!isBase64Data(uri))
    throw new GltfFileError('a data address that is not in base64 cannot be read')
  try {
    return bytesFromBase64(uri)
  } catch {
    throw new GltfFileError('a data address does not read as base64')
  }
}

/** Where a buffer's bytes are: a `.glb`'s binary chunk, or an address. */
type BufferPlace = { kind: 'chunk' } | UriPlace

/** Where buffer `index` keeps its bytes; null for one that names no place. */
export function bufferPlace(file: GltfFile, index: number): BufferPlace | null {
  const buffers = file.json.buffers
  const buffer: unknown = Array.isArray(buffers) ? buffers[index] : undefined
  const uri = isPlainRecord(buffer) ? buffer.uri : undefined
  if (typeof uri === 'string') return uriPlace(uri)
  // A `.glb`'s binary chunk is its first buffer, the one that names no address — or none at all.
  return file.chunks && index === 0 ? { kind: 'chunk' } : null
}

/** The buffers a file holds, by opening: a data address is decoded once, whatever reads it. */
const heldBuffers = new WeakMap<GltfFile, Map<number, Uint8Array | null>>()

/**
 * The bytes a buffer holds in the file itself — its binary chunk or its data address —; null for
 * one kept in a file beside it, or nowhere. Refused for a data address that does not read.
 */
export function heldBuffer(file: GltfFile, index: number): Uint8Array | null {
  const held = heldBuffers.get(file) ?? new Map<number, Uint8Array | null>()
  heldBuffers.set(file, held)
  const known = held.get(index)
  if (known !== undefined) return known
  const place = bufferPlace(file, index)
  const bytes =
    place?.kind === 'data'
      ? bytesOfData(place.uri)
      : place?.kind === 'chunk'
        ? (file.chunks?.find(chunk => chunk.type === BIN_CHUNK)?.data ?? null)
        : null
  held.set(index, bytes)
  return bytes
}

/**
 * A `.glb` or a self-contained `.gltf` opened: its JSON, read as the caller says, and the binary its
 * first buffer holds; a `.gltf` naming another file for it is refused.
 */
export function parseContainer<J = Record<string, unknown>>(
  bytes: Uint8Array,
): { json: J; bin: Uint8Array | null } {
  const file = openGltf(bytes)
  // `as`: what the JSON holds is the caller's to say, as `JSON.parse` lets it say.
  const json = file.json as J
  if (bufferPlace(file, 0)?.kind === 'file')
    throw new GltfFileError('the glTF reads its buffer from another file: save it as a single .glb')
  return { json, bin: heldBuffer(file, 0) }
}

/** A `.glb` of this JSON and these binary pieces, laid end to end in one binary chunk. */
export const glb = (json: unknown, pieces: readonly Uint8Array[]): Uint8Array =>
  glbOfChunks([jsonChunk(json), { type: BIN_CHUNK, pieces }])

/**
 * A `.gltf`'s JSON written as text, laid out as the file was: indented as its first member is (two
 * spaces, four, a tab) or on one line, its line endings (`\r\n`, `\n`) and its byte order mark
 * kept, ending on a new line when it did.
 */
function gltfText(json: unknown, before: string): string {
  const bom = before.startsWith(BOM) ? BOM : ''
  const indent = /^﻿?\s*\{\s*?\n([ \t]+)/.exec(before)?.[1]
  const newline = before.includes('\r\n') ? '\r\n' : '\n'
  // A new line inside a string is escaped (`\n`): each one left is the layout's.
  const body = JSON.stringify(json, null, indent).replaceAll('\n', newline)
  return `${bom}${body}${/\r?\n$/.test(before) ? newline : ''}`
}

/**
 * `file` holding `json` — null keeps the file's own, byte for byte —, and `bin`, in pieces, in a
 * `.glb`'s binary chunk when given: a `.gltf`'s text keeps its layout, a `.glb`'s other chunks theirs.
 */
export function rewritten(
  file: GltfFile,
  json: unknown,
  bin: readonly Uint8Array[] | null = null,
): Uint8Array {
  if (!file.chunks)
    return new TextEncoder().encode(json === null ? file.text : gltfText(json, file.text))
  return glbOfChunks(
    file.chunks.map(one => {
      if (one.type === JSON_CHUNK && json !== null) return jsonChunk(json)
      if (one.type === BIN_CHUNK && bin) return { type: one.type, pieces: bin }
      return { type: one.type, pieces: [one.data] }
    }),
  )
}

/**
 * The file with its JSON changed, every byte of its buffer kept. A `.gltf`'s stands in its text or
 * another file: no need to decode it to write it back.
 */
export function withGltfJson(
  bytes: Uint8Array,
  change: (json: Record<string, unknown>) => unknown,
): Uint8Array {
  const file = openGltf(bytes)
  return rewritten(file, change(file.json))
}
