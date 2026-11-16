// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, registerActions, runAction } from '@/core/actions/registry'
import { paintPixels } from '@/engines/canvas/commands'
import type { PictureEncoding } from '@/helpers/pictureEncoding'
import {
  DOCUMENT_KIND_SPECS,
  rereadSettled,
  startDocumentKinds,
} from '@/features/document/documentKinds'
import { followOpenDocuments } from '@/features/shell/Document/documentFollow'
import { gltfImages, heldImage } from '@/runtime/gltfImages'
import { restoreOriginal, rewriteSource } from '@/features/character/sourceFile'
import { followStoredPaths } from '@/project/storedPaths'
import { addNotify } from '@/features/character/motionNotifies'
import { libraryWalk } from '@/runtime/animation/motion-fixtures'
import { readMotion, writeMotion } from '@/runtime/animation/motionGlb'
import { glb, openGltf, parseContainer, withGltfJson } from '@/runtime/gltfContainer'
import {
  canvasEntryOf,
  forgetCanvas,
  markCanvasReady,
  runCanvasCommand,
  useCanvases,
} from '@/stores/canvases'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { jobById, patchJob, useCompileStore } from '@/features/compile/compileStore'
import { EXPORT_ACTIONS } from '@/features/export/actions'
import { compileJob } from '@/testing/compileJob-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { stubOffscreenCanvas } from '@/testing/offscreenCanvas-fixtures'
import { decoder, type FileSystem } from '@/vfs/types'
import { IMAGE_ACTIONS } from './actions'
import { fakeCanvasHost, picture } from './canvasHost-fixtures'
import { holdCanvasHost } from './canvasHosts'
import { exifSegment, JPEG_HEAD, withSegment } from './exif-fixtures'
import { modelPicturesIn, movePicture } from './imageFiles'
import { asStored } from './pictureSize'
import { LOSSY_QUALITY } from '@/helpers/pictureEncoding'

const exporting = vi.hoisted(() => ({ buildGame: vi.fn(), folder: vi.fn() }))

// The game's build stands for the packing: what it reads of the model when it is called.
vi.mock('@/features/export/buildGame', () => ({ buildGame: exporting.buildGame }))
vi.mock('@/vfs/handleFs', async importOriginal => ({
  ...(await importOriginal<typeof import('@/vfs/handleFs')>()),
  handleFileSystem: exporting.folder,
}))

const SOURCE = 'Models/Crate.glb'
const MANIFEST = 'Models/Crate/native/full/manifest.json'
/** A second model of the same source, compiled into another role's subfolder. */
const HI = 'Levels/Props/CrateHi/native/full/manifest.json'
const PNG_PATH = 'Models/Crate.glb#images/0.png'
const JPEG_PATH = 'Models/Crate.glb#images/1.jpg'
const KTX2_PATH = 'Models/Crate.glb#images/2.ktx2'

const PNG = picture(2, 2, 10)
const KTX2 = Uint8Array.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 13, 10, 26, 10])
/** What the engine double hands back as the flatten, in whatever kind it is asked for. */
const FLAT = picture(2, 2, 200)
/** The same, as a JPEG encoder answers it: its signature is what a save checks. */
const FLAT_JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2, 3, 4])
const pad4 = (bytes: Uint8Array) => {
  const out = new Uint8Array(Math.ceil(bytes.length / 4) * 4)
  out.set(bytes)
  return out
}

/** A `.glb` holding a PNG and a JPEG in its binary chunk, and a KTX2 in a data address. */
function crate(png = PNG, jpeg = JPEG_HEAD): Uint8Array {
  const first = pad4(png)
  const bin = new Uint8Array([...first, ...pad4(jpeg), 7, 7, 7, 7])
  const json = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: png.length },
      { buffer: 0, byteOffset: first.length, byteLength: jpeg.length },
      { buffer: 0, byteOffset: first.length + pad4(jpeg).length, byteLength: 4 },
    ],
    images: [
      { bufferView: 0, mimeType: 'image/png', name: 'Wood' },
      { bufferView: 1, mimeType: 'image/jpeg', name: 'Rust' },
      { uri: `data:image/ktx2;base64,${btoa(String.fromCharCode(...KTX2))}`, name: 'Packed' },
    ],
    textures: [{ source: 0 }, { source: 1 }, { extensions: { KHR_texture_basisu: { source: 2 } } }],
    materials: [
      {
        name: 'Crate',
        pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
        normalTexture: { index: 2 },
      },
      { name: 'Lid', pbrMetallicRoughness: { baseColorTexture: { index: 1 } } },
    ],
  }
  return glb(json, [bin])
}

