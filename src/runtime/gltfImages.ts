import { bytesToBase64 } from '@shared/base64'
import { concatBytes } from '@shared/bytes'
import { pictureKindOf } from '@shared/domain/pictureKind'
import { isRecord, messageOf } from '@shared/guards'
import { mimeOfExtension, normalMime } from '@/model/modelImage'
import {
  bufferPlace,
  bytesOfData,
  dataMime,
  heldBuffer,
  isBase64Data,
  rewritten,
  uriPlace,
  type GltfFile,
  type UriPlace,
} from './gltfContainer'

/**
 * The images a glTF file carries, read and written in place: in a buffer view (a `.glb`'s binary
 * chunk, a `.gltf`'s buffer in a data address or in a file beside it), in a data address of their
 * own, or in a file the `.gltf` names. What is written changes the image's bytes and what places
 * the bytes after them (buffer views, buffer lengths), nothing else: every other byte of the file
 * stays as it was, an unknown chunk of a `.glb` included, and a `.gltf`'s text keeps its own
 * layout where only an image's address changes.
 */

/** Why an image cannot be read or written, in words an agent and the log can act on. */
class GltfImageError extends Error {}

type Json = Record<string, unknown>

/** Where an image's bytes are; `none` for an image that names no place the file has, and why. */
export type ImagePlace =
  | { kind: 'view'; view: number; buffer: number; offset: number; length: number }
  | UriPlace
  | { kind: 'none'; reason: string }

type ViewPlace = Extract<ImagePlace, { kind: 'view' }>

export type GltfImage = {
  index: number
  name: string | null
  /** Its kind, as the file says it — `image/png` —, else as its address says. */
  mime: string | null
  place: ImagePlace
  /**
   * The maps of the materials that show it: `baseColor`, `normal`, `clearcoat`…; `via` the
   * texture extension that gives it (`EXT_texture_webp`), null when it is the texture's own source.
   */
  uses: { material: number; name: string | null; slot: string; via: string | null }[]
}

const listOf = (json: Json, key: string): unknown[] => {
  const value = json[key]
  return Array.isArray(value) ? value : []
}

const recordAt = (list: unknown[], at: number): Json | null => {
  const value = list[at]
  return isRecord(value) ? value : null
}

const numberOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null

const stringOf = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/** Where a view, or what an extension of it names, keeps bytes in a buffer. */
type Span = { buffer: number; offset: number; length: number }

const spanOf = (record: Json): Span => ({
  buffer: numberOf(record.buffer) ?? 0,
  offset: numberOf(record.byteOffset) ?? 0,
  length: numberOf(record.byteLength) ?? 0,
})

function imagePlace(file: GltfFile, image: Json, index: number): ImagePlace {
  const viewIndex = numberOf(image.bufferView)
  if (viewIndex !== null) {
    const view = recordAt(listOf(file.json, 'bufferViews'), viewIndex)
    if (!view || numberOf(view.byteLength) === null)
      return {
        kind: 'none',
        reason: `image ${index} points at buffer view ${viewIndex}, which is not there`,
      }
    const span = spanOf(view)
    if (!bufferPlace(file, span.buffer))
      return {
        kind: 'none',
        reason: `image ${index} lies in buffer ${span.buffer}, which names no place for its bytes`,
      }
    return { kind: 'view', view: viewIndex, ...span }
  }
  const uri = stringOf(image.uri)
  return uri === null
    ? { kind: 'none', reason: `image ${index} names neither a buffer view nor a uri` }
    : uriPlace(uri)
}

/** A kind the file says, when it is a picture's: `application/octet-stream` says nothing. */
function pictureMime(said: string | null | undefined): string | null {
  const mime = said ? normalMime(said) : null
  return mime?.startsWith('image/') ? mime : null
}

function declaredMime(image: Json, place: ImagePlace): string | null {
  const said = pictureMime(stringOf(image.mimeType))
  if (said) return said
  if (place.kind === 'data') return pictureMime(dataMime(place.uri))
  const extension = place.kind === 'file' ? /\.[a-z0-9]+$/i.exec(place.uri)?.[0] : undefined
  return extension ? mimeOfExtension(extension) : null
}

