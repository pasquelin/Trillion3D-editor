import {
  editSource,
  inSourceTurn,
  notCompiledWhy,
  rewriteSource,
  type Recompiled,
} from '@/features/character/sourceFile'
import { i18n } from '@/i18n/i18n'
import {
  besideModel,
  isPaintedKind,
  kindRefusal,
  kindWords,
  modelImageOf,
  modelImagePath,
  type ModelImageRef,
  type ModelImageRefusal,
  type PaintedKind,
} from '@/model/modelImage'
import {
  gltfImage,
  gltfImages,
  heldImage,
  imageMime,
  unwritable,
  withGltfImage,
  type GltfImage,
  type ImagePlace,
} from '@/runtime/gltfImages'
import { isGltfPath, openGltf, type GltfFile } from '@/runtime/gltfContainer'
import { writeLog } from '@/stores/editor'
import { projectFs } from '@/stores/project'
import { ownBytes } from '@shared/bytes'
import { asStored, storedSizeOf } from './pictureSize'

/**
 * The images a glTF model carries, as the image editor opens and saves them
 * (`model/modelImage.ts`): read out of the model file — its `.glb`'s binary, a `.gltf`'s data
 * address or buffer, or the file a `.gltf` names beside it —, and written back into it in their
 * own kind, PNG, JPEG or WebP. The scene draws a model from its compile, which keeps its pictures
 * by itself: a save recompiles the models made from the file, whose new picture the scene loads
 * once those compiles are done; meanwhile it shows the picture as painted (`livePublisher.ts`).
 */

/**
 * The opening of each model under way: the image tabs a write of their model reads again together
 * read it once. Let go of once the reads asked together have started, so that a later write is
 * read afresh.
 */
const opening = new Map<string, Promise<GltfFile>>()

/** The glTF file a model image's path names, read and opened. */
function openedModel(model: string): Promise<GltfFile> {
  const held = opening.get(model)
  if (held) return held
  const fs = projectFs()
  const opened = (async () => {
    if ((await fs.stat(model))?.kind !== 'file') throw new Error(`No model at ${model}`)
    return openGltf(await fs.read(model))
  })()
  opening.set(model, opened)
  queueMicrotask(() => opening.delete(model))
  return opened
}

/** What `model.listImages` says of one image. */
type ModelImageEntry = {
  index: number
  name: string | null
  mime: string | null
  bytes: number
  width: number | null
  height: number | null
  /** Where the model keeps it: its binary or a buffer, a data address, a file beside it. */
  stored: 'buffer' | 'dataUri' | 'file' | 'missing'
  /** The file beside the model that holds it, when it is one. */
  file: string | null
  uses: GltfImage['uses']
  /** The document image.open opens it by, image.save writing it back into the model. */
  path: string
  /** Why the image editor cannot paint it, by kind and in words; null when it can. */
  refusal: { kind: ModelImageRefusal; reason: string } | null
}

const STORED: Record<ImagePlace['kind'], ModelImageEntry['stored']> = {
  view: 'buffer',
  data: 'dataUri',
  file: 'file',
  none: 'missing',
}

/** The glTF file a model names — itself, or the source it was compiled from —, refused when none. */
export async function modelFileOf(model: string): Promise<string> {
  // Imported on the way, as the compile's actions are: its modules arrive with the first call.
  const { resolveModel } = await import('@/features/compile/modelTarget')
  const { source } = await resolveModel(model)
  if (!source || !isGltfPath(source))
    throw new Error(
      `${model} has no glTF source: name a .glb or .gltf file, or a model compiled from one`,
    )
  return source
}

/** A file a `.gltf` names beside it, by its address, as a project path; refused out of the project. */
function besidePath(model: string, uri: string): string {
  const path = besideModel(model, uri)
  if (!path) throw new Error(`${model} names ${uri}, outside the project`)
  return path
}

/**
 * The bytes of an image of `model` as the model holds them: the file's own, or the picture beside
 * a `.gltf` it names. Not copied — they may be a view into the model's binary —: a header or a kind
 * is read off them, and what is opened is a copy (`readModelPicture`). Refused, saying why, when
 * they cannot be read.
 */
async function imageBytesOf(
  model: string,
  file: GltfFile,
  { place }: GltfImage,
): Promise<Uint8Array> {
  const read =
    place.kind === 'file'
      ? await projectFs().read(besidePath(model, place.uri))
      : heldImage(file, place)
  if (!read) throw new Error(`${model}: ${unwritable(file, place) ?? 'the image cannot be read'}`)
  return read
}

/**
 * What `model.listImages` says of image `image` of the glTF file `model`, off its bytes as the model
 * holds them — none when they cannot be read: a data address or a view that does not read, a
 * picture beside it gone, no project to read it in. A picture beside a `.gltf` whose kind nothing
 * names is told by its own first bytes. Its size is a fact before it is opened — the image editor
 * holds pictures up to 2048 a side, and opens a larger one reduced, asked —, as its pixels are
 * stored (`storedSizeOf`), never turned by an EXIF orientation: as the model maps it, and the editor
 * opens it (`readModelPicture`).
 */