/** The images of a model file, as its bytes hold them. */
const imagesIn = (bytes: Uint8Array): (Uint8Array | null)[] => {
  const file = openGltf(bytes)
  return gltfImages(file).map(image => heldImage(file, image.place))
}

const rebuilt = vi.fn()
let refusal: string | null = null
let fs: FileSystem
let releases: (() => void)[] = []
const flattened: (PictureEncoding | undefined)[] = []
/** A browser that encodes no JPEG, answering a PNG instead, as Safari does for WebP. */
let pngOnly = false

/** The engine of a mounted tab: its flatten is FLAT, or FLAT_JPEG when a JPEG is asked. */
function mountTab(path: string): void {
  const host = fakeCanvasHost([], {
    flatten: async (encoding?: PictureEncoding) => (
      flattened.push(encoding),
      encoding?.type === 'image/jpeg' && !pngOnly ? FLAT_JPEG : FLAT
    ),
  })
  const entry = canvasEntryOf(path)
  if (!entry) throw new Error(`${path} is not held`)
  releases.push(holdCanvasHost(entry.generation, host))
  markCanvasReady(entry.generation)
}

const stroke = (path: string) =>
  runCanvasCommand(path, paintPixels('p1', { sync: () => undefined, restore: () => true }))

async function opened(path: string): Promise<void> {
  const answer = await runAction('image.open', { path })
  if (!answer.ok) throw new Error(answer.error)
  mountTab(path)
}

beforeAll(() => {
  registerActions([
    ...IMAGE_ACTIONS,
    ...EXPORT_ACTIONS.filter(action => action.name.startsWith('export.')),
    defineAction({
      name: 'compile.rebuild',
      title: 'actions.compile.rebuild',
      description: 'Recompiles.',
      input: z.object({ model: z.string() }),
      risk: 'files',
      unavailable: () => refusal,
      run: ({ model }) => rebuilt(model),
    }),
  ])
  startDocumentKinds()
})

beforeEach(() => {
  rebuilt.mockReset()
  rebuilt.mockReturnValue({ id: 'job-1' })
  refusal = null
  flattened.length = 0
  pngOnly = false
  // Watched, as the open project's files are: a write is told, and what holds the file reads it.
  fs = watchedFileSystem(
    memoryFileSystem({
      [SOURCE]: crate(),
      'Models/Crate/.compile.json': JSON.stringify({ source: SOURCE, options: {} }),
      'Models/Crate/native/full/manifest.json': '{}',
    }),
  )
  useProjectStore.setState({ fs, roles: {} })
})

afterEach(() => {
  for (const release of releases) release()
  releases = []
  for (const path of Object.keys(useCanvases.getState().entries)) forgetCanvas(path)
})

