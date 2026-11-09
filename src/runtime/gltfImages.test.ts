import { describe, expect, it } from 'vitest'
import { bytesToBase64 } from '@shared/base64'
import {
  gltfImage,
  gltfImages,
  heldImage,
  imageMime,
  unwritable,
  withGltfImage,
  type GltfImage,
} from './gltfImages'
import { openGltf, parseContainer } from './gltfContainer'

const JSON_CHUNK = 0x4e4f534a
const BIN_CHUNK = 0x004e4942

/** A chunk's bytes padded to four, as the format asks: spaces for JSON, zeros for binary. */
const padded = (bytes: Uint8Array, fill: number): Uint8Array => {
  const out = new Uint8Array(Math.ceil(bytes.length / 4) * 4).fill(fill)
  out.set(bytes)
  return out
}

/**
 * A `.glb` of these chunks, each padded, written out byte by byte here — what is written back is
 * checked against it —; `text` the JSON as written, spaces and all.
 */
function glb(text: string, bin: Uint8Array, extra: Uint8Array[] = []): Uint8Array {
  const chunks = [
    { type: JSON_CHUNK, data: padded(new TextEncoder().encode(text), 0x20) },
    { type: BIN_CHUNK, data: padded(bin, 0) },
    ...extra.map(data => ({ type: 0x12345678, data })),
  ]
  const total = 12 + chunks.reduce((sum, chunk) => sum + 8 + chunk.data.length, 0)
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, total, true)
  let at = 12
  for (const chunk of chunks) {
    view.setUint32(at, chunk.data.length, true)
    view.setUint32(at + 4, chunk.type, true)
    out.set(chunk.data, at + 8)
    at += 8 + chunk.data.length
  }
  return out
}

/** A `.glb` as stored: its JSON and its binary chunk, as the container reads them. */
const chunks = (bytes: Uint8Array): { json: unknown; bin: Uint8Array } => {
  const { json, bin } = parseContainer(bytes)
  return { json, bin: bin ?? new Uint8Array() }
}

const range = (from: number, count: number) =>
  Uint8Array.from({ length: count }, (_, at) => (from + at) % 256)

/** Positions (12 bytes), a 10-byte image, then indices (6 bytes): what lies after it must move. */
const BEFORE = range(1, 12)
const IMAGE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 9, 9, 9, 9, 9, 9])
const AFTER = range(100, 6)
const BIN = new Uint8Array([...BEFORE, ...IMAGE, 0, 0, ...AFTER])

const MODEL = {
  asset: { version: '2.0' },
  buffers: [{ byteLength: BIN.length }],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: 12 },
    { buffer: 0, byteOffset: 12, byteLength: 10 },
    { buffer: 0, byteOffset: 24, byteLength: 6 },
  ],
  images: [{ bufferView: 1, mimeType: 'image/png', name: 'Wood' }],
  textures: [{ source: 0 }],
  materials: [
    {
      name: 'Crate',
      pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
      normalTexture: { index: 0 },
    },
  ],
}

/** Image `index` of the file `bytes` replaced by `picture`, of kind `mime`. */
function written(bytes: Uint8Array, picture: Uint8Array, mime = 'image/png', index = 0) {
  const file = openGltf(bytes)
  return withGltfImage(file, gltfImage(file, index), picture, mime)
}

