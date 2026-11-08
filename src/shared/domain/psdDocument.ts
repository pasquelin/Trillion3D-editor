import { clamp } from '../numeric'
import type { BlendMode } from './canvasBlend'
import type { RgbaImage } from './png'

/**
 * A layered `.psd`, written here rather than through a library — the format's own sections, RGB at
 * eight bits, each channel packed by rows (PackBits), the composite last. ADS wrote it through
 * `ag-psd`; the editor carries no such dependency, and the subset a picture of its needs is
 * small: pixel layers with a name, an opacity, a blend, a visibility and a clip.
 */

/** Photoshop's four-character key of each blend, every one of the canvas's modes included. */
const BLEND_KEYS: Record<BlendMode, string> = {
  normal: 'norm',
  darken: 'dark',
  multiply: 'mul ',
  'color-burn': 'idiv',
  'linear-burn': 'lbrn',
  lighten: 'lite',
  screen: 'scrn',
  'color-dodge': 'div ',
  'linear-dodge': 'lddg',
  overlay: 'over',
  'soft-light': 'sLit',
  'hard-light': 'hLit',
  'vivid-light': 'vLit',
  'linear-light': 'lLit',
  'pin-light': 'pLit',
  'hard-mix': 'hMix',
  difference: 'diff',
  exclusion: 'smud',
  subtract: 'fsub',
  divide: 'fdiv',
  hue: 'hue ',
  saturation: 'sat ',
  color: 'colr',
  luminosity: 'lum ',
}

/** One layer of the file, its pixels placed and masked already, over the part it covers. */
export type PsdLayer = {
  name: string
  /** 0 to 1. */
  opacity: number
  hidden: boolean
  blend: BlendMode
  /** Cut by the layer under it. */
  clipped: boolean
  /** Where `image` starts in the picture. */
  left: number
  top: number
  image: RgbaImage
}

/** Bytes written as they come, joined once: a picture's channels run to megabytes. */
class Writer {
  private readonly parts: Uint8Array[] = []
  length = 0

  bytes(part: Uint8Array): void {
    this.parts.push(part)
    this.length += part.length
  }

  /** Another writer's bytes, taken over as they are: nothing is copied before the one join. */
  writer(other: Writer): void {
    for (const part of other.parts) this.bytes(part)
  }

  private sized(size: number, write: (view: DataView) => void): void {
    const part = new Uint8Array(size)
    write(new DataView(part.buffer))
    this.bytes(part)
  }

  u8 = (value: number): void => this.sized(1, view => view.setUint8(0, value))
  u16 = (value: number): void => this.sized(2, view => view.setUint16(0, value))
  i16 = (value: number): void => this.sized(2, view => view.setInt16(0, value))
  u32 = (value: number): void => this.sized(4, view => view.setUint32(0, value))
  i32 = (value: number): void => this.sized(4, view => view.setInt32(0, value))
  text = (value: string): void => this.bytes(Uint8Array.from(value, char => char.charCodeAt(0)))
  zeros = (count: number): void => this.bytes(new Uint8Array(count))

  joined(): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(this.length)
    let at = 0
    for (const part of this.parts) {
      out.set(part, at)
      at += part.length
    }
    return out
  }
}

/**
 * The most bytes a row of `width` packs to. Not one header per 128 bytes: a literal of one byte
 * between two runs of two costs 4 bytes for 3 — the worst this packing does, and a trailing
 * literal of one costs 2 for 1.
 */
const packedAtMost = (width: number): number => width + Math.ceil(width / 3) + 1

/**
 * The first `length` bytes of `row` packed the PackBits way into `out` from `at` — runs of a
 * repeated byte, literals between them — and where the packing ends.
 */
function packRow(row: Uint8Array, length: number, out: Uint8Array, at: number): number {
  let from = 0
  let to = at
  while (from < length) {
    const value = row[from] ?? 0
    let run = 1
    while (from + run < length && run < 128 && row[from + run] === value) run += 1
    if (run > 1) {
      out[to] = 257 - run
      out[to + 1] = value
      to += 2
      from += run
      continue
    }
    // A literal stops where a run starts, or at 128: it holds at least the byte it starts on.
    const start = from
    while (
      from < length &&
      from - start < 128 &&
      !(from + 1 < length && row[from] === row[from + 1])
    )
      from += 1
    out[to] = from - start - 1
    out.set(row.subarray(start, from), to + 1)
    to += from - start + 1
  }
  return to
}

type Box = { top: number; left: number; bottom: number; right: number }

/** One channel as the file stores it: its rows' byte counts, then its rows, packed. */
type PackedChannel = { counts: Uint8Array; rows: Uint8Array }

/**
 * Packs channels row by row through buffers kept between them — one row, and room for the worst
 * a channel packs to — each channel then kept at its own size: no row is ever its own array.
 */
class Packer {
  private row = new Uint8Array(0)
  private room = new Uint8Array(0)

  /** One channel (0 red … 3 alpha) of `image` inside `box`, read straight off its RGBA. */
  channel(image: RgbaImage, channel: number, box: Box): PackedChannel {
    const width = box.right - box.left
    const height = box.bottom - box.top
    if (this.row.length < width) this.row = new Uint8Array(width)
    const most = height * packedAtMost(width)
    if (this.room.length < most) this.room = new Uint8Array(most)
    const counts = new Uint8Array(height * 2)
    const view = new DataView(counts.buffer)
    const { pixels } = image
    let end = 0
    for (let y = 0; y < height; y += 1) {
      let from = ((box.top + y) * image.width + box.left) * 4 + channel
      for (let x = 0; x < width; x += 1, from += 4) this.row[x] = pixels[from] ?? 0
      const start = end
      end = packRow(this.row, width, this.room, end)
      view.setUint16(y * 2, end - start)
    }
    return { counts, rows: this.room.slice(0, end) }
  }
}