describe('model.listImages', () => {
  it('tells a picture beside a .gltf by its bytes when nothing names its kind', async () => {
    const model = 'Imports/Chest.gltf'
    const text = JSON.stringify({ asset: { version: '2.0' }, images: [{ uri: 'maps/wood' }] })
    await fs.write(model, new TextEncoder().encode(text))
    await fs.write('Imports/maps/wood', PNG)

    const answer = await runAction('model.listImages', { model })

    const path = 'Imports/Chest.gltf#images/0.png'
    expect(answer).toMatchObject({
      ok: true,
      data: { images: [{ mime: 'image/png', path, refusal: null }] },
    })
  })

  it('reads no size off a DDS header, which it does not know', async () => {
    const dds = Uint8Array.from([0x44, 0x44, 0x53, 0x20, ...new Array<number>(28).fill(7)])
    const model = 'Imports/Packed.gltf'
    const uri = `data:image/vnd-ms.dds;base64,${btoa(String.fromCharCode(...dds))}`
    await fs.write(model, new TextEncoder().encode(JSON.stringify({ images: [{ uri }] })))

    const answer = await runAction('model.listImages', { model })

    expect(answer).toMatchObject({
      ok: true,
      data: { images: [{ mime: 'image/vnd-ms.dds', width: null, height: null }] },
    })
  })

  it('lists what a model carries, by its source or by its compiled folder', async () => {
    const answer = await runAction('model.listImages', { model: 'Models/Crate' })

    expect(answer).toMatchObject({
      ok: true,
      data: {
        model: SOURCE,
        images: [
          {
            index: 0,
            name: 'Wood',
            mime: 'image/png',
            width: 2,
            height: 2,
            bytes: PNG.length,
            stored: 'buffer',
            uses: [{ material: 0, name: 'Crate', slot: 'baseColor' }],
            path: PNG_PATH,
            refusal: null,
          },
          { index: 1, mime: 'image/jpeg', width: 3, height: 2, path: JPEG_PATH, refusal: null },
          {
            index: 2,
            mime: 'image/ktx2',
            stored: 'dataUri',
            uses: [{ material: 0, slot: 'normal', via: 'KHR_texture_basisu' }],
            path: KTX2_PATH,
            refusal: { kind: 'compressed', reason: expect.stringContaining('KTX2') },
          },
        ],
      },
    })
  })

  it('refuses a path that names no model, and a model that has no glTF source', async () => {
    await fs.write('Models/Robot.fbx', new Uint8Array([1]))
    await fs.write('Models/Robot/.compile.json', JSON.stringify({ source: 'Models/Robot.fbx' }))

    const nothing = await runAction('model.listImages', { model: 'Models/Nothing' })
    const robot = await runAction('model.listImages', { model: 'Models/Robot' })

    expect(nothing).toMatchObject({ ok: false, error: expect.stringContaining('No model at') })
    expect(robot).toMatchObject({ ok: false, error: expect.stringContaining('no glTF source') })
  })
})

// The browser turns a JPEG as its EXIF says as it decodes it, even asked not to; the engine's
// compiler maps it as stored. Painted turned, it was saved turned — no encoder writes the tag back —
// and the model wore its texture a quarter round, its sides swapped.
describe('a JPEG of a model its EXIF turns a quarter', () => {
  /** The crate's JPEG, 3 × 2 as stored, under orientation 6, as a phone writes it. */
  const TURNED = withSegment(JPEG_HEAD, exifSegment(6))

  beforeEach(() => fs.write(SOURCE, crate(PNG, TURNED)))

  it('opens as its pixels are stored, its tag alone set back, as the model maps it', async () => {
    await runAction('image.open', { path: JPEG_PATH })

    const entry = canvasEntryOf(JPEG_PATH)
    expect(entry?.state).toMatchObject({ width: 3, height: 2 })
    // What the tab's engine decodes: the browser turns it no more.
    expect(entry?.pixels[0]?.data).toEqual(withSegment(JPEG_HEAD, exifSegment(1)))
  })

  it('is listed at the size it opens at', async () => {
    const answer = await runAction('model.listImages', { model: SOURCE })

    expect(answer).toMatchObject({
      ok: true,
      data: { images: [{}, { mime: 'image/jpeg', width: 3, height: 2 }, {}] },
    })
  })

  it('is written back as painted, never turned, its tag gone with the encoder', async () => {
    await opened(JPEG_PATH)
    stroke(JPEG_PATH)

    await runAction('image.save', { path: JPEG_PATH })

    const saved = imagesIn(await fs.read(SOURCE))[1]
    expect(saved).toEqual(FLAT_JPEG)
    // Nothing turns it: as stored already, its bytes left as they are.
    expect(saved && asStored(saved)).toBe(saved)
  })
})

describe("a model's image read reduced", () => {
  const BIG = picture(2100, 50)
  const COPY = 'Models/Crate 0-2048.png'

  beforeEach(() => {
    // The browser's canvas reduces it; jsdom has none.
    stubOffscreenCanvas()
    return fs.write(SOURCE, crate(BIG))
  })
  afterEach(() => vi.unstubAllGlobals())

  // Written back, the model's own picture was replaced by one a fraction of its size, for good.
  it('is saved as a picture beside its model, followed there, the model untouched', async () => {
    const before = await fs.read(SOURCE)
    await runAction('image.open', { path: PNG_PATH, reduce: true })
    mountTab(PNG_PATH)
    stroke(PNG_PATH)

    expect(await runAction('image.save', { path: PNG_PATH })).toMatchObject({
      ok: true,
      data: { path: COPY, png: COPY, layers: null, written: true },
    })
    expect(await fs.read(COPY)).toEqual(FLAT)
    expect(await fs.read(SOURCE)).toEqual(before)
    expect(rebuilt).not.toHaveBeenCalled()
    expect(canvasEntryOf(PNG_PATH)).toBeNull()
    expect(DOCUMENT_KIND_SPECS.image.dirty?.is(COPY)).toBe(false)
  })
})