/** An image's kind: as the file says it, else as its bytes do, when they were read. */
export const imageMime = (image: GltfImage, bytes: Uint8Array | null): string | null =>
  image.mime ?? (bytes ? pictureKindOf(bytes) : null)

/**
 * The images each texture shows: its own source, and those an extension gives (WebP, KTX2…), by
 * the extension's name — a reader that knows the extension shows that one, any other the source.
 */
export function textureImages(json: Json): { image: number; via: string | null }[][] {
  return listOf(json, 'textures').map(texture => {
    if (!isRecord(texture)) return []
    const own = numberOf(texture.source)
    const extensions = isRecord(texture.extensions) ? Object.entries(texture.extensions) : []
    const given = extensions.flatMap(([via, one]) => {
      const image = isRecord(one) ? numberOf(one.source) : null
      return image === null || image === own ? [] : [{ image, via }]
    })
    return own === null ? given : [{ image: own, via: null }, ...given]
  })
}

/**
 * The maps of a material, wherever they stand — its own, `pbrMetallicRoughness`'s, an extension's
 * — by the key that holds them less its `Texture`: `baseColorTexture` is `baseColor`, with the
 * texture each shows.
 */
function mapsOf(value: unknown, found: { slot: string; texture: number }[] = []) {
  if (!isRecord(value)) return found
  for (const [key, inner] of Object.entries(value)) {
    const texture = isRecord(inner) ? numberOf(inner.index) : null
    if (key.endsWith('Texture') && texture !== null)
      found.push({ slot: key.slice(0, -'Texture'.length), texture })
    else if (isRecord(inner)) mapsOf(inner, found)
  }
  return found
}

/**
 * A map of a material and an image it shows: the texture's own source first, then those an
 * extension gives, by the extension's name (`via`).
 */
type GltfMap = { slot: string; image: number; via: string | null }

export type GltfMaterial = { name: string | null; maps: GltfMap[] }

/** The materials of the file, in its order, each with the images its maps show. */
export function gltfMaterials(file: GltfFile): GltfMaterial[] {
  const shown = textureImages(file.json)
  return listOf(file.json, 'materials').map(material => ({
    name: isRecord(material) ? stringOf(material.name) : null,
    maps: mapsOf(material).flatMap(({ slot, texture }) =>
      (shown[texture] ?? []).map(({ image, via }) => ({ slot, image, via })),
    ),
  }))
}

/**
 * The images the file carries, each with where it is and the maps that show it — `materials`
 * grouped by image, read from the file when the caller has not.
 */
export function gltfImages(
  file: GltfFile,
  materials: readonly GltfMaterial[] = gltfMaterials(file),
): GltfImage[] {
  const uses = new Map<number, GltfImage['uses']>()
  materials.forEach(({ name, maps }, material) => {
    for (const { slot, image, via } of maps)
      uses.set(image, [...(uses.get(image) ?? []), { material, name, slot, via }])
  })
  return listOf(file.json, 'images').map((entry, index) => {
    const image = isRecord(entry) ? entry : {}
    const place = imagePlace(file, image, index)
    const name =
      stringOf(image.name) ?? (place.kind === 'file' ? (place.uri.split('/').pop() ?? null) : null)
    return { index, name, mime: declaredMime(image, place), place, uses: uses.get(index) ?? [] }
  })
}

/** Image `index` of the file, refused by name when it has none. */
export function gltfImage(file: GltfFile, index: number): GltfImage {
  const image = gltfImages(file)[index]
  if (!image) throw new GltfImageError(`the file has no image ${index}`)
  return image
}

/** Why the view's bytes cannot be read out of `buffer`: they run past its end; else null. */
const pastEnd = (buffer: Uint8Array, place: ViewPlace): string | null =>
  place.offset + place.length > buffer.byteLength
    ? `buffer view ${place.view} runs past the end of its buffer`
    : null

/** The image's bytes out of the buffer that holds them, refused when they run past its end. */
function viewBytes(buffer: Uint8Array, place: ViewPlace): Uint8Array {
  const past = pastEnd(buffer, place)
  if (past) throw new GltfImageError(past)
  return buffer.subarray(place.offset, place.offset + place.length)
}

