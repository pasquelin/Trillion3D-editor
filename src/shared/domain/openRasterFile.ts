import { deflateSync, strFromU8, strToU8, unzipSync, type Unzipped } from 'fflate'
import {
  isOraGroup,
  isOraSurfacePath,
  ORA_MERGED_PATH,
  ORA_MIMETYPE,
  ORA_STUDIO_PATH,
  ORA_VERSION,
  type OraDocument,
  type OraGroup,
  type OraNode,
  type OraNodeBase,
  type OraStack,
  type OraSurface,
} from './openRaster'
import { crc32 } from './png'
import { attribute, escapeXml, unescapeXml } from './xmlText'
import { clamp } from '../numeric'

/**
 * An OpenRaster container read and written in the page — ADS's `main/assets/openRasterFile.ts`,
 * which its main process ran: here the bytes come from and go to the project's files.
 */

const MIMETYPE_PATH = 'mimetype'
const STACK_PATH = 'stack.xml'

/** The attributes every node writes, whichever kind it is. */
function commonAttributes(node: OraNode): string {
  return (
    `name="${escapeXml(node.name)}" x="${Math.round(node.x)}" y="${Math.round(node.y)}" ` +
    `opacity="${node.opacity}" visibility="${node.visible ? 'visible' : 'hidden'}" ` +
    `composite-op="${escapeXml(node.composite)}"`
  )
}

/**
 * `null` for a layer naming a surface this container does not hold — the one shape of `stack.xml`
 * that makes a reader fail rather than lose a layer.
 *
 * `written` is what the packer ACTUALLY put in, and the two filters had drifted apart: a surface
 * with an illegal path or no bytes is dropped below, while the tree naming it came from elsewhere
 * — a `.ora` written by another application and saved again here. The studio's own state carries
 * the layer either way, `studio` being the whole of it.
 */
function nodeXml(node: OraNode, depth: number, written: ReadonlySet<string>): string | null {
  const pad = '  '.repeat(depth)
  if (!isOraGroup(node)) {
    if (!written.has(node.src)) return null
    return `${pad}<layer ${commonAttributes(node)} src="${escapeXml(node.src)}"/>`
  }

  return [
    `${pad}<stack ${commonAttributes(node)} isolation="${node.isolation}">`,
    ...nodesXml(node.children, depth + 1, written),
    `${pad}</stack>`,
  ].join('\n')
}

const nodesXml = (
  nodes: readonly OraNode[],
  depth: number,
  written: ReadonlySet<string>,
): string[] => nodes.map(node => nodeXml(node, depth, written)).filter(line => line !== null)

function stackXml(stack: OraStack, written: ReadonlySet<string>): string {
  return [
    `<?xml version='1.0' encoding='UTF-8'?>`,
    `<image version="${ORA_VERSION}" w="${stack.width}" h="${stack.height}">`,
    `  <stack>`,
    ...nodesXml(stack.nodes, 2, written),
    `  </stack>`,
    `</image>`,
    '',
  ].join('\n')
}

/**
 * The container, as bytes — ADS's `packOpenRaster`, written in the page (`zipOf`).
 *
 * `mimetype` goes in FIRST and uncompressed — the one structural rule of the format, and the one
 * whose breach makes the file open nowhere with nothing to say why. No separate thumbnail: the
 * flatten (`mergedimage.png`) is what a reader shows of the file.
 *
 * A PNG goes in UNCOMPRESSED, and that is a performance decision rather than a lazy one: deflating
 * runs on the page's own thread, and a PNG is already deflated inside, so a second pass buys a
 * percent or two for seconds of a frozen page on each ⌘S. Only `stack.xml` and the state are
 * compressed, and both are text measured in kilobytes.
 *
 * A surface whose path this file would not have written is DROPPED rather than written where it
 * says: an entry naming its way out of the container would be written back out by whoever unpacks
 * one.
 */
export function packOpenRaster({ stack, surfaces }: OraDocument): Uint8Array<ArrayBuffer> {
  const entries: ZipEntry[] = [stored(MIMETYPE_PATH, strToU8(ORA_MIMETYPE))]

  const written = new Set<string>()
  for (const surface of surfaces) {
    if (!isOraSurfacePath(surface.path) || surface.png.byteLength === 0) continue
    // Refused rather than replaced: a second surface of the same path would take the first one's
    // pixels away from the layer that named it.
    if (written.has(surface.path)) continue
    written.add(surface.path)
    entries.push(stored(surface.path, surface.png))
  }

  // After the surfaces, and that ordering is the point: the tree may only name what went in.
  entries.push(deflated(STACK_PATH, strToU8(stackXml(stack, written))))

  if (stack.studio) entries.push(deflated(ORA_STUDIO_PATH, strToU8(stack.studio)))

  return zipOf(entries)
}