describe("a model's image in the image editor", () => {
  it('opens out of the model, one layer holding its bytes, clean', async () => {
    await opened(PNG_PATH)

    const entry = canvasEntryOf(PNG_PATH)
    expect(entry?.state).toMatchObject({ width: 2, height: 2 })
    expect(DOCUMENT_KIND_SPECS.image.dirty?.is(PNG_PATH)).toBe(false)
  })

  // Flattened, its one layer is named as its model names the image — as it was read — never « 0 ».
  it('flattens into a layer named as its model names it', async () => {
    await opened(PNG_PATH)
    await runAction('image.addLayer', { path: PNG_PATH }, 'mcp')

    await runAction('image.flatten', { path: PNG_PATH }, 'mcp')

    expect(canvasEntryOf(PNG_PATH)?.state.layers.map(layer => layer.name)).toEqual(['Wood'])
  })

  it('refuses an image compressed for the graphics card, saying why', async () => {
    const answer = await runAction('image.open', { path: KTX2_PATH })

    expect(answer).toMatchObject({ ok: false, error: expect.stringContaining('KTX2') })
  })

  it('is saved into the model, every other image kept, and the model compiled again', async () => {
    const before = await fs.read(SOURCE)
    await opened(PNG_PATH)
    stroke(PNG_PATH)
    expect(DOCUMENT_KIND_SPECS.image.dirty?.is(PNG_PATH)).toBe(true)

    const answer = await runAction('image.save', { path: PNG_PATH })

    expect(answer).toEqual({
      ok: true,
      data: {
        path: PNG_PATH,
        model: SOURCE,
        compiles: [{ model: MANIFEST, job: { id: 'job-1' }, error: null }],
        written: true,
      },
    })
    const [png, jpeg, ktx2] = imagesIn(await fs.read(SOURCE))
    expect(png).toEqual(FLAT)
    expect(jpeg).toEqual(JPEG_HEAD)
    expect(ktx2).toEqual(KTX2)
    expect(flattened).toEqual([{ type: 'image/png' }])
    expect(rebuilt).toHaveBeenCalledWith('Models/Crate')
    // The source as it first was, the way back.
    expect(await fs.read('Models/Crate/.original.glb')).toEqual(before)
    expect(DOCUMENT_KIND_SPECS.image.dirty?.is(PNG_PATH)).toBe(false)
    expect(canvasEntryOf(PNG_PATH)?.history.past).toHaveLength(1)
  })

  it('keeps its kind: a JPEG is encoded back as a JPEG', async () => {
    await opened(JPEG_PATH)
    stroke(JPEG_PATH)

    await runAction('image.save', { path: JPEG_PATH })

    expect(flattened).toEqual([{ type: 'image/jpeg', quality: LOSSY_QUALITY }])
    expect(imagesIn(await fs.read(SOURCE))[1]).toEqual(FLAT_JPEG)
  })

  it('writes nothing when the browser encodes another kind than the one asked', async () => {
    const before = await fs.read(SOURCE)
    await opened(JPEG_PATH)
    stroke(JPEG_PATH)
    pngOnly = true

    const answer = await runAction('image.save', { path: JPEG_PATH })

    expect(answer).toMatchObject({
      ok: false,
      error: expect.stringContaining('encodes image/png when asked for image/jpeg'),
    })
    expect(await fs.read(SOURCE)).toEqual(before)
    expect(DOCUMENT_KIND_SPECS.image.dirty?.is(JPEG_PATH)).toBe(true)
  })

  it('compiles every model made from the file, wherever it stands, each keeping it as it was', async () => {
    const before = await fs.read(SOURCE)
    // Compiled into a subfolder of another role's folder, an explicit target.
    await fs.write('Levels/Props/CrateHi/.compile.json', JSON.stringify({ source: SOURCE }))
    await fs.write('Levels/Props/CrateHi/native/full/manifest.json', '{}')
    await opened(PNG_PATH)
    stroke(PNG_PATH)

    const answer = await runAction('image.save', { path: PNG_PATH })

    expect(answer).toMatchObject({
      ok: true,
      data: {
        compiles: [
          { model: HI, job: { id: 'job-1' }, error: null },
          { model: MANIFEST, job: { id: 'job-1' }, error: null },
        ],
      },
    })
    expect(rebuilt.mock.calls.map(([model]) => model).sort()).toEqual([
      'Levels/Props/CrateHi',
      'Models/Crate',
    ])
    expect(await fs.read('Models/Crate/.original.glb')).toEqual(before)
    expect(await fs.read('Levels/Props/CrateHi/.original.glb')).toEqual(before)
  })

  it('goes back from a model compiled after the first edit, which kept no copy of its own', async () => {
    const before = await fs.read(SOURCE)
    await opened(PNG_PATH)
    stroke(PNG_PATH)
    await runAction('image.save', { path: PNG_PATH })
    await fs.write('Levels/Props/CrateHi/.compile.json', JSON.stringify({ source: SOURCE }))
    await fs.write('Levels/Props/CrateHi/native/full/manifest.json', '{}')

    let models: readonly string[] = []
    const compiles = await rewriteSource(SOURCE, HI, async told => {
      models = told
      await restoreOriginal(SOURCE, told)
    })

    expect(models).toEqual([HI, MANIFEST])
    expect(compiles.map(({ model }) => model)).toEqual([HI, MANIFEST])
    expect(await fs.read(SOURCE)).toEqual(before)
    expect(await fs.stat('Models/Crate/.original.glb')).toBeNull()
  })

  it('reports a model that could not be compiled again, the image saved all the same', async () => {
    rebuilt.mockImplementationOnce(() => {
      throw new Error('compiler gone')
    })
    await opened(PNG_PATH)
    stroke(PNG_PATH)

    const answer = await runAction('image.save', { path: PNG_PATH })

    expect(answer).toMatchObject({
      ok: true,
      data: {
        compiles: [{ model: MANIFEST, job: null, error: expect.stringContaining('compiler gone') }],
      },
    })
    expect(imagesIn(await fs.read(SOURCE))[0]).toEqual(FLAT)
  })

  it('finds the models of a source moved, as a move records it', async () => {
    const moved = 'Props/Crate.glb'
    await fs.write(moved, await fs.read(SOURCE))
    await fs.remove(SOURCE)
    await followStoredPaths(fs, [{ from: SOURCE, to: moved }])
    const path = `${moved}#images/0.png`
    await opened(path)
    stroke(path)

    await runAction('image.save', { path })

    expect(rebuilt).toHaveBeenCalledWith('Models/Crate')
    expect(imagesIn(await fs.read(moved))[0]).toEqual(FLAT)
  })

  it('takes turns with a notify written at once into the same file: both are kept', async () => {
    // A motion file that carries a picture too: the clip's notifies and the image share it.
    const motion = parseContainer(writeMotion(libraryWalk()))
    const bin = motion.bin ?? new Uint8Array()
    const views = Array.isArray(motion.json.bufferViews) ? motion.json.bufferViews : []
    const json = {
      ...motion.json,
      bufferViews: [...views, { buffer: 0, byteOffset: bin.length, byteLength: PNG.length }],
      buffers: [{ byteLength: bin.length + PNG.length }],
      images: [{ bufferView: views.length, mimeType: 'image/png' }],
    }
    await fs.write(SOURCE, glb(json, [bin, PNG]))
    await opened(PNG_PATH)
    stroke(PNG_PATH)

    await Promise.all([
      runAction('image.save', { path: PNG_PATH }),
      addNotify({ model: MANIFEST, file: SOURCE, clip: 0 }, 0.1, 'step'),
    ])

    const bytes = await fs.read(SOURCE)
    expect(imagesIn(bytes)[0]).toEqual(FLAT)
    expect(readMotion(bytes).clips[0]?.notifies?.map(one => one.name)).toEqual(['step'])
  })

  it('writes nothing over an image of another kind now, and stays unsaved', async () => {
    await opened(PNG_PATH)
    stroke(PNG_PATH)
    // The model replaced meanwhile: its first image is a JPEG now.
    const replaced = withGltfJson(crate(), json => ({
      ...json,
      images: [
        { bufferView: 0, mimeType: 'image/jpeg' },
        ...(Array.isArray(json.images) ? json.images.slice(1) : []),
      ],
    }))
    await fs.write(SOURCE, replaced)

    const answer = await runAction('image.save', { path: PNG_PATH })

    expect(answer).toMatchObject({ ok: false, error: expect.stringContaining('image/jpeg now') })
    expect(await fs.read(SOURCE)).toEqual(replaced)
    expect(rebuilt).not.toHaveBeenCalled()
    expect(DOCUMENT_KIND_SPECS.image.dirty?.is(PNG_PATH)).toBe(true)
  })

  it('writes nothing when no compile can run, and stays unsaved', async () => {
    const before = await fs.read(SOURCE)
    await opened(PNG_PATH)
    stroke(PNG_PATH)
    refusal = 'No compiler here'

    const answer = await runAction('image.save', { path: PNG_PATH })

    expect(answer).toMatchObject({ ok: false, error: expect.stringContaining('No compiler here') })
    expect(await fs.read(SOURCE)).toEqual(before)
    expect(DOCUMENT_KIND_SPECS.image.dirty?.is(PNG_PATH)).toBe(true)
  })

  it('writes a model nothing was compiled from, and compiles nothing', async () => {
    // Its settings and its cache: a cache beside its source alone is still its model.
    await fs.remove('Models/Crate')
    await opened(PNG_PATH)
    stroke(PNG_PATH)

    await runAction('image.save', { path: PNG_PATH })

    expect(imagesIn(await fs.read(SOURCE))[0]).toEqual(FLAT)
    expect(rebuilt).not.toHaveBeenCalled()
  })

  it('is not read again when its model is written around it, its bytes as they were', async () => {
    await opened(PNG_PATH)
    stroke(PNG_PATH)
    await runAction('image.save', { path: PNG_PATH })
    const generation = canvasEntryOf(PNG_PATH)?.generation

    // A material renamed, as the character tab saves one: the image's bytes are the same.
    await fs.write(
      SOURCE,
      withGltfJson(await fs.read(SOURCE), json => ({ ...json, materials: [{ name: 'Box' }] })),
    )
    await rereadSettled(PNG_PATH)

    expect(canvasEntryOf(PNG_PATH)?.generation).toBe(generation)
    expect(canvasEntryOf(PNG_PATH)?.history.past).toHaveLength(1)
  })

  it('has the picture beside a .gltf read again in its own tab once a save wrote it', async () => {
    const model = 'Imports/Chest.gltf'
    const picturePath = 'Imports/maps/wood.png'
    const text = JSON.stringify({ asset: { version: '2.0' }, images: [{ uri: 'maps/wood.png' }] })
    await fs.write(model, new TextEncoder().encode(text))
    await fs.write(picturePath, PNG)
    const path = `${model}#images/0.png`
    await opened(picturePath)
    await opened(path)
    const generation = canvasEntryOf(picturePath)?.generation
    stroke(path)

    await runAction('image.save', { path })

    expect(await fs.read(picturePath)).toEqual(FLAT)
    expect(canvasEntryOf(picturePath)?.generation).not.toBe(generation)
  })

  it('reads its model once for all its images held, when the model is written from outside', async () => {
    await opened(PNG_PATH)
    await opened(JPEG_PATH)
    const read = vi.spyOn(fs, 'read')

    await fs.write(SOURCE, crate(picture(2, 2, 90)))
    await Promise.all([rereadSettled(PNG_PATH), rereadSettled(JPEG_PATH)])

    expect(read.mock.calls.filter(([path]) => path === SOURCE)).toHaveLength(1)
  })

  it('is read again when its model is written from outside, and not after its own save', async () => {
    await opened(PNG_PATH)
    const generation = canvasEntryOf(PNG_PATH)?.generation

    await fs.write(SOURCE, crate(picture(2, 2, 90)))
    await rereadSettled(PNG_PATH)

    expect(canvasEntryOf(PNG_PATH)?.generation).not.toBe(generation)
    mountTab(PNG_PATH)
    stroke(PNG_PATH)
    const saved = canvasEntryOf(PNG_PATH)?.generation
    await runAction('image.save', { path: PNG_PATH })
    await rereadSettled(PNG_PATH)
    expect(canvasEntryOf(PNG_PATH)?.generation).toBe(saved)
  })

  it('is exported beside its model, never into a folder named after its path', async () => {
    await opened(PNG_PATH)

    const answer = await runAction('image.exportPng', { path: PNG_PATH })

    expect(answer).toMatchObject({ ok: true, data: { path: 'Models/Crate 0.png' } })
    expect(await fs.read('Models/Crate 0.png')).toEqual(FLAT)
  })

  // A model's image is no file: its slices and their atlas land beside the model, named after both.
  it('exports its slices beside its model, never into a folder named after its path', async () => {
    await opened(PNG_PATH)
    await runAction('image.addSlice', {
      path: PNG_PATH,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      name: 'a',
    })

    const answer = await runAction('image.exportSlices', { path: PNG_PATH })

    expect(answer).toMatchObject({
      ok: true,
      data: { atlas: 'Models/Crate 0.slices.json', files: ['Models/Crate 0-a.png'] },
    })
    const atlas = JSON.parse(new TextDecoder().decode(await fs.read('Models/Crate 0.slices.json')))
    expect(atlas.slices.a.file).toBe('Crate 0-a.png')
    expect(await fs.stat('Models/Crate.glb#images')).toBeNull()
  })

  it('follows its model when the model is renamed', async () => {
    await opened(PNG_PATH)
    stroke(PNG_PATH)

    followOpenDocuments([{ from: SOURCE, to: 'Models/Box.glb' }], null, [])

    expect(canvasEntryOf(PNG_PATH)).toBeNull()
    expect(DOCUMENT_KIND_SPECS.image.dirty?.is('Models/Box.glb#images/0.png')).toBe(true)
  })

  // Its folder renamed, the `.gltf` names the picture beside it where it went: a write there is
  // the one that reads it again, and a save marks that one as its own.
  it('follows the picture beside its .gltf when the model’s folder is renamed', async () => {
    const model = 'Imports/Chest/Chest.gltf'
    const text = JSON.stringify({ asset: { version: '2.0' }, images: [{ uri: 'maps/wood.png' }] })
    await fs.write(model, new TextEncoder().encode(text))
    await fs.write('Imports/Chest/maps/wood.png', PNG)
    await opened(`${model}#images/0.png`)

    movePicture(`${model}#images/0.png`, 'Imports/Trunk/Chest.gltf#images/0.png')

    expect(modelPicturesIn('Imports/Trunk/maps/wood.png')).toEqual([
      'Imports/Trunk/Chest.gltf#images/0.png',
    ])
    expect(modelPicturesIn('Imports/Chest/maps/wood.png')).toEqual([])
  })
})

