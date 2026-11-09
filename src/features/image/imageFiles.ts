import { markOf } from '@/core/history'
import { messageOf } from '@shared/guards'
import {
  decodeFloatPicture,
  encodeFloatPicture,
  floatFormatOf,
  floatHeaderOf,
  isFloatFile,
  type FloatFile,
  type FloatFormat,
  type FloatHeader,
  type FloatImage,
} from '@shared/domain/floatPicture'
import { meanGrid, meanStraight } from '@shared/domain/meanGrid'
import { layersFileOf, type OraStack } from '@shared/domain/openRaster'
import { hexDigest } from '@shared/bytes'
import { pictureKindOf } from '@shared/domain/pictureKind'
import {
  mergedPictureOf,
  openRasterStackOf,
  packOpenRaster,
  unpackOpenRaster,
} from '@shared/domain/openRasterFile'
import type { LayerPixels } from '@/engines/canvas/CanvasEngine'
import { drawingOf, pngOf, PNG, type PictureEncoding } from '@/helpers/pictureEncoding'
import { RefusalForPerson } from '@/core/actions/registry'
import { addRowsLinear } from '@/runtime/sky/grading'
import {
  DEFAULT_CANVAS,
  pixelLayer,
  type CanvasState,
  type Layer,
} from '@/engines/canvas/canvasState'
import { canvasFromOra, oraStackOf, oraSurfacesOf } from '@/engines/canvas/oraDocument'
import type { Size } from '@/engines/core/geometry'
import { freePath, splitName } from '@/features/content/fileOps'
import { onDisk, sameBytes, takenWith } from '@/project/fileOps'
import { i18n } from '@/i18n/i18n'
import { isFloatPicture } from '@/model/project'
import {
  canvasEntryOf,
  forgetCanvas,
  holdCanvas,
  isCanvasDirty,
  markCanvasSaved,
  moveCanvas,
  useCanvases,
} from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { writeLog } from '@/stores/editor'
import { fileRevision, projectFs } from '@/stores/project'
import { basename, dirname, extname, joinPath, type FileEntry, type FileSystem } from '@/vfs/types'
import { modelImageFile, isModelImage, modelImageOf } from '@/model/modelImage'
import { followPicture, readyCanvasHost } from './canvasHosts'
import { drawsPlain } from './layerRules'
import type { Recompiled } from '@/features/character/sourceFile'
import { modelPictureKind, readModelPicture, writeModelPicture } from './modelPictures'
import { LOSSY_QUALITY } from '@/helpers/pictureEncoding'
import { pictureSizeOf } from './pictureSize'

/**
 * A picture of the project as the image editor reads and writes it. ADS keeps an image document
 * apart from the picture it edits; here the picture IS the document: ⌘S writes it back as a PNG,
 * so what wears it — a material, a sky, a GUI — follows, and what a PNG cannot hold (layers,
 * guides, a moved layer) goes into an OpenRaster `<name>.ora` beside it, which reopens with it.
 */

/**
 * Whether ⌘S writes a PNG beside the picture rather than over it: only a PNG is written back — and
 * a model's image, into its model in its own kind, and a float picture (`.hdr`, `.exr`), in its own
 * format and depth, which a PNG would cut to bytes.
 */
export const savesBeside = (path: string): boolean =>
  extname(path) !== '.png' && !isModelImage(path) && !isFloatPicture(path)

/**
 * How a save writes `state`, a picture at `path` — decided here, once, from the picture, never from
 * the name alone:
 * - `encoding`: a float picture in its own format (`encodeFloatPicture`: a `.hdr`, an `.exr`), a
 *   picture of bytes as a PNG;
 * - `refused`: why it cannot be saved under that name, the picture renamed since it was read — a sky
 *   saved as a `.png` would lose its light past 1, bytes saved as a `.hdr` would be read as light;
 *   renaming it back saves it;
 * - `beside`: a PNG beside the picture rather than over it (`savesBeside`);
 * - `layered`: an OpenRaster beside the PNG landed at `png`, never for a float picture
 *   (`needsLayers`);
 * - `told`: what the log says once its file is written, of what its flatten held.
 */
type SavePlan = {
  encoding: PictureEncoding | FloatFormat
  refused: string | null
  beside: boolean
  layered: (png: string) => boolean
  told: (path: string, file: FloatFile | null) => void
}

function savePlanOf(state: CanvasState, path: string): SavePlan {
  const format = floatFormatOf(extname(path))
  const kind = extname(path) || 'file'
  if (state.depth)
    return {
      encoding: format ?? 'exr',
      refused: format
        ? null
        : `${path} holds light in floats, past 1, which a ${kind} cuts to bytes: rename it .hdr or .exr to save it`,
      beside: false,
      layered: () => false,
      told: (at, file) => toldFloatSave(state, at, format, file),
    }
  return {
    encoding: PNG,
    refused: format
      ? `${path} holds bytes, not light in floats, which a ${kind} holds: rename it .png to save it`
      : null,
    beside: savesBeside(path),
    layered: png => needsLayers(state, png),
    told: () => undefined,
  }
}