/** One entry of the container: its name, its bytes as written, and what a reader checks them by. */
type ZipEntry = { name: Uint8Array; data: Uint8Array; method: 0 | 8; crc: number; size: number }

const stored = (name: string, data: Uint8Array): ZipEntry => ({
  name: strToU8(name),
  data,
  method: 0,
  crc: crcOf(data),
  size: data.byteLength,
})

const deflated = (name: string, data: Uint8Array): ZipEntry => ({
  name: strToU8(name),
  data: deflateSync(data),
  method: 8,
  crc: crc32(data),
  size: data.byteLength,
})

/**
 * Each surface's CRC, by its bytes: a layer not painted on since hands the same bytes to every
 * save (`CanvasEditing`), as a flatten nothing changed does (`CanvasPixels`) — and a CRC is read
 * over every byte, 64 MiB for a 4K stack, on the page's own thread at each ⌘S. Bytes are never
 * written in place: new pixels are new bytes.
 */
const crcs = new WeakMap<Uint8Array, number>()

function crcOf(bytes: Uint8Array): number {
  const known = crcs.get(bytes)
  if (known !== undefined) return known
  const crc = crc32(bytes)
  crcs.set(bytes, crc)
  return crc
}

const LOCAL_HEADER = 0x04034b50
const CENTRAL_HEADER = 0x02014b50
const END_OF_DIRECTORY = 0x06054b50
/** What reading a stored or a deflated entry needs: ZIP 2.0. */
const ZIP_VERSION = 20