/** The bytes of an image the file holds — in its own data address or a buffer the file keeps. */
export function heldImage(file: GltfFile, place: ImagePlace): Uint8Array | null {
  if (place.kind === 'data') return bytesOfData(place.uri)
  if (place.kind !== 'view') return null
  const buffer = heldBuffer(file, place.buffer)
  return buffer ? viewBytes(buffer, place) : null
}

/**
 * Where a view keeps its bytes: its own offset and length, and — compressed by
 * `EXT_meshopt_compression` and its like — those its extension names, which may be another buffer.
 * Each with the record that says it, which a repack moves.
 */
function spansOf(view: Json): (Span & { at: Json })[] {
  const extensions = isRecord(view.extensions) ? Object.values(view.extensions) : []
  const placing = extensions.filter(
    (one): one is Json => isRecord(one) && numberOf(one.buffer) !== null,
  )
  return [view, ...placing].map(at => ({ ...spanOf(at), at }))
}

/**
 * Each span another view places in the image's buffer — its own or one its extension names —
 * with the index of the view: what a repack moves, and what may not overlap the image.
 */
function otherSpans(json: Json, place: ViewPlace): (Span & { at: Json; view: number })[] {
  return listOf(json, 'bufferViews').flatMap((entry, view) =>
    isRecord(entry)
      ? spansOf(entry)
          .filter(
            span => span.buffer === place.buffer && !(view === place.view && span.at === entry),
          )
          .map(span => ({ ...span, view }))
      : [],
  )
}

/**
 * The buffer holding the image of view `place`, or why it cannot be written back — one rule for
 * what is promised (`unwritable`) and what a save does (`withGltfImage`): its bytes sit in a buffer
 * a `.gltf` keeps in a file beside it, which the `.gltf`'s views place (the two would have to change
 * together, and a write stopped between them would leave its meshes reading the wrong bytes); its
 * buffer does not read; the view runs past it; another image is read from the same view, which
 * would change with it; or another view shares its bytes, which the new ones would cut.
 */
function writableView(
  file: GltfFile,
  place: ViewPlace,
): { buffer: Uint8Array; refusal: null } | { buffer: null; refusal: string } {
  const refused = (refusal: string) => ({ buffer: null, refusal })
  if (bufferPlace(file, place.buffer)?.kind === 'file')
    return refused(
      'it lies in a buffer file beside the .gltf, which its meshes share: save the model as a single .glb to paint it',
    )
  let buffer: Uint8Array | null
  try {
    buffer = heldBuffer(file, place.buffer)
  } catch (error) {
    return refused(messageOf(error))
  }
  if (!buffer) return refused(`buffer ${place.buffer} names no place for its bytes`)
  const past = pastEnd(buffer, place)
  if (past) return refused(past)
  const readers = listOf(file.json, 'images').flatMap((image, at) =>
    isRecord(image) && numberOf(image.bufferView) === place.view ? [at] : [],
  )
  if (readers.length > 1)
    return refused(
      `images ${readers.join(', ')} are all read from buffer view ${place.view}: painting one would change the others`,
    )
  const end = place.offset + place.length
  const shared = otherSpans(file.json, place).find(
    span => span.length > 0 && span.offset < end && span.offset + span.length > place.offset,
  )
  return shared
    ? refused(
        `buffer view ${shared.view} shares bytes with the image's (view ${place.view}): the file cannot be rewritten around it`,
      )
    : { buffer, refusal: null }
}

/**
 * Why an image the file does not keep as a file of its own cannot be written back into it, or
 * null: it names no place; its data address is not in base64, which nothing decodes; or its view
 * cannot be rewritten (`writableView`).
 */
export function unwritable(file: GltfFile, place: ImagePlace): string | null {
  if (place.kind === 'none') return place.reason
  if (place.kind === 'data')
    return isBase64Data(place.uri)
      ? null
      : 'its data address is not in base64, the only kind a glTF reader decodes'
  return place.kind === 'view' ? writableView(file, place).refusal : null
}

/** The entries of `json[key]`, each a copy of its own, one level deep. */
const copied = (json: Json, key: string): unknown[] =>
  listOf(json, key).map(entry => (isRecord(entry) ? { ...entry } : entry))

/**
 * `buffer` with the image of view `place` replaced by `picture`, in pieces — the bytes before the
 * image, the image padded so that everything after it moves by a multiple of four (an accessor's
 * alignment holds), the bytes after it —, and the JSON with what places the bytes after it moved
 * along. Of the same length, nothing moves and the JSON is the file's own: null. Only for a view
 * `writableView` lets be written.
 */