/** Where a layer holds anything at all, in its image: an empty one is stored as no pixels. */
function boundsOf(image: RgbaImage): Box {
  let top = image.height
  let left = image.width
  let bottom = 0
  let right = 0
  for (let y = 0; y < image.height; y += 1)
    for (let x = 0; x < image.width; x += 1) {
      if ((image.pixels[(y * image.width + x) * 4 + 3] ?? 0) === 0) continue
      top = Math.min(top, y)
      left = Math.min(left, x)
      bottom = Math.max(bottom, y + 1)
      right = Math.max(right, x + 1)
    }
  return bottom === 0 ? { top: 0, left: 0, bottom: 0, right: 0 } : { top, left, bottom, right }
}

/** A name the old way (bytes, padded to four with its length byte) — readers that skip `luni`. */
function pascalName(name: string): Writer {
  const out = new Writer()
  const bytes = Uint8Array.from([...name].slice(0, 255), char => {
    const code = char.charCodeAt(0)
    return code < 128 ? code : 63
  })
  out.u8(bytes.length)
  out.bytes(bytes)
  out.zeros((4 - ((bytes.length + 1) % 4)) % 4)
  return out
}

/** The same name in UTF-16, which is what Photoshop shows: « Ombres portées » keeps its accents. */
function unicodeName(name: string): Writer {
  const body = new Writer()
  body.u32(name.length)
  for (let at = 0; at < name.length; at += 1) body.u16(name.charCodeAt(at))
  const padding = (4 - (body.length % 4)) % 4
  const out = new Writer()
  out.text('8BIM')
  out.text('luni')
  out.u32(body.length + padding)
  out.writer(body)
  out.zeros(padding)
  return out
}

/** RGBA, alpha first in a layer — the order Photoshop writes and every reader expects. */
const LAYER_CHANNELS: readonly { id: number; channel: number }[] = [
  { id: -1, channel: 3 },
  { id: 0, channel: 0 },
  { id: 1, channel: 1 },
  { id: 2, channel: 2 },
]

/** One layer's channels into `data`, then its record into `records`: the record says how long each is. */
function addLayer(layer: PsdLayer, packer: Packer, records: Writer, data: Writer): void {
  const box = boundsOf(layer.image)
  const empty = box.bottom === 0
  // Its bounds in the picture: the image is read over the part the layer covers.
  records.i32(empty ? 0 : layer.top + box.top)
  records.i32(empty ? 0 : layer.left + box.left)
  records.i32(empty ? 0 : layer.top + box.bottom)
  records.i32(empty ? 0 : layer.left + box.right)
  records.u16(LAYER_CHANNELS.length)
  for (const { id, channel } of LAYER_CHANNELS) {
    records.i16(id)
    if (empty) {
      // Raw, and nothing after it.
      records.u32(2)
      data.u16(0)
      continue
    }
    const packed = packer.channel(layer.image, channel, box)
    records.u32(2 + packed.counts.length + packed.rows.length)
    data.u16(1)
    data.bytes(packed.counts)
    data.bytes(packed.rows)
  }
  records.text('8BIM')
  records.text(BLEND_KEYS[layer.blend])
  records.u8(Math.round(clamp(layer.opacity, 0, 1) * 255))
  records.u8(layer.clipped ? 1 : 0)
  // Bit 1 set is a hidden layer, whatever the specification's wording.
  records.u8(layer.hidden ? 2 : 0)
  records.u8(0)
  const name = pascalName(layer.name)
  const unicode = unicodeName(layer.name)
  records.u32(8 + name.length + unicode.length)
  records.u32(0)
  records.u32(0)
  records.writer(name)
  records.writer(unicode)
}

/**
 * The layer section: every layer's record, then every layer's channels. Taken one layer at a time
 * — packed, then let go — so a caller handing them in as it reads them holds one layer's pixels.
 */
function layerInfo(layers: Iterable<PsdLayer>, packer: Packer): Writer {
  const records = new Writer()
  const data = new Writer()
  let count = 0
  for (const layer of layers) {
    addLayer(layer, packer, records, data)
    count += 1
  }
  const info = new Writer()
  // Negative: the composite's first alpha channel is its transparency.
  info.i16(-count)
  info.writer(records)
  info.writer(data)
  if (info.length % 2 === 1) info.zeros(1)
  return info
}

/**
 * The bytes of a `.psd` of `layers` (bottom first) at `size`, over `merged`, the composite every
 * reader that does not composite shows — Preview, Finder, a browser. The composite is asked for
 * once the layers are packed: a picture's pixels are held one at a time, never beside a layer's.
 */
export function psdBytesOf(
  layers: Iterable<PsdLayer>,
  size: { width: number; height: number },
  merged: () => RgbaImage,
): Uint8Array<ArrayBuffer> {
  const packer = new Packer()
  const out = new Writer()
  out.text('8BPS')
  out.u16(1)
  out.zeros(6)
  out.u16(4)
  out.u32(size.height)
  out.u32(size.width)
  out.u16(8)
  // RGB.
  out.u16(3)
  // No colour mode data, no image resources.
  out.u32(0)
  out.u32(0)

  const info = layerInfo(layers, packer)
  out.u32(4 + info.length + 4)
  out.u32(info.length)
  out.writer(info)
  // No global layer mask.
  out.u32(0)

  const composite = merged()
  const whole = { top: 0, left: 0, bottom: size.height, right: size.width }
  const channels = [0, 1, 2, 3].map(channel => packer.channel(composite, channel, whole))
  out.u16(1)
  for (const { counts } of channels) out.bytes(counts)
  for (const { rows } of channels) out.bytes(rows)
  return out.joined()
}
