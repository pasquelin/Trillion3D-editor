/**
 * OpenRaster, as AI Desktop Studio and this editor write and read it.
 *
 * The open format for a layered picture: a ZIP holding one PNG per layer, a `stack.xml` naming
 * them, and a flattened `mergedimage.png` the spec requires — which is what lets a `.ora` be
 * both the work and its own preview, where a `.png` beside a document could only be one of them.
 *
 * What the standard cannot carry rides in `studio` and is invisible to any other application —
 * ADS's own state, under ADS's own key, so a picture saved here reopens whole in AI Desktop Studio
 * and the other way round.
 */

import { STUDIO_METADATA_KEY } from './studioMetadata'

/** The mimetype the spec demands as the container's first, uncompressed entry. */
export const ORA_MIMETYPE = 'image/openraster'

/** The version this studio writes. `mergedimage.png` became mandatory here. */
export const ORA_VERSION = '0.0.3'

/** Where the studio's own state rides inside the container. */
export const ORA_STUDIO_PATH = `${STUDIO_METADATA_KEY}/document.json`

/**
 * The container keeping a PNG's layers, beside it under its name — `Wall.png` → `Wall.ora`. A PNG
 * holds one flat picture; what it cannot hold of the image editor's work rides there, and the
 * file goes wherever its PNG goes (a rename, a move, the trash). Null for any other file.
 */
export function layersFileOf(path: string): string | null {
  return /\.png$/i.test(path) ? `${path.slice(0, -'.png'.length)}.ora` : null
}

/** The flatten, at the container's root, where every other application looks for it. */
export const ORA_MERGED_PATH = 'mergedimage.png'

/**
 * Where a surface may sit inside the container, and the only shapes one may have.
 *
 * The one spelling of it: the engine names its layers through it, and the packer trusts it. One flat segment under `data/`, or the flatten's own
 * reserved name — no separator can be spelled with those characters, so no entry cleared here
 * can name a path, and none of them can escape the container on the way back out.
 */
export function isOraSurfacePath(path: string): boolean {
  return path === ORA_MERGED_PATH || /^data\/[\w.-]+\.png$/.test(path)
}

/** What every node of a stack carries, layer or group alike. */
export type OraNodeBase = {
  name: string
  /** Integer offsets — the only placement OpenRaster carries. */
  x: number
  y: number
  /** 0 to 1. */
  opacity: number
  visible: boolean
  /** An SVG compositing operation, `svg:src-over` for a plain layer. */
  composite: string
}

export type OraLayer = OraNodeBase & {
  kind: 'layer'
  /**
   * Which surface holds this layer's pixels — `data/…png`, never the pixels themselves.
   *
   * The stack is a description and it is written as JSON: an image document's `content` IS this
   * tree. Bytes travel beside it, so nothing base64-encodes a 4K layer to put it in a string.
   */
  src: string
}

export type OraGroup = OraNodeBase & {
  kind: 'group'
  /** `isolate` cuts the group off from what is under it, as it does in the studio. */
  isolation: 'auto' | 'isolate'
  children: readonly OraNode[]
}

export type OraNode = OraLayer | OraGroup

/**
 * What `stack.xml` says, plus what the standard cannot say. Serializable as JSON, which is what
 * lets an image document's `content` be exactly this and its pixels travel beside it.
 */
export type OraStack = {
  width: number
  height: number
  /** TOP first, which is the order OpenRaster writes a stack in — the studio stores it bottom first. */
  nodes: readonly OraNode[]
  /** The studio's own serialized state, carried verbatim. Empty for a file written elsewhere. */
  studio: string
}

/**
 * One surface of the container: a layer's pixels, a mask, or the flatten at `mergedimage.png`.
 *
 * Everything under `data/` that no `<layer>` names comes back too — masks, and the surfaces of
 * layers the standard has no element for. Another application ignores them; this one needs them
 * to reopen the document whole.
 */
export type OraSurface = {
  /** Where it sits in the container. `isOraSurfacePath` is what it is held to. */
  path: string
  /**
   * Over an `ArrayBuffer` rather than an `ArrayBufferLike`, which is what a `Blob` and a
   * `structuredClone` both take: spelt loosely, every reader that needed one copied the whole
   * surface to narrow the type — megabytes per 4K layer, for nothing.
   */
  png: Uint8Array<ArrayBuffer>
}

export type OraDocument = {
  stack: OraStack
  surfaces: readonly OraSurface[]
}

export const isOraGroup = (node: OraNode): node is OraGroup => node.kind === 'group'
