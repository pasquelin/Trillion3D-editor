import { describe, expect, it, onTestFinished } from 'vitest'
import { pictureHeader } from '@/features/image/canvasHost-fixtures'
import { exifSegment, JPEG_HEAD, withSegment } from '@/features/image/exif-fixtures'
import { openGltf } from '@/runtime/gltfContainer'
import { gltfImages } from '@/runtime/gltfImages'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readImageFacts } from './modelSource'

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

/** What `model.listImages` reads of each image of the glTF file `bytes`, named `source`. */
async function factsOf(bytes: Uint8Array, source: string) {
  const file = openGltf(bytes)
  return Promise.all(gltfImages(file).map(image => readImageFacts(source, file, image)))
}

describe('an image of a glTF file, read for what model.listImages says of it', () => {
  it('reads the picture its binary chunk carries, by its buffer view', async () => {
    const [facts] = await factsOf(
      glb(
        {
          images: [{ bufferView: 0, mimeType: 'image/jpeg', name: 'Wood' }],
          bufferViews: [{ byteOffset: 2, byteLength: 4 }],
        },
        new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
      ),
      'Models/Crate.glb',
    )

    expect(facts).toEqual({
      bytes: new Uint8Array([3, 4, 5, 6]),
      mime: 'image/jpeg',
      beside: null,
      path: 'Models/Crate.glb#images/0.jpg',
      refusal: null,
      size: null,
    })
  })

  it('refuses a picture named out of the project, and reads a data address', async () => {
    const [outside, data] = await factsOf(
      gltfText({ images: [{ uri: '../../Outside.png' }, { uri: 'data:image/png;base64,AQID' }] }),
      'Models/Crate.gltf',
    )

    expect(outside).toMatchObject({ bytes: null, beside: null, refusal: { kind: 'unwritable' } })
    expect(data?.bytes).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('names the pictures a .gltf keeps beside it, by their decoded addresses', async () => {
    const facts = await factsOf(
      gltfText({ images: [{ uri: 'textures/100%.png' }, { uri: 'textures/a%20b.png' }] }),
      'Models/Crate.gltf',
    )

    expect(facts.map(image => image.beside)).toEqual([
      'Models/textures/100%.png',
      'Models/textures/a b.png',
    ])
  })

  // Past the largest side the image editor opens it only reduced: said before it is opened.
  it('gives the size of a picture beside the source, off its header', async () => {
    useProjectStore.setState({
      fs: memoryFileSystem({ 'Imports/Chest/maps/Wood.png': pictureHeader(4096, 2048) }),
    })
    onTestFinished(() => useProjectStore.setState({ fs: null }))

    const [facts] = await factsOf(
      gltfText({ images: [{ uri: 'maps/Wood.png' }] }),
      'Imports/Chest/Chest.gltf',
    )

    expect(facts?.size).toEqual({ width: 4096, height: 2048 })
  })

  // The model maps a JPEG as stored, whatever its EXIF says, and the image editor opens it so: a
  // phone's portrait is 3 × 2 here, not the 2 × 3 the browser would turn it to.
  it('gives a JPEG’s size as stored, held or beside, the file beside left as it is', async () => {
    const turned = withSegment(JPEG_HEAD, exifSegment(6))
    const fs = memoryFileSystem({ 'Imports/Chest/maps/Wood.jpg': turned })
    useProjectStore.setState({ fs })
    onTestFinished(() => useProjectStore.setState({ fs: null }))

    const [held] = await factsOf(
      glb(
        {
          images: [{ bufferView: 0, mimeType: 'image/jpeg' }],
          bufferViews: [{ byteOffset: 0, byteLength: turned.length }],
        },
        turned,
      ),
      'Models/Crate.glb',
    )
    const [beside] = await factsOf(
      gltfText({ images: [{ uri: 'maps/Wood.jpg' }] }),
      'Imports/Chest/Chest.gltf',
    )

    expect(held?.size).toEqual({ width: 3, height: 2 })
    expect(beside?.size).toEqual({ width: 3, height: 2 })
    expect(await fs.read('Imports/Chest/maps/Wood.jpg')).toEqual(
      withSegment(JPEG_HEAD, exifSegment(6)),
    )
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

    const [facts] = await factsOf(gltfText(file), 'Models/Crate.gltf')

    expect(facts?.bytes).toEqual(new TextEncoder().encode('second'))
  })

  it('reads nothing of a data address it cannot read, and still says the rest', async () => {
    const file = { asset: { version: '2.0' }, images: [{ uri: 'data:image/svg+xml,%3Csvg%3E' }] }

    const [facts] = await factsOf(gltfText(file), 'Models/Crate.gltf')

    expect(facts).toMatchObject({ bytes: null, size: null, path: 'Models/Crate.gltf#images/0.bin' })
  })
})