/** A moment as ZIP dates an entry, MS-DOS's two halves: the time, then the date. */
function dosStamp(at: Date): [time: number, date: number] {
  const year = Math.min(Math.max(at.getFullYear(), 1980), 2107) - 1980
  return [
    (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1),
    (year << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
  ]
}

/**
 * The ZIP of `entries`, in their order — written here rather than by `zipSync`, which reads every
 * byte of every layer again for its CRC at each save (`crcOf` knows them). Each local header says
 * its CRC and sizes, as a stored `mimetype` must: no data descriptor, no extra field, no comment.
 * Their names are ASCII (`isOraSurfacePath`), so no flag is set.
 */
function zipOf(entries: readonly ZipEntry[]): Uint8Array<ArrayBuffer> {
  const [time, date] = dosStamp(new Date())
  let length = 22
  for (const entry of entries) length += 30 + 46 + 2 * entry.name.length + entry.data.length
  const out = new Uint8Array(length)
  const view = new DataView(out.buffer)
  const u16 = (at: number, value: number) => view.setUint16(at, value, true)
  const u32 = (at: number, value: number) => view.setUint32(at, value, true)
  // What a local header and its central record both say, from `version needed` on: 26 bytes.
  const shared = (at: number, entry: ZipEntry): number => {
    u16(at, ZIP_VERSION)
    u16(at + 4, entry.method)
    u16(at + 6, time)
    u16(at + 8, date)
    u32(at + 10, entry.crc)
    u32(at + 14, entry.data.byteLength)
    u32(at + 18, entry.size)
    u16(at + 22, entry.name.length)
    return at + 26
  }

  let at = 0
  const offsets = entries.map(entry => {
    const offset = at
    u32(at, LOCAL_HEADER)
    at = shared(at + 4, entry)
    out.set(entry.name, at)
    out.set(entry.data, at + entry.name.length)
    at += entry.name.length + entry.data.byteLength
    return offset
  })
  const directory = at
  entries.forEach((entry, index) => {
    u32(at, CENTRAL_HEADER)
    u16(at + 4, ZIP_VERSION)
    // Then no comment, disk 0, no attributes: the zeroes the array was born with.
    at = shared(at + 6, entry) + 10
    u32(at, offsets[index] ?? 0)
    out.set(entry.name, at + 4)
    at += 4 + entry.name.length
  })
  u32(at, END_OF_DIRECTORY)
  u16(at + 8, entries.length)
  u16(at + 10, entries.length)
  u32(at + 12, at - directory)
  u32(at + 16, directory)
  return out
}

/**
 * The spec's own range, and anything else reads as fully opaque — `50%`, an empty attribute, a
 * writer that spelt it `1.0e0` wrongly. Bare, `Number('50%')` is `NaN`, which the studio then wrote
 * back out as `opacity="NaN"`: a layer nothing can draw, in a file no other reader can repair.
 */
function opacityIn(text: string): number {
  // `Number('')` is ZERO, not `NaN`, so the absent attribute is answered before the parse: read
  // through the guard below it would make every layer of a writer that omits opacity invisible.
  if (text === '') return 1
  const value = Number(text)
  return Number.isFinite(value) ? clamp(value, 0, 1) : 1
}

function baseFrom(tag: string): OraNodeBase {
  return {
    name: unescapeXml(attribute(tag, 'name')),
    x: Number(attribute(tag, 'x')) || 0,
    y: Number(attribute(tag, 'y')) || 0,
    opacity: opacityIn(attribute(tag, 'opacity')),
    visible: attribute(tag, 'visibility') !== 'hidden',
    composite: unescapeXml(attribute(tag, 'composite-op')) || 'svg:src-over',
  }
}

/**
 * The stack, walked from the tag stream rather than through a DOM: the same code reads it under
 * Node in the suites, and `stack.xml` is a nesting of two element names with no text between them.
 */
function readNodes(xml: string): OraNode[] {
  const tags = xml.matchAll(/<(layer|stack)\b([^>]*?)(\/?)>|<\/stack>/g)
  const roots: OraNode[] = []
  // The outermost `<stack>` is the image's own, so children land in `roots` until one nests.
  const open: OraGroup[] = []
  const push = (node: OraNode): void => {
    const parent = open[open.length - 1]
    // `children` is published readonly and filled while the file is walked: the tree is built
    // once here, and nothing outside this function ever holds a node before it is finished.
    if (parent) (parent.children as OraNode[]).push(node)
    else roots.push(node)
  }

  let rootSeen = false

  for (const [tag, kind, , selfClosing] of tags) {
    if (!kind) {
      open.pop()
      continue
    }
    if (kind === 'layer') {
      push({ ...baseFrom(tag), kind: 'layer', src: unescapeXml(attribute(tag, 'src')) })
      continue
    }
    // The FIRST `<stack>` is the image's own and wraps everything: it is not a group. Recognised
    // by position, never by having no name — Krita and the spec's own example write it as
    // `name="root"`, and sniffing for a name imported those files as one group called « root ».
    if (!rootSeen) {
      rootSeen = true
      continue
    }

    const group: OraGroup = {
      ...baseFrom(tag),
      kind: 'group',
      // `isolate` is the DEFAULT the layer-stack spec gives a group, so an absent attribute is
      // an isolated group — read the other way round, a GIMP group that says nothing came back
      // rewritten as `auto`, which is a change to the standard half of someone else's file.
      isolation: attribute(tag, 'isolation') === 'auto' ? 'auto' : 'isolate',
      children: [],
    }
    push(group)
    if (!selfClosing) open.push(group)
  }

  return roots
}

/**
 * The flatten alone, its layers left zipped: what tells whether a container still describes the
 * PNG beside it, without reading the whole stack into memory. Null for bytes that are not a
 * container, or a container without one.
 */
export function mergedPictureOf(bytes: Uint8Array): Uint8Array | null {
  try {
    return (
      unzipSync(bytes, { filter: file => file.name === ORA_MERGED_PATH })[ORA_MERGED_PATH] ?? null
    )
  } catch {
    return null
  }
}

/**
 * The stack alone — `stack.xml` and the studio's own state, every surface left zipped: what a look
 * at a layered picture needs, where unpacking it whole read every layer and the flatten. Throws on
 * anything that is not a container.
 */
export function openRasterStackOf(bytes: Uint8Array): OraStack {
  return stackOf(
    unzipSync(bytes, { filter: file => file.name === STACK_PATH || file.name === ORA_STUDIO_PATH }),
  )
}

/**
 * Throws on anything that is not a container — a caller has to tell that from an empty one.
 * `stack`, when the caller read it already (`openRasterStackOf`), is not read again.
 *
 * Every surface comes back, whether a `<layer>` names it or not: a mask and an adjustment layer's
 * pixels have no element in the standard, and dropping the ones nothing points at would lose
 * exactly what this studio needs to reopen its own work. All but the flatten, left zipped: no
 * layer is drawn from it, and what tells a container from the PNG beside it reads it alone
 * (`mergedPictureOf`).
 */
export function unpackOpenRaster(
  bytes: Uint8Array,
  stack: OraStack = openRasterStackOf(bytes),
): OraDocument {
  const entries = unzipSync(bytes, {
    filter: file => file.name !== ORA_MERGED_PATH && isOraSurfacePath(file.name),
  })
  const surfaces: OraSurface[] = Object.entries(entries).map(([path, png]) => ({ path, png }))
  return { stack, surfaces }
}

function stackOf(entries: Unzipped): OraStack {
  const xml = entries[STACK_PATH]
  if (!xml) throw new Error('This file is not an OpenRaster picture: it has no stack.xml')

  const image = strFromU8(xml)
  const studio = entries[ORA_STUDIO_PATH]
  return {
    width: Number(attribute(image, 'w')) || 0,
    height: Number(attribute(image, 'h')) || 0,
    nodes: readNodes(image),
    studio: studio ? strFromU8(studio) : '',
  }
}