describe('a game exported with a model image unsaved', () => {
  /** What the model's compiled manifest held when the game was packed. */
  let packed: string | null = null

  beforeEach(async () => {
    packed = null
    // A scene of the project places the model: the game packs it.
    await fs.write('Scenes/Main.scene.json', JSON.stringify({ actors: [{ source: MANIFEST }] }))
    useProjectStore.setState({
      record: { id: 'project', name: 'project', storage: fs.storage, created: 0, opened: 0 },
    })
    useCompileStore.setState({ jobs: [] })
    // The model's compile starts, as compile.rebuild starts one; the test ends it.
    rebuilt.mockImplementation((model: string) => {
      const job = compileJob('job-1', 'compiling', { source: SOURCE, target: model })
      useCompileStore.setState(state => ({ jobs: [job, ...state.jobs] }))
      return { id: job.id }
    })
    exporting.buildGame.mockReset().mockImplementation(async () => {
      packed = decoder.decode(await fs.read(MANIFEST))
      return { files: new Map(), scripts: [], content: 0, runtime: 0, notes: [] }
    })
    exporting.folder.mockReset().mockReturnValue(memoryFileSystem())
    vi.stubGlobal('showDirectoryPicker', async () => ({ name: 'Out' }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    useCompileStore.setState({ jobs: [] })
  })

  /** Each export, asked to save first. */
  const EXPORTS: [string, Record<string, unknown>][] = [
    ['export.game', { saveFirst: true, download: false }],
    ['export.gameToFolder', { saveFirst: true }],
  ]

  // Saved first, its model compiles again: the game packs it once that compile has written it.
  for (const [action, input] of EXPORTS) {
    it(`waits, in ${action}, for the compile its save started, and packs the new model`, async () => {
      await opened(PNG_PATH)
      stroke(PNG_PATH)

      const exported = runAction(action, input, 'mcp')
      await vi.waitFor(() => expect(jobById('job-1')).toBeDefined())
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(exporting.buildGame).not.toHaveBeenCalled()
      await fs.write(MANIFEST, '{"new":true}')
      patchJob('job-1', { state: 'done' })

      expect(await exported).toMatchObject({ ok: true })
      expect(packed).toBe('{"new":true}')
    })
  }
})
