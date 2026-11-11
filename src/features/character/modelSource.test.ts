import { describe, expect, it, onTestFinished } from 'vitest'
import { pictureHeader } from '@/features/image/canvasHost-fixtures'
import { exifSegment, withSegment } from '@/features/image/exif-fixtures'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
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

  it('holds the picture its binary chunk carries, by its buffer view', async () => {
    const facts = await modelSourceFacts(
      glb(
        {
          images: [{ bufferView: 0, mimeType: 'image/jpeg', name: 'Wood' }],
          bufferViews: [{ byteOffset: 2, byteLength: 4 }],
        },
        picture,
      ),
      'Models/Crate.glb',
    )

    expect(facts?.images[0]).toEqual({
      name: 'Wood',
      mime: 'image/jpeg',
      picture: { bytes: new Uint8Array([3, 4, 5, 6]) },
      path: 'Models/Crate.glb#images/0.jpg',
      refusal: null,
      size: null,
    })
  })

  it('says which map of which material wears which picture, through its textures', async () => {
    const facts = await modelSourceFacts(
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
      'Models/Crate.glb',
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

  it('gives a map one picture: the texture’s own, not the one an extension adds', async () => {
    const facts = await modelSourceFacts(
      glb(
        {
          images: [{ name: 'Fallback' }, { name: 'Webp' }],
          textures: [{ source: 0, extensions: { EXT_texture_webp: { source: 1 } } }],
          materials: [{ name: 'Wood', pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
        },
        new Uint8Array(0),
      ),
      'Models/Crate.glb',
    )

    expect(facts?.materials[0]?.maps).toEqual([{ slot: 'baseColor', image: 0 }])
  })

  it('refuses a picture named out of the project, and reads the others', async () => {
    const facts = await modelSourceFacts(
      gltfText({ images: [{ uri: '../../Outside.png' }, { uri: 'data:image/png;base64,AQID' }] }),
      'Models/Crate.gltf',
    )

    expect(facts?.images[0]).toMatchObject({ picture: null, refusal: { kind: 'unwritable' } })
    expect(facts?.images[1]?.picture).toEqual({ bytes: new Uint8Array([1, 2, 3]) })
  })

  it('reads a data address, and points at a file beside the source', async () => {
    const facts = await modelSourceFacts(
      gltfText({
        images: [{ uri: 'data:image/png;base64,AQID' }, { uri: 'maps/Wood%20Base.png' }],
      }),
      'Imports/Chest/Chest.gltf',
    )

    expect(facts?.images[0]?.picture).toEqual({ bytes: new Uint8Array([1, 2, 3]) })
    expect(facts?.images[1]).toMatchObject({
      name: 'Wood Base.png',
      picture: { path: 'Imports/Chest/maps/Wood Base.png' },
    })
  })

  // Past the largest side the image editor opens it only reduced: said before it is opened.
  it('gives the size of a picture beside the source, off its header', async () => {
    useProjectStore.setState({
      fs: memoryFileSystem({ 'Imports/Chest/maps/Wood.png': pictureHeader(4096, 2048) }),
    })
    onTestFinished(() => useProjectStore.setState({ fs: null }))

    const facts = await modelSourceFacts(
      gltfText({ images: [{ uri: 'maps/Wood.png' }] }),
      'Imports/Chest/Chest.gltf',
    )

    expect(facts?.images[0]?.size).toEqual({ width: 4096, height: 2048 })
  })

  // The model maps a JPEG as stored, whatever its EXIF says, and the image editor opens it so: a
  // phone's portrait is 3 × 2 here, not the 2 × 3 the browser would turn it to.
  it('gives a JPEG’s size as stored, held or beside, the file beside left as it is', async () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 2, 0, 3, 3, 1, 2, 3, 4])
    const turned = withSegment(jpeg, exifSegment(6))
    const fs = memoryFileSystem({ 'Imports/Chest/maps/Wood.jpg': turned })
    useProjectStore.setState({ fs })
    onTestFinished(() => useProjectStore.setState({ fs: null }))

    const held = await modelSourceFacts(
      glb(
        {
          images: [{ bufferView: 0, mimeType: 'image/jpeg' }],
          bufferViews: [{ byteOffset: 0, byteLength: turned.length }],
        },
        turned,
      ),
      'Models/Crate.glb',
    )
    const beside = await modelSourceFacts(
      gltfText({ images: [{ uri: 'maps/Wood.jpg' }] }),
      'Imports/Chest/Chest.gltf',
    )

    expect(held?.images[0]?.size).toEqual({ width: 3, height: 2 })
    expect(beside?.images[0]?.size).toEqual({ width: 3, height: 2 })
    expect(await fs.read('Imports/Chest/maps/Wood.jpg')).toEqual(withSegment(jpeg, exifSegment(6)))
  })

  it('reads the names of a .gltf whose buffer is in another file, and its pictures beside it', async () => {
    const file = {
      asset: { version: '2.0' },
      buffers: [{ uri: 'hero.bin', byteLength: 4 }],
      images: [{ uri: 'textures/100%.png' }, { uri: 'textures/a%20b.png' }],
      materials: [{ name: 'Skin' }],
    }

    const facts = await modelSourceFacts(
      new TextEncoder().encode(JSON.stringify(file)),
      'Models/Crate.gltf',
    )

    expect(facts?.materials[0]?.name).toBe('Skin')
    expect(facts?.images.map(image => image.picture)).toEqual([
      { path: 'Models/textures/100%.png' },
      { path: 'Models/textures/a b.png' },
    ])
  })

  it('slices the picture out of the buffer its view names, not the first one', async () => {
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

    const facts = await modelSourceFacts(
      new TextEncoder().encode(JSON.stringify(file)),
      'Models/Crate.gltf',
    )

    expect(facts?.images[0]?.picture).toEqual({ bytes: new TextEncoder().encode('second') })
  })

  it('makes no file of a data address it could not read', async () => {
    const file = { asset: { version: '2.0' }, images: [{ uri: 'data:image/svg+xml,%3Csvg%3E' }] }

    const facts = await modelSourceFacts(
      new TextEncoder().encode(JSON.stringify(file)),
      'Models/Crate.gltf',
    )

    expect(facts?.images[0]?.picture).toBeNull()
  })

  it('gives up on a file that is no glTF, and reads nothing from lists that are not lists', async () => {
    expect(
      await modelSourceFacts(new TextEncoder().encode('not a model'), 'Models/Crate.gltf'),
    ).toBeNull()
    // Lists that are not lists hold nothing: the rest of the file still reads.
    expect(await modelSourceFacts(gltfText({ images: 'none' }), 'Models/Crate.gltf')).toEqual({
      images: [],
      materials: [],
    })
  })
})
