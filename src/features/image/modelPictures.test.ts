import { afterEach, describe, expect, it } from 'vitest'
import { glb } from '@/runtime/gltfContainer'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { pictureHeader } from './canvasHost-fixtures'
import { exifSegment, JPEG_HEAD, withSegment } from './exif-fixtures'
import { listModelImages } from './modelPictures'

const gltfText = (json: unknown) => new TextEncoder().encode(JSON.stringify(json))

/** What `model.listImages` says of each image of `model`, in a project of `files`. */
function listed(model: string, files: Record<string, Uint8Array>) {
  const fs = memoryFileSystem(files)
  useProjectStore.setState({ fs })
  return { fs, images: listModelImages(model) }
}

afterEach(() => useProjectStore.setState({ fs: null }))

describe('the images of a glTF file, as model.listImages lists them', () => {
  it('reads the picture its binary chunk carries, by its buffer view', async () => {
    const json = {
      images: [{ bufferView: 0, mimeType: 'image/jpeg', name: 'Wood' }],
      bufferViews: [{ byteOffset: 2, byteLength: 4 }],
    }
    const model = glb(json, [new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])])

    expect(await listed('Models/Crate.glb', { 'Models/Crate.glb': model }).images).toEqual([
      {
        index: 0,
        name: 'Wood',
        mime: 'image/jpeg',
        bytes: 4,
        width: null,
        height: null,
        stored: 'buffer',
        file: null,
        uses: [],
        path: 'Models/Crate.glb#images/0.jpg',
        refusal: null,
      },
    ])
  })

  it('refuses a picture named out of the project, and reads a data address', async () => {
    const model = gltfText({
      images: [{ uri: '../../Outside.png' }, { uri: 'data:image/png;base64,AQID' }],
    })

    const [outside, data] = await listed('Models/Crate.gltf', { 'Models/Crate.gltf': model }).images

    expect(outside).toMatchObject({ bytes: 0, file: null, refusal: { kind: 'unwritable' } })
    expect(data).toMatchObject({ bytes: 3, stored: 'dataUri' })
  })

  it('names the pictures a .gltf keeps beside it, by their decoded addresses', async () => {
    const model = gltfText({
      images: [{ uri: 'textures/100%.png' }, { uri: 'textures/a%20b.png' }],
    })

    const images = await listed('Models/Crate.gltf', { 'Models/Crate.gltf': model }).images

    expect(images.map(image => image.file)).toEqual([
      'Models/textures/100%.png',
      'Models/textures/a b.png',
    ])
  })

  // Past the largest side the image editor opens it only reduced: said before it is opened.
  it('gives the size of a picture beside the source, off its header', async () => {
    const [image] = await listed('Imports/Chest/Chest.gltf', {
      'Imports/Chest/Chest.gltf': gltfText({ images: [{ uri: 'maps/Wood.png' }] }),
      'Imports/Chest/maps/Wood.png': pictureHeader(4096, 2048),
    }).images

    expect(image).toMatchObject({ width: 4096, height: 2048 })
  })

  // The model maps a JPEG as stored, whatever its EXIF says, and the image editor opens it so: a
  // phone's portrait is 3 × 2 here, not the 2 × 3 the browser would turn it to.
  it('gives a JPEG’s size as stored, held or beside, the file beside left as it is', async () => {
    const turned = withSegment(JPEG_HEAD, exifSegment(6))
    const held = glb(
      {
        images: [{ bufferView: 0, mimeType: 'image/jpeg' }],
        bufferViews: [{ byteOffset: 0, byteLength: turned.length }],
      },
      [turned],
    )
    const { fs, images } = listed('Imports/Chest/Chest.gltf', {
      'Imports/Chest/Chest.gltf': gltfText({ images: [{ uri: 'maps/Wood.jpg' }] }),
      'Imports/Chest/maps/Wood.jpg': turned,
      'Models/Crate.glb': held,
    })

    expect(await images).toMatchObject([{ width: 3, height: 2 }])
    expect(await listModelImages('Models/Crate.glb')).toMatchObject([{ width: 3, height: 2 }])
    expect(await fs.read('Imports/Chest/maps/Wood.jpg')).toEqual(
      withSegment(JPEG_HEAD, exifSegment(6)),
    )
  })

  it('slices the picture out of the buffer its view names, not the first one', async () => {
    const data = (text: string) => `data:application/octet-stream;base64,${btoa(text)}`
    const model = gltfText({
      asset: { version: '2.0' },
      buffers: [
        { uri: data('first'), byteLength: 5 },
        { uri: data('second'), byteLength: 6 },
      ],
      bufferViews: [{ buffer: 1, byteOffset: 0, byteLength: 6 }],
      images: [{ bufferView: 0, mimeType: 'image/png' }],
    })

    // Out of the first buffer, five bytes long, six would not read.
    expect(await listed('Models/Crate.gltf', { 'Models/Crate.gltf': model }).images).toMatchObject([
      { bytes: 6 },
    ])
  })

  it('reads nothing of a data address it cannot read, and still says the rest', async () => {
    const model = gltfText({
      asset: { version: '2.0' },
      images: [{ uri: 'data:image/svg+xml,%3Csvg%3E' }],
    })

    expect(await listed('Models/Crate.gltf', { 'Models/Crate.gltf': model }).images).toMatchObject([
      { bytes: 0, width: null, path: 'Models/Crate.gltf#images/0.bin' },
    ])
  })
})
