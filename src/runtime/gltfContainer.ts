/**
 * A glTF file as a container: a `.glb`, chunks of JSON and binary, or a `.gltf`, the JSON alone. What
 * the JSON says, and what the binary holds, is for its readers (`animation/motionGlb.ts`, a model's
 * source edits).
 */

const GLB_MAGIC = 0x46546c67
const JSON_CHUNK = 0x4e4f534a
const BIN_CHUNK = 0x004e4942

export const GLTF_FILE = /\.(glb|gltf)$/i

export const isGltfPath = (path: string): boolean => GLTF_FILE.test(path)

/** Why a file is refused, in words an agent and the log can act on. */
class GltfFileError extends Error {}

const isGlb = (bytes: Uint8Array) =>
  bytes.byteLength >= 12 &&
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true) === GLB_MAGIC

const pad4 = (length: number) => (length + 3) & ~3

/**
 * A `.glb` or a self-contained `.gltf` opened: its JSON, read as the caller says, and the binary its
 * buffer holds. `bufferMayBeElsewhere`: a `.gltf` naming another file for it is no refusal.
 */
export function parseContainer<J = Record<string, unknown>>(
  bytes: Uint8Array,
  bufferMayBeElsewhere = false,
): { json: J; bin: Uint8Array | null } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (isGlb(bytes)) {
    const length = Math.min(view.getUint32(8, true), bytes.byteLength)
    let at = 12
    let json: J | null = null
    let bin: Uint8Array | null = null
    while (at + 8 <= length) {
      const size = view.getUint32(at, true)
      const kind = view.getUint32(at + 4, true)
      const chunk = bytes.subarray(at + 8, at + 8 + size)
      if (kind === JSON_CHUNK) json = JSON.parse(new TextDecoder().decode(chunk))
      else if (kind === BIN_CHUNK) bin = chunk
      at += 8 + size
    }
    if (!json) throw new GltfFileError('the file has no glTF JSON chunk')
    return { json, bin }
  }
  // A `.gltf`: its one buffer may ride along as a data URI.
  const json = JSON.parse(new TextDecoder().decode(bytes))
  const uri: unknown = json.buffers?.[0]?.uri
  if (typeof uri !== 'string') return { json, bin: null }
  const match = /^data:[^;]*;base64,(.*)$/.exec(uri)
  if (!match?.[1] && bufferMayBeElsewhere) return { json, bin: null }
  if (!match?.[1])
    throw new GltfFileError('the glTF reads its buffer from another file: save it as a single .glb')
  const raw = atob(match[1])
  return { json, bin: Uint8Array.from(raw, char => char.charCodeAt(0)) }
}

/** A `.glb` of this JSON and these binary chunks, `binLength` bytes in all. */
export function glb(json: unknown, chunks: readonly Uint8Array[], binLength: number): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json))
  const textPadded = pad4(text.byteLength)
  const binPadded = pad4(binLength)
  const total = 12 + 8 + textPadded + 8 + binPadded
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint32(0, GLB_MAGIC, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, total, true)
  view.setUint32(12, textPadded, true)
  view.setUint32(16, JSON_CHUNK, true)
  out.set(text, 20)
  // JSON pads with spaces, the binary chunk with zeros.
  out.fill(0x20, 20 + text.byteLength, 20 + textPadded)
  const binAt = 20 + textPadded
  view.setUint32(binAt, binPadded, true)
  view.setUint32(binAt + 4, BIN_CHUNK, true)
  let at = binAt + 8
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out
}

/** `bytes`' kind of file again, holding `json`: a `.glb` keeps its buffer, a `.gltf` is its text. */
export function sameContainer(
  bytes: Uint8Array,
  json: unknown,
  bin: Uint8Array | null,
): Uint8Array {
  if (!isGlb(bytes)) return new TextEncoder().encode(JSON.stringify(json, null, 2))
  const kept = bin ?? new Uint8Array(0)
  return glb(json, [kept], kept.byteLength)
}

/**
 * The file with its JSON changed, every byte of its buffer kept. A `.gltf`'s stands in its text or
 * another file: no need to decode it to write it back.
 */
export function withGltfJson(
  bytes: Uint8Array,
  change: (json: Record<string, unknown>) => unknown,
): Uint8Array {
  if (!isGlb(bytes))
    return sameContainer(bytes, change(JSON.parse(new TextDecoder().decode(bytes))), null)
  const { json, bin } = parseContainer(bytes)
  return sameContainer(bytes, change(json), bin)
}