/**
 * A picture's file name without its extension: what its one layer is called when it is read flat,
 * and the name a file written beside it starts from.
 */
export const stemOf = (path: string): string => splitName(basename(path))[0]

/**
 * `path`, or the first name after it, where a new picture can be written: no file there, nor where
 * the layers it may keep beside it go (`layersFileOf`) — a `.ora` standing there is someone else's,
 * which its first layered save would write over.
 */
export const freePicture = (path: string): Promise<string> =>
  freePath(
    takenWith(onDisk(projectFs()), async place => {
      const layers = layersFileOf(place)
      return layers ? [layers] : []
    }),
    path,
  )

/**
 * A path beside `path`, under its name with `extension`, where a new picture can be written
 * (`freePicture`): `Wall.jpg` saved is `Wall.png`, exported `Wall 2.png` when that one is taken.
 */
export function freeBeside(path: string, extension: string): Promise<string> {
  const { folder, stem } = madeBeside(path)
  return freePicture(joinPath(folder, `${stem}${extension}`))
}

/**
 * Where what is made of a picture lands, and the stem it is named after: beside it, after it — a
 * model's image, which is no file, beside its model, named after both.
 */
export function madeBeside(path: string): { folder: string; stem: string } {
  const image = modelImageOf(path)
  if (!image) return { folder: dirname(path), stem: stemOf(path) }
  return { folder: dirname(image.model), stem: `${stemOf(image.model)} ${image.index}` }
}

/**
 * The largest side a picture has, fixed: 2048 — a game's texture, a sky of 2048 × 1024. A surface
 * is picture-sized and there is one per layer, and its undo, its styles and its selection are held
 * at that size: 16 MiB a layer in bytes, 64 in floats, so a picture of twenty layers and its undo
 * fit the card, and nothing on the way needs a mode of its own for larger ones. A larger file
 * opens only reduced, asked for (`image.open { reduce: true }`), and stays unsaved until ⌘S.
 */
export const MAX_PICTURE_SIDE = 2048

/**
 * A picture's size off its header, without decoding a pixel (`pictureSizeOf`); a GIF, an AVIF or a
 * header it cannot read through the browser.
 */
async function measurePicture(bytes: Uint8Array<ArrayBuffer>): Promise<Size> {
  const read = pictureSizeOf(bytes)
  if (read) return read
  const bitmap = await bitmapOf(bytes)
  const size = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  return size
}

/**
 * A file as a save or a reading of ours left it: in which project's files, where, the editor's
 * count of its writes, its size and its time.
 */
type Stamp = { fs: FileSystem; path: string; revision: number; size: number; modified: number }

const stampOf = (fs: FileSystem, path: string, { size, modified }: FileEntry): Stamp => ({
  fs,
  path,
  revision: fileRevision(path),
  size,
  modified,
})

/** `path` stamped as it stands now, once it was written. */
async function stampNow(fs: FileSystem, path: string): Promise<Stamp | null> {
  const entry = await fs.stat(path)
  return entry?.kind === 'file' ? stampOf(fs, path, entry) : null
}

/** Whether `entry`, what stands at `path`, is still the file `stamp` was taken of. */
const stillStamped = (
  stamp: Stamp | undefined,
  fs: FileSystem,
  path: string,
  entry: FileEntry | null,
): boolean =>
  entry?.kind === 'file' &&
  stamp?.fs === fs &&
  stamp.path === path &&
  stamp.revision === fileRevision(path) &&
  stamp.size === entry.size &&
  stamp.modified === entry.modified

/**
 * The layers files that are pictures' own, by path: written by a save of ours, or read as the
 * layers of the PNG beside them — a save writes over or takes away only those (`layersThere`).
 */
const ownLayers = new Map<string, Stamp>()

/** The layers file beside `path`, and what stands there; null when nothing does. */
async function layersBeside(path: string): Promise<{ file: string; entry: FileEntry } | null> {
  const file = layersFileOf(path)
  const entry = file ? await projectFs().stat(file) : null
  return file && entry ? { file, entry } : null
}

/**
 * The container at `file` when it describes `png`, the picture beside it: the flatten a save
 * writes into the container is the PNG's own bytes, so a PNG painted over since — by another tool,
 * an agent, a generator — no longer matches, and the container describes a picture not there. Its
 * flatten alone is unzipped to tell.
 */
async function matching(file: string, png: Uint8Array): Promise<Uint8Array | null> {
  const container = await projectFs().read(file)
  const merged = mergedPictureOf(container)
  return merged && sameBytes(merged, png) ? container : null
}

/**
 * The stack of the container `bytes`, its surfaces left zipped; null for one nothing can read —
 * no reason to refuse the picture it sits beside.
 */
function stackIn(bytes: Uint8Array): OraStack | null {
  try {
    return openRasterStackOf(bytes)
  } catch {
    return null
  }
}

/** What a picture's file reads as: its stack, and the pixels its engine will draw. */
type ReadPicture = { state: CanvasState; pixels: LayerPixels[] }