describe("a .glb's images", () => {
  it('lists each with its name, its kind, where it lies and the maps that show it', () => {
    const [image] = gltfImages(openGltf(glb(JSON.stringify(MODEL), BIN)))

    expect(image).toEqual({
      index: 0,
      name: 'Wood',
      mime: 'image/png',
      place: { kind: 'view', view: 1, buffer: 0, offset: 12, length: 10 },
      uses: [
        { material: 0, name: 'Crate', slot: 'baseColor', via: null },
        { material: 0, name: 'Crate', slot: 'normal', via: null },
      ],
    })
    expect(heldImage(openGltf(glb(JSON.stringify(MODEL), BIN)), image!.place)).toEqual(IMAGE)
  })

  it('says which extension gives an image a texture shows besides its own', () => {
    const model = {
      ...MODEL,
      images: [...MODEL.images, { bufferView: 1, mimeType: 'image/webp' }],
      textures: [{ source: 0, extensions: { EXT_texture_webp: { source: 1 } } }],
      materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    }

    const [own, webp] = gltfImages(openGltf(glb(JSON.stringify(model), BIN)))

    expect(own?.uses).toEqual([{ material: 0, name: null, slot: 'baseColor', via: null }])
    expect(webp?.uses).toEqual([
      { material: 0, name: null, slot: 'baseColor', via: 'EXT_texture_webp' },
    ])
  })

  it('names no place for an image in a buffer that names none, and refuses to write it', () => {
    const model = {
      ...MODEL,
      bufferViews: [...MODEL.bufferViews, { buffer: 1, byteOffset: 0, byteLength: 4 }],
      images: [{ bufferView: 3, mimeType: 'image/png' }],
    }
    const file = openGltf(glb(JSON.stringify(model), BIN))

    const [image] = gltfImages(file)

    expect(image?.place).toEqual({ kind: 'none', reason: expect.stringContaining('buffer 1') })
    expect(unwritable(file, image!.place)).toContain('buffer 1')
    expect(() => withGltfImage(file, image!, IMAGE, 'image/png')).toThrow(/not written/)
  })

  it('writes an image of the same length in its place: every other byte as it was', () => {
    const file = glb(JSON.stringify(MODEL, null, 1), BIN, [range(7, 8)])
    const painted = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6])

    const out = written(file, painted)

    // The binary chunk's bytes start past the header, the JSON chunk and its own head.
    const view = new DataView(file.buffer)
    const image = 20 + view.getUint32(12, true) + 8 + 12
    const expected = new Uint8Array(file)
    expected.set(painted, image)
    expect(out).toEqual(expected)
  })

  it('packs a longer image again: the bytes before it and after it kept, what follows moved', () => {
    const file = glb(JSON.stringify(MODEL), BIN, [range(7, 8)])
    const painted = range(50, 17)

    const out = written(file, painted)

    const { json, bin } = chunks(out)
    // 17 bytes, padded to move what follows by a multiple of four: 10 + 2 + 8 = 20.
    expect(json).toEqual({
      ...MODEL,
      buffers: [{ byteLength: BIN.length + 8 }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 12 },
        { buffer: 0, byteOffset: 12, byteLength: 17 },
        { buffer: 0, byteOffset: 32, byteLength: 6 },
      ],
    })
    expect(bin.subarray(0, 12)).toEqual(BEFORE)
    expect(bin.subarray(12, 29)).toEqual(painted)
    expect(bin.subarray(32, 38)).toEqual(AFTER)
    // The unknown chunk behind the binary one comes through untouched.
    expect(out.subarray(out.length - 8)).toEqual(range(7, 8))
    const [image] = gltfImages(openGltf(out))
    expect(heldImage(openGltf(out), image!.place)).toEqual(painted)
  })

  it('packs a shorter image again, and moves an offset a compression extension names', () => {
    const model = structuredClone(MODEL)
    const compressed = { buffer: 0, byteOffset: 24, byteLength: 6, byteStride: 2, count: 3 }
    Object.assign(model.bufferViews[2]!, { extensions: { EXT_meshopt_compression: compressed } })

    const out = written(glb(JSON.stringify(model), BIN), range(200, 3))

    const { json, bin } = chunks(out)
    // 3 bytes padded to 6: what follows moves back by four.
    expect(json).toMatchObject({
      bufferViews: [
        { byteOffset: 0 },
        { byteOffset: 12, byteLength: 3 },
        { byteOffset: 20, extensions: { EXT_meshopt_compression: { byteOffset: 20 } } },
      ],
    })
    expect(bin.subarray(20, 26)).toEqual(AFTER)
  })

  it('keeps the view of an image a few bytes shorter to its own length, moving nothing', () => {
    const painted = range(60, 8)

    const out = written(glb(JSON.stringify(MODEL), BIN), painted)

    const { json, bin } = chunks(out)
    // 8 bytes padded to 10: what follows stays where it was.
    expect(json).toEqual({
      ...MODEL,
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 12 },
        { buffer: 0, byteOffset: 12, byteLength: 8 },
        { buffer: 0, byteOffset: 24, byteLength: 6 },
      ],
    })
    expect(bin.subarray(24, 30)).toEqual(AFTER)
    const [image] = gltfImages(openGltf(out))
    expect(heldImage(openGltf(out), image!.place)).toEqual(painted)
  })

  it('refuses an image whose bytes another view shares, whatever its new length', () => {
    const model = structuredClone(MODEL)
    model.bufferViews.push({ buffer: 0, byteOffset: 14, byteLength: 4 })
    const file = glb(JSON.stringify(model), BIN)

    expect(() => written(file, range(1, 30))).toThrow(/shares bytes/)
    expect(() => written(file, range(1, 10))).toThrow(/shares bytes/)
    // Said before any save, by the same rule: the image editor never promises it.
    const opened = openGltf(file)
    expect(unwritable(opened, gltfImages(opened)[0]!.place)).toMatch(/view 3 shares bytes/)
  })

  it('refuses, before any save, two images read from the same view: one painted, both change', () => {
    const model = { ...MODEL, images: [...MODEL.images, { bufferView: 1, mimeType: 'image/png' }] }
    const file = openGltf(glb(JSON.stringify(model), BIN))

    for (const image of gltfImages(file))
      expect(unwritable(file, image.place)).toMatch(/images 0, 1 are all read from buffer view 1/)
  })

  it('refuses, before any save, an image whose view runs past its buffer', () => {
    const model = structuredClone(MODEL)
    model.bufferViews[1] = { buffer: 0, byteOffset: 12, byteLength: 400 }
    const file = openGltf(glb(JSON.stringify(model), BIN))
    const [image] = gltfImages(file)

    expect(unwritable(file, image!.place)).toMatch(/runs past the end/)
    expect(() => withGltfImage(file, image!, IMAGE, 'image/png')).toThrow(/runs past the end/)
  })

  it('reads a .glb whose JSON declares no buffer: its binary chunk is the first', () => {
    const { buffers: _buffers, ...bare } = MODEL
    const file = openGltf(glb(JSON.stringify(bare), BIN))

    expect(heldImage(file, gltfImages(file)[0]!.place)).toEqual(IMAGE)
  })
})