function repacked(
  json: Json,
  buffer: Uint8Array,
  place: ViewPlace,
  picture: Uint8Array,
): { json: Json | null; pieces: Uint8Array[] } {
  const end = place.offset + place.length
  const pad = (((place.length - picture.length) % 4) + 4) % 4
  const delta = picture.length + pad - place.length
  const pieces = [
    buffer.subarray(0, place.offset),
    picture,
    new Uint8Array(pad),
    buffer.subarray(end),
  ]
  if (picture.length === place.length) return { json: null, pieces }
  // Only what changes is copied — the views, extensions and all, which may place bytes too
  // (`spansOf`) —: a `.gltf`'s buffer in a data address may be tens of megabytes.
  const moved = {
    ...json,
    bufferViews: structuredClone(listOf(json, 'bufferViews')),
    buffers: copied(json, 'buffers'),
  }
  if (delta !== 0)
    for (const span of otherSpans(moved, place))
      if (span.offset >= end) span.at.byteOffset = span.offset + delta
  // A picture a few bytes shorter moves nothing, but its view still says its own length.
  const target = recordAt(listOf(moved, 'bufferViews'), place.view)
  if (target) target.byteLength = picture.length
  const entry = recordAt(listOf(moved, 'buffers'), place.buffer)
  if (entry) entry.byteLength = (numberOf(entry.byteLength) ?? 0) + delta
  return { json: moved, pieces }
}

/**
 * The file holding `json` with the address of entry `index` of `list` (an image, a buffer) moved
 * from `before` to the data address `after`. When `json` is null, the file's own, a `.gltf`'s text has
 * that one address replaced where it stands, every other byte kept; else, or when the address is not
 * found once as it was written, or in a `.glb`, whose JSON is a chunk, it is written anew.
 */
function withUri(
  file: GltfFile,
  json: Json | null,
  list: 'images' | 'buffers',
  index: number,
  before: string,
  after: string,
): Uint8Array {
  const quoted = JSON.stringify(before)
  if (!file.chunks && json === null) {
    const at = file.text.indexOf(quoted)
    if (at >= 0 && file.text.indexOf(quoted, at + quoted.length) < 0)
      return new TextEncoder().encode(
        `${file.text.slice(0, at)}${JSON.stringify(after)}${file.text.slice(at + quoted.length)}`,
      )
  }
  const base = json ?? file.json
  const entries = copied(base, list)
  const entry = recordAt(entries, index)
  if (entry) entry.uri = after
  return rewritten(file, { ...base, [list]: entries })
}

const dataUri = (mime: string, bytes: Uint8Array): string =>
  `data:${mime};base64,${bytesToBase64(bytes)}`

/**
 * The file with `image`, of kind `mime`, replaced by `picture`, in place: a `.glb` packed again
 * around it, a `.gltf`'s data address or its buffer in a data address rewritten. Refused, saying
 * why, for an image the file keeps as a file of its own — that file is the one to write —, and for
 * one it cannot write (`unwritable`).
 */
export function withGltfImage(
  file: GltfFile,
  { index, place }: GltfImage,
  picture: Uint8Array,
  mime: string,
): Uint8Array {
  if (place.kind === 'data')
    return withUri(file, null, 'images', index, place.uri, dataUri(mime, picture))
  if (place.kind === 'file')
    throw new GltfImageError(
      `image ${index} is a file of its own, beside the .gltf: write that file`,
    )
  const refused = (why: string) =>
    new GltfImageError(`image ${index} is not written into the file: ${why}`)
  if (place.kind === 'none') throw refused(place.reason)
  const { buffer, refusal } = writableView(file, place)
  if (!buffer) throw refused(refusal)
  const repack = repacked(file.json, buffer, place, picture)
  const where = bufferPlace(file, place.buffer)
  if (where?.kind !== 'data') return rewritten(file, repack.json, repack.pieces)
  const kind = dataMime(where.uri) ?? 'application/octet-stream'
  const bytes = concatBytes(repack.pieces)
  return withUri(file, repack.json, 'buffers', place.buffer, where.uri, dataUri(kind, bytes))
}