/**
 * The layers kept beside a PNG, when they are what the PNG shows (`matching`) — without their
 * pixels when `stackOnly`, which unzips the stack alone.
 */
async function layeredBeside(
  path: string,
  bytes: Uint8Array,
  { stackOnly, reduce }: Reading,
): Promise<ReadPicture | null> {
  const beside = await layersBeside(path)
  if (beside?.entry.kind !== 'file') return null
  const container = await matching(beside.file, bytes)
  const stack = container && stackIn(container)
  if (!container || !stack) return null
  // Past the largest side, its layers are not held — told off its stack, before one is unpacked:
  // reduced, it opens as the picture it shows — its texts and shapes would not survive a scale —,
  // the container left as it is beside it, and no save takes it for the picture's own.
  if (tooLarge(stack)) {
    if (reduce) return null
    throw new PictureTooLarge(path, { width: stack.width, height: stack.height })
  }
  let read: ReadPicture
  try {
    read = canvasFromOra(stackOnly ? { stack, surfaces: [] } : unpackOpenRaster(container))
  } catch {
    return null
  }
  ownLayers.set(beside.file, stampOf(projectFs(), beside.file, beside.entry))
  return read
}

/**
 * The stack alone of a picture's file — what `image.get` answers of one not open: every layer's
 * pixels are left zipped in its `.ora`.
 */
export async function readPictureStack(path: string): Promise<CanvasState> {
  return (await readPicture(path, { stackOnly: true })).state
}

/**
 * What a model image held for painting was last read or saved as: the picture beside a `.gltf`
 * that keeps it, when one does — a write of it from outside reads the image again
 * (`modelPicturesIn`), as a write of the model does —, the digest of its bytes: a write of the
 * model that leaves them as they were (a material saved) does not read it again over its undo
 * steps — and the name its model gives it, which its one layer takes (`flatLayerName`).
 */
type ModelRead = { beside: string | null; digest: string; name: string }

const modelReads = new Map<string, ModelRead>()

/**
 * A picture read as a stack, with what its model said of it when it is a model's image, and the
 * size its file has when it was read reduced (`flatStack`), else null.
 */
type Read = ReadPicture & { model: ModelRead | null; reduced: Size | null }

/** A model's image read out of its model now, with what tells a later read whether it changed. */
async function readModelImage(path: string) {
  const picture = await readModelPicture(path)
  const model: ModelRead = {
    beside: picture.beside,
    digest: await hexDigest(picture.bytes),
    name: picture.name ?? stemOf(path),
  }
  return { picture, model }
}

/** A model's image as a stack: one layer holding its bytes, named as its model names it. */
async function modelStack(
  path: string,
  bytes: Uint8Array<ArrayBuffer>,
  model: ModelRead,
  reduce = false,
): Promise<Read> {
  return { ...(await flatStack(path, bytes, model.name, reduce)), model }
}

/**
 * The name a picture's one layer takes, as reading its file names it: a model's image as its model
 * names it, any other picture after its file.
 */
export const flatLayerName = (path: string): string => modelReads.get(path)?.name ?? stemOf(path)

/** A picture file's bytes, on a buffer of their own, as a `Blob` the engine makes of them takes. */
async function fileBytes(path: string): Promise<Uint8Array<ArrayBuffer>> {
  const file = await projectFs().read(path)
  // Copied only off a shared buffer.
  return file.buffer instanceof ArrayBuffer
    ? new Uint8Array(file.buffer, file.byteOffset, file.byteLength)
    : new Uint8Array(file)
}

/**
 * A picture past the largest side (`MAX_PICTURE_SIDE`), refused as it opens, with its size: the
 * person's tab offers to open it reduced, an agent is told how (`image.open { reduce: true }`).
 */
export class PictureTooLarge extends RefusalForPerson {
  constructor(
    readonly path: string,
    readonly size: Size,
  ) {
    super(
      `${path} is ${size.width} × ${size.height}: the image editor holds pictures up to ${MAX_PICTURE_SIDE} pixels a side. Open it reduced with image.open { path: "${path}", reduce: true }: it is held unsaved at the largest size that fits, and only image.save writes it over the file`,
      [
        i18n.t('image.tooLarge', {
          width: size.width,
          height: size.height,
          max: MAX_PICTURE_SIDE,
        }),
      ],
    )
  }
}

/** Whether `size` is past the largest side a picture has (`MAX_PICTURE_SIDE`). */
export const tooLarge = ({ width, height }: Size): boolean =>
  width > MAX_PICTURE_SIDE || height > MAX_PICTURE_SIDE