describe("a .gltf's images", () => {
  const text = (json: unknown) => new TextEncoder().encode(JSON.stringify(json, null, 2))
  const decoded = (bytes: Uint8Array | null) => new TextDecoder().decode(bytes ?? new Uint8Array())

  it('replaces a data address where it stands, every other byte of the text kept', () => {
    const before = `data:image/jpeg;base64,${bytesToBase64(Uint8Array.from([0xff, 0xd8, 0xff, 1]))}`
    const source = text({ asset: { version: '2.0' }, images: [{ uri: before }] })
    const painted = Uint8Array.from([0xff, 0xd8, 0xff, 2, 3])

    const file = written(source, painted, 'image/jpeg')

    const after = `data:image/jpeg;base64,${bytesToBase64(painted)}`
    expect(decoded(file)).toBe(decoded(source).replace(before, after))
    expect(gltfImages(openGltf(file))[0]).toMatchObject({ mime: 'image/jpeg' })
  })

  it('refuses a data address that is not in base64, which nothing decodes', () => {
    const file = openGltf(text({ images: [{ uri: 'data:image/png,%89PNG' }] }))
    const [image] = gltfImages(file)

    expect(unwritable(file, image!.place)).toMatch(/not in base64/)
  })

  it('tells a picture by its bytes when its data address says no picture kind', () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])
    const uri = `data:application/octet-stream;base64,${bytesToBase64(png)}`
    const [image] = gltfImages(openGltf(text({ images: [{ uri }] })))

    expect(image?.mime).toBeNull()
    expect(imageMime(image!, png)).toBe('image/png')
  })

  it('names a picture the .gltf keeps beside it, and leaves it to be written as a file', () => {
    const source = text({ images: [{ uri: 'maps/Wood%20Base.jpeg' }] })

    expect(gltfImages(openGltf(source))[0]).toMatchObject({
      name: 'Wood Base.jpeg',
      mime: 'image/jpeg',
      place: { kind: 'file', uri: 'maps/Wood Base.jpeg' },
    })
    expect(() => written(source, IMAGE)).toThrow(/a file of its own/)
  })

  it('packs a buffer in a data address again: of the same length, its address alone moves', () => {
    const buffer = `data:application/octet-stream;base64,${bytesToBase64(BIN)}`
    const source = text({ ...MODEL, buffers: [{ uri: buffer, byteLength: BIN.length }] })

    const file = written(source, range(1, 10))

    const bin = new Uint8Array([...BEFORE, ...range(1, 10), 0, 0, ...AFTER])
    const after = `data:application/octet-stream;base64,${bytesToBase64(bin)}`
    expect(decoded(file)).toBe(decoded(source).replace(buffer, after))
  })

  it('refuses an image in a buffer the .gltf keeps beside it: the two files would part ways', () => {
    const source = text({ ...MODEL, buffers: [{ uri: 'Crate.bin', byteLength: BIN.length }] })
    const file = openGltf(source)

    expect(unwritable(file, gltfImages(file)[0]!.place)).toMatch(/single \.glb/)
    expect(() => written(source, range(1, 14))).toThrow(/single \.glb/)
  })

  it('names the image an extension shows (WebP, KTX2), and its kind by its address', () => {
    const file = openGltf(
      text({
        images: [{ uri: 'a.png' }, { uri: 'a.webp' }, { uri: 'a.ktx2' }],
        textures: [
          { source: 0, extensions: { EXT_texture_webp: { source: 1 } } },
          { extensions: { KHR_texture_basisu: { source: 2 } } },
        ],
        materials: [
          {
            pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
            extensions: { KHR_materials_clearcoat: { clearcoatTexture: { index: 1 } } },
          },
        ],
      }),
    )

    expect(gltfImages(file).map(image => [image.mime, image.uses.map(use => use.slot)])).toEqual([
      ['image/png', ['baseColor']],
      ['image/webp', ['baseColor']],
      ['image/ktx2', ['clearcoat']],
    ])
  })
})

describe("a picture's kind, told by its bytes when the file does not say it", () => {
  const unnamed: GltfImage = {
    index: 0,
    name: null,
    mime: null,
    place: { kind: 'none', reason: '' },
    uses: [],
  }
  const of = (...bytes: number[]) => imageMime(unnamed, Uint8Array.from(bytes))

  it('knows PNG, JPEG, WebP and KTX2', () => {
    expect(of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)).toBe('image/png')
    expect(of(0xff, 0xd8, 0xff, 0xe0)).toBe('image/jpeg')
    expect(imageMime(unnamed, new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp')
    // KTX2's whole identifier: «KTX 20», then a line ending.
    expect(of(0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a)).toBe(
      'image/ktx2',
    )
    expect(of(1, 2, 3, 4, 5, 6, 7, 8)).toBeNull()
  })

  it('takes the kind the file says first, spelt as glTF spells it', () => {
    const file = openGltf(
      new TextEncoder().encode(
        JSON.stringify({ images: [{ uri: 'a.bin', mimeType: 'image/JPG' }] }),
      ),
    )

    expect(imageMime(gltfImages(file)[0]!, Uint8Array.from([0x89, 0x50]))).toBe('image/jpeg')
  })
})