async function imageEntry(
  model: string,
  file: GltfFile,
  image: GltfImage,
): Promise<ModelImageEntry> {
  const { place } = image
  const bytes = await imageBytesOf(model, file, image).catch(() => null)
  const beside = place.kind === 'file' ? besideModel(model, place.uri) : null
  const mime = imageMime(image, bytes)
  const size = bytes && storedSizeOf(bytes)
  const held =
    place.kind === 'file' && !beside
      ? 'it names a file outside the project'
      : unwritable(file, place)
  const kind = kindRefusal(mime)
  return {
    index: image.index,
    name: image.name,
    mime,
    bytes: bytes?.byteLength ?? 0,
    width: size?.width ?? null,
    height: size?.height ?? null,
    stored: STORED[place.kind],
    file: beside,
    uses: image.uses,
    path: modelImagePath(model, image.index, mime),
    refusal:
      held !== null
        ? { kind: 'unwritable', reason: held }
        : kind
          ? { kind, reason: kindWords(mime) }
          : null,
  }
}

/** Every image of the glTF file `model`, read out of it: its header, none of it copied. */
export async function listModelImages(model: string): Promise<ModelImageEntry[]> {
  const file = await openedModel(model)
  return Promise.all(gltfImages(file).map(image => imageEntry(model, file, image)))
}

/** The model and image a path names, refused when it names none. */
function imageRef(path: string): ModelImageRef {
  const image = modelImageOf(path)
  if (!image) throw new Error(`${path} is not an image of a glTF model`)
  return image
}

/**
 * The kind a model image's path says it is painted and written back in; refused, saying why, for
 * another.
 */
export function modelPictureKind(path: string): PaintedKind {
  const { mime } = imageRef(path)
  if (isPaintedKind(mime)) return mime
  throw new Error(`${path} cannot be painted: ${kindWords(mime)}`)
}

/** Refused when image `index` of `model` is no longer of the kind its path says, `mime`. */
function sameKind(model: string, index: number, now: string | null, mime: string | null): void {
  if (now !== mime)
    throw new Error(
      `Image ${index} of ${model} is ${now ?? 'of an unknown kind'} now, not ${mime ?? 'what its path says'}: open it again from model.listImages`,
    )
}

/**
 * The image a document path names, as its model holds it now, with its name in the model and the
 * picture beside a `.gltf` that keeps it, when one does. Refused when the image is gone, cannot be
 * written back, or is no longer of the kind its path says: the path would write it in the wrong one.
 * Its pixels as stored (`asStored`): the model maps them so by UV, and a JPEG turned by its EXIF
 * would be painted turned, then saved turned — no encoder writes the tag back — over its model. On
 * a buffer of their own (`ownBytes`): a view into the model's binary would keep it whole in memory
 * for as long as the tab holds them.
 */
export async function readModelPicture(
  path: string,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; name: string | null; beside: string | null }> {
  const { model, index, mime } = imageRef(path)
  const file = await openedModel(model)
  const image = gltfImage(file, index)
  const bytes = ownBytes(asStored(await imageBytesOf(model, file, image)))
  sameKind(model, index, imageMime(image, bytes), mime)
  const { place } = image
  return {
    bytes,
    name: image.name,
    beside: place.kind === 'file' ? besidePath(model, place.uri) : null,
  }
}

/**
 * `picture` written into the model as image `index`, in the kind its path says: its `.glb` packed
 * again around it, a `.gltf`'s data address or buffer rewritten, or the picture beside a `.gltf`
 * written over, as any picture of the project is. Refused, nothing written, when the image is no
 * longer of that kind. Every model compiled from the file, wherever it stands, keeps the file as it
 * first was (`editSource`, the way back) — refused before anything is written when no compile can
 * run — and is compiled again. In the file's turn (`inSourceTurn`): a material saved meanwhile is
 * not lost. `written` is told once the files hold it, before the compiles. Answers the compiles
 * asked, one per model, each with its job or the error that kept it from compiling — said in the
 * log too.
 */
export async function writeModelPicture(
  path: string,
  picture: Uint8Array,
  written: () => void,
): Promise<Recompiled[]> {
  const { model, index } = imageRef(path)
  const mime = modelPictureKind(path)
  const fs = projectFs()
  /** The model's new bytes, or null when the picture is the file beside it, written here. */
  const rewrite = async (bytes: Uint8Array): Promise<Uint8Array | null> => {
    const file = openGltf(bytes)
    const image = gltfImage(file, index)
    // An image of another kind now — the model replaced meanwhile — would take bytes it is not.
    const now = image.mime ?? imageMime(image, await imageBytesOf(model, file, image))
    sameKind(model, index, now, mime)
    if (image.place.kind !== 'file') return withGltfImage(file, image, picture, mime)
    await fs.write(besidePath(model, image.place.uri), picture)
    return null
  }
  return inSourceTurn(model, async () => {
    const compiles = await rewriteSource(model, undefined, async models => {
      await editSource(model, models, rewrite)
      written()
    })
    for (const compiled of compiles)
      if (compiled.error) {
        const reason = (await notCompiledWhy(compiled)).join(' ')
        // The compile's own cause, in English, kept under the line for whoever looks into it.
        writeLog('warning', 'image', i18n.t('image.modelImageNotCompiled', { path, reason }), {
          detail: compiled.error,
        })
      }
    return compiles
  })
}