/** The largest size of `size`'s proportions within the largest side: a reduced picture's. */
export function fittedSize({ width, height }: Size): Size {
  const scale = Math.min(1, MAX_PICTURE_SIDE / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** The picture `bytes` decoded by the browser — at `size` when given, resized in high quality. */
const bitmapOf = (bytes: Uint8Array<ArrayBuffer>, size?: Size): Promise<ImageBitmap> =>
  createImageBitmap(
    new Blob([bytes]),
    size && { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' },
  )

/**
 * A float picture's light — premultiplied, as its file holds it (`decodeFloatPicture`) — reduced to
 * `size` in linear light, its alpha averaged with it, and straight, as a save takes it
 * (`meanStraight`). A Radiance file is opaque, and stays so.
 */
function reducedLight(light: FloatImage, { width, height }: Size): FloatImage {
  const grid = meanGrid(light.width, light.height, width, height)
  addRowsLinear(grid, light)
  return meanStraight(grid)
}

/**
 * `bytes`, a picture past the largest side, decoded already reduced to the largest size that fits
 * (`fittedSize`): a picture of bytes by the browser as it decodes it (`bitmapOf`), never whole; a
 * float picture decoded, reduced in linear light (`reducedLight`) and written again in its own
 * format, laid out afresh at its new size, for the engine to decode.
 */
async function reducedBytes(
  bytes: Uint8Array<ArrayBuffer>,
  header: Size & Partial<FloatHeader>,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; size: Size }> {
  const size = fittedSize(header)
  if (header.depth) {
    const light = reducedLight(decodeFloatPicture(bytes), size)
    const format = header.exr ? 'exr' : 'rgbe'
    return { bytes: encodeFloatPicture(format, { ...light, depth: header.depth }).bytes, size }
  }
  const bitmap = await bitmapOf(bytes, size)
  try {
    const { canvas, context } = drawingOf(size.width, size.height)
    context.drawImage(bitmap, 0, 0)
    return { bytes: await pngOf(canvas), size }
  } finally {
    bitmap.close()
  }
}

/**
 * The picture `source` of the project decoded for a layer born from it (Place, a model's answer):
 * past the largest side, already reduced to fit it, never whole on the card — its file read once,
 * the engine loading nothing more. Null for one whose size its header does not say, which the
 * engine then loads as it is.
 */
export async function fittedPicture(source: string): Promise<ImageBitmap | null> {
  const bytes = await fileBytes(source)
  const size = pictureSizeOf(bytes)
  if (!size) return null
  return bitmapOf(bytes, tooLarge(size) ? fittedSize(size) : undefined)
}

/** How a picture is read: its stack alone (`readPictureStack`); reduced past the largest side. */
type Reading = { stackOnly?: boolean; reduce?: boolean }

/**
 * One layer holding the picture `bytes`, named `name`. Past the editor's largest side it is refused
 * (`PictureTooLarge`) — unless `reduce`, decoded then already reduced (`reducedBytes`): `reduced`
 * gives the file's own size, and the picture is held unsaved, its file untouched until a save.
 */
async function flatStack(
  path: string,
  bytes: Uint8Array<ArrayBuffer>,
  name: string,
  reduce = false,
): Promise<ReadPicture & { reduced: Size | null }> {
  // Floats a channel when the file holds them, its depth and layout off its header (the engine
  // decodes its pixels itself); its size alone of any other picture.
  const header: Size & Partial<FloatHeader> = isFloatFile(bytes)
    ? floatHeaderOf(bytes)
    : await measurePicture(bytes)
  const reduced = tooLarge(header) ? { width: header.width, height: header.height } : null
  if (reduced && !reduce) throw new PictureTooLarge(path, header)
  const held = reduced ? await reducedBytes(bytes, header) : { bytes, size: header }
  const { depth, exr } = header
  const layer = pixelLayer('layer-1', name)
  return {
    state: {
      ...DEFAULT_CANVAS,
      width: held.size.width,
      height: held.size.height,
      layers: [layer],
      activeLayerId: layer.id,
      ...(depth ? { depth } : {}),
      // Its layout names the size it was read at: a reduced one is laid out afresh as it is saved.
      ...(exr && !reduced ? { exr } : {}),
    },
    pixels: [{ layerId: layer.id, mask: false, data: held.bytes }],
    reduced,
  }
}

/**
 * A picture read as a stack: its file's layers when a matching `.ora` sits beside, else one
 * layer. A model's image keeps no layers — the model holds the picture alone —, its layer named as
 * the model names it.
 */
async function readPicture(path: string, reading: Reading = {}): Promise<Read> {
  if (isModelImage(path)) {
    const { picture, model } = await readModelImage(path)
    return modelStack(path, picture.bytes, model, reading.reduce)
  }
  const bytes = await fileBytes(path)
  const layered = await layeredBeside(path, bytes, reading)
  if (layered) return { ...layered, model: null, reduced: null }
  return { ...(await flatStack(path, bytes, stemOf(path), reading.reduce)), model: null }
}

/** The openings under way, by path: two callers asking at once read the file once. */
const opening = new Map<string, Promise<void>>()

/** The pictures whose tab went while their file was being read: nothing is left to hold them for. */
const letGo = new Set<string>()

/**
 * The pictures held reduced (`image.open { reduce: true }`) and not saved since: the layers file
 * beside one describes the file at its own size, which its first save leaves where it is — a flat
 * save took it away as stale, and every full-size layer with it.
 */
const readReduced = new Set<string>()

/**
 * `path` held as read now: reduced, or at its own size. Reduced, the layers file beside it is no
 * longer taken for its own (`ownLayers`), even one a save of ours wrote: it describes the file.
 */
function heldReduced(path: string, reduced: Size | null): void {
  if (!reduced) return void readReduced.delete(path)
  readReduced.add(path)
  const layers = layersFileOf(path)
  if (layers) ownLayers.delete(layers)
}

/**
 * Holds `path` as its file says, unless it is held already. Past the largest side it is refused
 * (`PictureTooLarge`) — unless `reduce`: held then at the largest size that fits, unsaved, its
 * file written only by a save.
 */
export function ensurePicture(path: string, reduce = false): Promise<void> {
  letGo.delete(path)
  if (canvasEntryOf(path)) return Promise.resolve()
  const known = opening.get(path)
  if (known) return known
  const read = (async () => {
    const { state, pixels, model, reduced } = await readPicture(path, { reduce })
    if (letGo.has(path)) return
    holdCanvas(path, state, pixels, { unsaved: reduced !== null })
    heldReduced(path, reduced)
    if (model) modelReads.set(path, model)
  })()
  opening.set(path, read)
  void read.finally(() => opening.delete(path)).catch(() => undefined)
  return read
}

/** The pictures whose tab went in this commit: let go once it is over. */
const leaving = new Set<string>()

/**
 * The picture's tab went: the stack and its engine are let go — the file is read again the next
 * time it is opened. Once the commit is over, not at once: a tab mounted again in the same commit
 * (React mounts an effect twice in development) or laid down again under its moved file keeps it.
 */
export function releasePicture(path: string): void {
  leaving.add(path)
  queueMicrotask(() => {
    if (!leaving.delete(path)) return
    letGo.add(path)
    modelReads.delete(path)
    readReduced.delete(path)
    forgetCanvas(path)
    useCanvasViews.getState().forget(path)
  })
}

/** A tab shows the picture again before its release ran: it keeps it. */
export function keepPicture(path: string): void {
  leaving.delete(path)
  letGo.delete(path)
}

/** Whether the stack is one plain layer and no guides, paths or slices: what a flat picture holds. */
const isOnePlainLayer = (state: CanvasState): boolean =>
  plainLayerOf(state) !== null && holdsNoMore(state)

/** Whether the stack holds nothing past its layers — no guide, path or slice. */
const holdsNoMore = ({ guides, paths, slices }: CanvasState): boolean =>
  guides.length === 0 && paths.length === 0 && slices.length === 0

/**
 * Whether a save to `path` needs the `.ora` beside the PNG: unless the PNG alone gives the stack
 * back as it is (`readPicture`) — one plain layer, unlocked, named after the file, no guides,
 * paths or slices. Anything else would be lost on reopening. A float picture never takes one
 * (`savePlanOf`): an OpenRaster holds PNG layers, bytes, and its layers are merged into its own file.
 */
export function needsLayers(state: CanvasState, path: string): boolean {
  const only = plainLayerOf(state)
  const asRead =
    only !== null &&
    holdsNoMore(state) &&
    only.name === stemOf(path) &&
    !Object.values(only.locked).some(Boolean)
  return !asRead
}

/**
 * What a float picture's save changed or left out, said: its layers merged in its file, one layer
 * of light, which keeps nothing apart; its paths and slices, which neither file holds and no `.ora`
 * keeps beside it; the channels of its `.exr` the editor does not read (a depth, a render pass),
 * which it cannot write back; its transparency — an `A` channel its `.exr` gained, or lost in a
 * `.hdr`, which holds none.
 */
function toldFloatSave(
  state: CanvasState,
  path: string,
  format: FloatFormat | null,
  file: FloatFile | null,
): void {
  if (!plainLayerOf(state)) writeLog('info', 'image', i18n.t('image.savedFlatFloat', { path }))
  if (state.paths.length > 0 || state.slices.length > 0)
    writeLog('warning', 'image', i18n.t('image.savedWithoutVectors', { path }))
  const dropped = format === 'exr' ? (state.exr?.dropped ?? []) : []
  if (dropped.length > 0)
    writeLog(
      'warning',
      'image',
      i18n.t('image.savedWithoutChannels', { path, channels: dropped.join(', ') }),
    )
  if (!file?.transparent) return
  if (format === 'rgbe') writeLog('warning', 'image', i18n.t('image.savedAlphaLost', { path }))
  const alpha = state.exr?.channels.some(({ from }) => from === 3) ?? true
  if (format === 'exr' && !alpha)
    writeLog('info', 'image', i18n.t('image.savedAlphaAdded', { path }))
}

/**
 * The picture's one layer when it is no more than its pixels — what a file of one picture keeps
 * whole; null when a save merges, or leaves out, something.
 */
function plainLayerOf({ layers }: CanvasState): Layer | null {
  const [only, ...rest] = layers
  // A style switched off draws nothing, and a flat file keeps nothing of it either.
  const plain = only !== undefined && rest.length === 0 && drawsPlain(only) && !only.styles
  return plain ? only : null
}

/** The files a save of the editor's own is writing, while it writes: not read back over the work. */
const writing = new Set<string>()

/**
 * What each save wrote, by the bytes it wrote: the flatten's own, handed back by its cache while
 * nothing drawn changes (`flatten`) — and let go with them.
 */
const written = new WeakMap<Uint8Array, Stamp>()

/**
 * Whether `path` still holds `bytes` as a save of ours wrote them: written again, the same picture
 * would send every material, sky and GUI wearing it to load it again, and its thumbnail with them.
 */
const stillHolds = async (fs: FileSystem, path: string, bytes: Uint8Array): Promise<boolean> =>
  stillStamped(written.get(bytes), fs, path, await fs.stat(path))

/**
 * Whose the layers file beside a PNG is, read before a save writes the PNG over: none; the
 * picture's own — written or read by us and untouched since (`ownLayers`), or one whose flatten is
 * the PNG there (`matching`); or someone else's, which a save neither writes over nor takes away.
 */
async function layersThere(png: string): Promise<'none' | 'own' | 'theirs'> {
  const beside = await layersBeside(png)
  if (!beside) return 'none'
  const { file, entry } = beside
  const fs = projectFs()
  if (stillStamped(ownLayers.get(file), fs, file, entry)) return 'own'
  if (entry.kind !== 'file' || (await fs.stat(png))?.kind !== 'file') return 'theirs'
  return (await matching(file, await fs.read(png))) ? 'own' : 'theirs'
}

/**
 * Why a save writes a PNG beside the picture rather than over it: the picture is not a PNG, or its
 * layers would go over someone else's `.ora`.
 */
type Beside = 'format' | 'layers'

/** Where a save of a picture lands before its stack is taken: the PNG, and the `.ora` there. */
type SavePlace = { path: string; beside: Beside | null; layers: 'none' | 'own' | 'theirs' }

/** Over a PNG, or beside any other picture under a name free for the PNG and its layers alike. */
async function savePlace(path: string, beside: boolean): Promise<SavePlace> {
  if (!beside) return { path, beside: null, layers: await layersThere(path) }
  return { path: await freeBeside(path, '.png'), beside: 'format', layers: 'none' }
}

/** What a save writes: the PNG, the `.ora` beside it when a PNG cannot hold the stack, and why beside. */
type PlannedSave = {
  path: string
  layers: string | null
  beside: Beside | null
  /** The layers file the picture's last save left, which a flat save takes away. */
  stale: string | null
}

/**
 * What a save at `place` writes, its stack in layers or not: a flat one takes away the layers file
 * its last save wrote, or reopening would bring back the layers and guides just thrown away — but
 * for a picture held reduced (`readReduced`), whose layers are the file's at its own size.
 * Layers that would go over someone else's `.ora` send the PNG beside `source`, under a name free
 * for both.
 */
async function plannedAt(place: SavePlace, source: string, layered: boolean): Promise<PlannedSave> {
  if (layered && place.layers === 'theirs') {
    const path = await freeBeside(source, '.png')
    return { path, layers: layersFileOf(path), beside: 'layers', stale: null }
  }
  const layers = layersFileOf(place.path)
  return {
    path: place.path,
    layers: layered ? layers : null,
    beside: place.beside,
    stale: !layered && place.layers === 'own' && !readReduced.has(source) ? layers : null,
  }
}

/**
 * Where a save of `path` holding `state` lands — the PNG itself, or a PNG beside it under a name no
 * file holds yet — and the `.ora` it writes beside that PNG when `state` needs one.
 */
export async function plannedSave(path: string, state: CanvasState): Promise<PlannedSave> {
  // Into its model, in its own kind: no PNG beside, no layers kept.
  if (isModelImage(path)) return { path, layers: null, beside: null, stale: null }
  const plan = savePlanOf(state, path)
  const place = await savePlace(path, plan.beside)
  return plannedAt(place, path, plan.layered(place.path))
}

/**
 * Where a saved picture is held now, the PNG written, and the `.ora` beside it when one was; for a
 * model's image, the model written into and the compiles that followed (`modelPictures.ts`).
 */
type SavedPicture =
  | { path: string; png: string; layers: string | null }
  | { path: string; model: string; compiles: Recompiled[] }

/** The picture held at `at`, refused in the words of a save of `asked` when none is. */
function heldToSave(asked: string, at: string) {
  const entry = canvasEntryOf(at)
  if (!entry) throw new Error(`${asked} is not open in the image editor`)
  return entry
}

/** A flatten's bytes, refused when the tab could not draw them yet. */
function drawnToSave<T>(at: string, bytes: T | null): T {
  if (!bytes) throw new Error(`${at} could not be drawn: its tab has not finished opening`)
  return bytes
}

/** `run`, with `paths` marked as written by a save of ours: none of them is read back over it. */
async function whileWriting<T>(paths: readonly string[], run: () => Promise<T>): Promise<T> {
  for (const path of paths) writing.add(path)
  try {
    return await run()
  } finally {
    for (const path of paths) writing.delete(path)
  }
}

/**
 * A model's image written back into its model, in its own kind — a JPEG stays a JPEG — and the
 * model compiled again (`writeModelPicture`). The model holds the picture alone: a save of more
 * than one plain layer, or of guides, says once that they stay in the tab only. The model, and the
 * picture beside a `.gltf`, are marked as written: the model's other images open in tabs are not
 * read again over this save.
 */
async function saveModelPicture(path: string): Promise<SavedPicture> {
  // Followed after each wait, as any picture's save is: a model renamed meanwhile takes it along.
  const at = followPicture(path)
  const host = await readyCanvasHost(path)
  const entry = heldToSave(path, at())
  const mark = markOf(entry.history)
  const type = modelPictureKind(at())
  const bytes = drawnToSave(
    at(),
    await host.flatten(type === 'image/png' ? undefined : { type, quality: LOSSY_QUALITY }),
  )
  // A browser that cannot encode a kind answers a PNG instead, silently (WebP in Safari): the
  // model would hold one kind of picture where it says another.
  const made = pictureKindOf(bytes)
  if (made !== type)
    throw new Error(
      `${at()} was not saved: this browser encodes ${made ?? 'another kind of picture'} when asked for ${type}, which the model says its image is. Save it from a browser that encodes ${type} (Chrome, Edge, Firefox), or export the model with PNG textures.`,
    )
  if (!isOnePlainLayer(entry.state))
    writeLog('info', 'image', i18n.t('image.modelImageFlat', { path: at() }))
  const target = at()
  const model = modelImageFile(target)
  const held = modelReads.get(target)
  const beside = held?.beside
  const compiles = await whileWriting([target, model, ...(beside ? [beside] : [])], () =>
    writeModelPicture(target, bytes, () => markCanvasSaved(at(), mark)),
  )
  // What the model holds now is what was saved: a write around it later reads nothing again.
  const digest = await hexDigest(bytes)
  const name = held?.name ?? stemOf(at())
  if (canvasEntryOf(at())) modelReads.set(at(), { beside: beside ?? null, digest, name })
  // The picture beside a `.gltf` was written while marked ours: its own tab, and another model's
  // image of it, read it now — they would show, and save back, what it held before.
  if (beside)
    await Promise.all(
      [beside, ...modelPicturesIn(beside)].flatMap(held =>
        held === at() ? [] : [rereadPicture(held)],
      ),
    )
  return { path: at(), model, compiles }
}

/** What the log says of a save beside, by why, as it followed the PNG or stayed. */
const BESIDE_NOTES: Record<Beside, { followed: string; stays: string }> = {
  format: { followed: 'image.savedBeside', stays: 'image.savedBesideStays' },
  layers: { followed: 'image.savedBesideLayers', stays: 'image.savedBesideLayersStays' },
}

/**
 * Writes what the tab shows. A PNG is written over; any other picture gets a PNG beside it, which
 * the tab then follows — a JPEG is never written back, its compression would eat the edit — as a
 * PNG does whose layers would go over someone else's `.ora`. Waits for the tab's engine to hold
 * every layer: a picture still loading is never written. Answers where the picture is held once
 * saved (`path`) and what was written (`png`, `layers`).
 *
 * The disk is asked first; then the stack, its place in the history, the flatten and every
 * layer's pixels are taken in one turn, so an edit landing while the bytes are made is in none of
 * them and stays unsaved. The picture is followed after every wait: a rename landing meanwhile
 * moves it, and the save is planned, marked and followed from where it went — read at the path it
 * was asked for, the save failed as « not open », or wrote the PNG back where nothing holds it.
 */
export async function savePicture(path: string): Promise<SavedPicture> {
  if (isModelImage(path)) return saveModelPicture(path)
  const at = followPicture(path)
  const host = await readyCanvasHost(path)
  const asked = at()
  // The picture's depth, which no edit changes, says where it lands: the disk is asked first.
  const early = savePlanOf(heldToSave(path, asked).state, asked)
  if (early.refused) throw new Error(early.refused)
  let place = await savePlace(asked, early.beside)

  const entry = heldToSave(path, at())
  const mark = markOf(entry.history)
  const { state } = entry
  const plan = savePlanOf(state, asked)
  const layered = plan.layered(place.path)
  const { encoding } = plan
  // Asked in one turn, as the stack is: a stroke landing meanwhile is in neither.
  const [file, pixels] = await Promise.all([
    typeof encoding === 'string'
      ? host.flattenFloat(encoding)
      : host.flatten(encoding).then(bytes => bytes && { bytes, transparent: false }),
    layered ? host.pixelSnapshots() : [],
  ])
  const { bytes: merged } = drawnToSave(at(), file)
  if (at() !== asked) place = await savePlace(at(), plan.beside)
  const { path: target, layers, beside, stale } = await plannedAt(place, at(), layered)

  const fs = projectFs()
  await whileWriting([target], async () => {
    if (stale) await fs.remove(stale)
    if (!(await stillHolds(fs, target, merged))) {
      await fs.write(target, merged)
      const stamp = await stampNow(fs, target)
      if (stamp) written.set(merged, stamp)
    }
    if (layers) {
      const surfaces = oraSurfacesOf(pixels, merged)
      await fs.write(layers, packOpenRaster({ stack: oraStackOf(state, surfaces), surfaces }))
      const stamp = await stampNow(fs, layers)
      if (stamp) ownLayers.set(layers, stamp)
    }
  })
  // Written at its reduced size: what lies beside it from now on is told by matching its file.
  readReduced.delete(at())

  if (!beside) {
    markCanvasSaved(at(), mark)
    plan.told(target, file)
    return { path: at(), png: target, layers }
  }
  // The edits live in the new file now, and the picture follows it as it follows a rename —
  // history, tool, colours, view and tab with it; what named the source names it too once the
  // tab followed (`repoint`), and the person is told which file holds the work. Asked here, never
  // imported: the documents' kinds reach this file, and what a document follows its file by
  // reaches them.
  const { followDocument } = await import('@/features/shell/Document/documentFollow')
  const source = at()
  // Refused when a tab or a picture already stands at the PNG: the source stays where it is,
  // unsaved, and that is what is answered.
  const followed = followDocument('image', source, target)
  if (followed) markCanvasSaved(target, mark)
  const note = BESIDE_NOTES[beside]
  writeLog(
    followed ? 'info' : 'warning',
    'image',
    i18n.t(followed ? note.followed : note.stays, { source, path: target }),
  )
  if (followed) {
    // The picture is saved whatever comes of this: what failed is said, the save stands.
    try {
      await repoint(source, target)
    } catch (error) {
      writeLog(
        'warning',
        'image',
        i18n.t('image.repointFailed', { source, path: target, reason: messageOf(error) }),
      )
    }
  }
  return { path: followed ? target : source, png: target, layers }
}

/**
 * What named the source names the PNG its edits went to: every document of the project and every
 * one held, as a move rewrites them (`rewriteDocuments`, `followOpenDocuments`) — a texture saved
 * from a JPEG shows on the meshes, materials and skies that wore the JPEG. The source stays.
 */
async function repoint(source: string, target: string): Promise<void> {
  const [{ followerOf, rewriteDocuments }, { followOpenDocuments }] = await Promise.all([
    import('@/project/storedPaths'),
    import('@/features/shell/Document/documentFollow'),
  ])
  const fs = projectFs()
  const changes = [{ from: source, to: target }]
  const follow = await followerOf(fs, changes)
  if (!follow) return
  const rewritten = await rewriteDocuments(fs, changes, follow)
  followOpenDocuments(changes, follow, rewritten)
  if (rewritten.length > 0)
    writeLog(
      'info',
      'image',
      i18n.t('image.repointed', { count: rewritten.length, source, path: target }),
    )
}

/** What is held of a picture — stack, history, engine, tool and view — taken to where it moved. */
export function movePicture(from: string, to: string): void {
  moveCanvas(from, to)
  useCanvasViews.getState().move(from, to)
  const read = modelReads.get(from)
  modelReads.delete(from)
  if (read) modelReads.set(to, read)
  if (readReduced.delete(from)) readReduced.add(to)
}

/** Whether `path` is held with nothing unsaved and no save of ours writing it: read it again. */
const rereadable = (path: string): boolean =>
  canvasEntryOf(path) !== null && !isCanvasDirty(useCanvases.getState(), path) && !writing.has(path)

/**
 * Its file written from outside — an agent's `files.write`, a generator: read again when nothing is
 * unsaved, and the tab's engine rebuilt on it (`holdCanvas` bumps the generation). Past the largest
 * side it is read reduced, held unsaved, as `image.open { reduce: true }` holds it.
 */
export async function rereadPicture(path: string): Promise<void> {
  if (!rereadable(path)) return
  let read: Read
  try {
    if (isModelImage(path)) {
      const { picture, model } = await readModelImage(path)
      // A model written around an image left as it was: its tab stays as it is, undo steps and
      // all — nothing decoded.
      if (model.digest === modelReads.get(path)?.digest) return
      read = await modelStack(path, picture.bytes, model, true)
    } else read = await readPicture(path, { reduce: true })
  } catch {
    // Broken or gone from outside: the picture stays as it is shown.
    return
  }
  if (!rereadable(path)) return
  holdCanvas(path, read.state, read.pixels, { unsaved: read.reduced !== null })
  heldReduced(path, read.reduced)
  if (read.model) modelReads.set(path, read.model)
  // Written past the largest side, it is shown reduced, unsaved: said, the file being untouched.
  if (read.reduced)
    writeLog(
      'info',
      'image',
      i18n.t('image.rereadReduced', {
        path,
        width: read.reduced.width,
        height: read.reduced.height,
        max: MAX_PICTURE_SIDE,
      }),
    )
}

/**
 * The model images held for painting whose pixels `file` keeps — the model itself, or the picture
 * beside a `.gltf` that holds them —, which a write of `file` from outside reads again: none while a
 * save of ours writes it.
 */
export function modelPicturesIn(file: string): string[] {
  if (writing.has(file)) return []
  return Object.keys(useCanvases.getState().entries).filter(
    path => modelImageOf(path)?.model === file || modelReads.get(path)?.beside === file,
  )
}
