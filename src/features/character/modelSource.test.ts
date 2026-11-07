import { describe, expect, it } from 'vitest'
import { modelSourceFacts } from './modelSource'

const JSON_CHUNK = 0x4e4f534a
const BIN_CHUNK = 0x004e4942

/** A `.glb`: its JSON chunk padded with spaces and its binary chunk with zeros, as the format asks. */
function glb(json: unknown, bin: Uint8Array): Uint8Array {
  const pad = (bytes: Uint8Array, fill: number) => {
    const out = new Uint8Array(Math.ceil(bytes.length / 4) * 4).fill(fill)
    out.set(bytes)
    return out
  }
  const text = pad(new TextEncoder().encode(JSON.stringify(json)), 0x20)
  const body = pad(bin, 0)
  const out = new Uint8Array(12 + 8 + text.length + 8 + body.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, text.length, true)
  view.setUint32(16, JSON_CHUNK, true)
  out.set(text, 20)
  view.setUint32(20 + text.length, body.length, true)
  view.setUint32(24 + text.length, BIN_CHUNK, true)
  out.set(body, 28 + text.length)
  return out
}

const gltfText = (json: unknown) => new TextEncoder().encode(JSON.stringify(json))

describe('a glTF source, read for what its compile keeps by number', () => {
  const picture = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])

  it('holds the picture its binary chunk carries, by its buffer view', () => {
    const facts = modelSourceFacts(
      glb(
        {
          images: [{ bufferView: 0, mimeType: 'image/jpeg', name: 'Wood' }],
          bufferViews: [{ byteOffset: 2, byteLength: 4 }],
        },
        picture,
      ),
      'Models',
    )

    expect(facts?.images[0]).toEqual({
      name: 'Wood',
      mime: 'image/jpeg',
      picture: { bytes: new Uint8Array([3, 4, 5, 6]) },
    })
  })

  it('says which map of which material wears which picture, through its textures', () => {
    const facts = modelSourceFacts(
      glb(
        {
          images: [{ name: 'A' }, { name: 'B' }],
          // The second texture shows the first image, and the first the second.
          textures: [{ source: 1 }, { source: 0 }],
          materials: [
            {
              name: 'Wood',
              pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
              normalTexture: { index: 1 },
            },
            { name: 'Plain' },
          ],
        },
        new Uint8Array(0),
      ),
      'Models',
    )

    expect(facts?.materials).toEqual([
      {
        name: 'Wood',
        maps: [
          { slot: 'baseColor', image: 1 },
          { slot: 'normal', image: 0 },
        ],
      },
      { name: 'Plain', maps: [] },
    ])
  })

  it('reads a data address, and points at a file beside the source', () => {
    const facts = modelSourceFacts(
      gltfText({
        images: [{ uri: 'data:image/png;base64,AQID' }, { uri: 'maps/Wood%20Base.png' }],
      }),
      'Imports/Chest',
    )

    expect(facts?.images[0]?.picture).toEqual({ bytes: new Uint8Array([1, 2, 3]) })
    expect(facts?.images[1]).toMatchObject({
      name: 'Wood%20Base.png',
      picture: { path: 'Imports/Chest/maps/Wood Base.png' },
    })
  })

  it('reads the names of a .gltf whose buffer is in another file, and its pictures beside it', () => {
    const file = {
      asset: { version: '2.0' },
      buffers: [{ uri: 'hero.bin', byteLength: 4 }],
      images: [{ uri: 'textures/100%.png' }, { uri: 'textures/a%20b.png' }],
      materials: [{ name: 'Skin' }],
    }

    const facts = modelSourceFacts(new TextEncoder().encode(JSON.stringify(file)), 'Models')

    expect(facts?.materials[0]?.name).toBe('Skin')
    expect(facts?.images.map(image => image.picture)).toEqual([
      { path: 'Models/textures/100%.png' },
      { path: 'Models/textures/a b.png' },
    ])
  })

  it('slices no picture out of a buffer it does not hold', () => {
    const data = (text: string) => `data:application/octet-stream;base64,${btoa(text)}`
    const file = {
      asset: { version: '2.0' },
      buffers: [
        { uri: data('first'), byteLength: 5 },
        { uri: data('second'), byteLength: 6 },
      ],
      bufferViews: [{ buffer: 1, byteOffset: 0, byteLength: 6 }],
      images: [{ bufferView: 0, mimeType: 'image/png' }],
    }

    const facts = modelSourceFacts(new TextEncoder().encode(JSON.stringify(file)), 'Models')

    expect(facts?.images[0]?.picture).toBeNull()
  })

  it('makes no file of a data address it could not read', () => {
    const file = { asset: { version: '2.0' }, images: [{ uri: 'data:image/svg+xml,%3Csvg%3E' }] }

    const facts = modelSourceFacts(new TextEncoder().encode(JSON.stringify(file)), 'Models')

    expect(facts?.images[0]?.picture).toBeNull()
  })

  it('gives up on a file that is no glTF, and on one its shape refuses', () => {
    expect(modelSourceFacts(new TextEncoder().encode('not a model'), 'Models')).toBeNull()
    expect(modelSourceFacts(gltfText({ images: 'none' }), 'Models')).toBeNull()
  })
})
