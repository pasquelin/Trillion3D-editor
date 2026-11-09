import type { PictureEncoding } from '@/engines/canvas/canvasEngineSupport1'
import { uploadMimeTypeOf } from '@shared/domain/assetMime'
import { PICTURE_MIMES } from '@shared/domain/pictureKind'
import { basename, dirname } from '@/vfs/types'
import { pathFrom } from './materialMtlx'

/**
 * An image a glTF model carries — in its `.glb`'s binary, in a data address of its `.gltf`, or in a
 * file its `.gltf` names — opened as a document of its own: `<model>#images/<index><extension>`,
 * `Models/Car.glb#images/2.png`. The model names it and the index finds it in the file's `images`,
 * so the path stays the same whatever the image is called; the extension is its kind (`image/png`
 * is `.png`), which a save keeps, and what tells a picture the image editor paints
 * (`isDecodedPicture`) from one it cannot.
 */

const MARK = '#images/'

const MODEL_IMAGE = /^(.+\.(?:glb|gltf))#images\/(\d+)(\.[a-z0-9]+)$/i

/** The kinds a glTF image may be that the shared table leaves out: compressed for the graphics card. */
const COMPRESSED: Record<string, string> = {
  '.ktx2': PICTURE_MIMES.ktx2,
  '.dds': PICTURE_MIMES.dds,
}

/** The extension an image's document takes, by its kind: the first of these that names it. */
const DOCUMENT_EXTENSIONS = ['.png', '.jpg', '.webp', '.ktx2', '.dds']

/** An image of a kind no extension above names: listed, never opened. */
const UNKNOWN = '.bin'

/** A kind as a file may spell it: `image/JPG` is `image/jpeg`. */
export function normalMime(mime: string): string {
  const lower = mime.toLowerCase()
  return lower === 'image/jpg' ? 'image/jpeg' : lower
}

/** The kind of picture a file of extension `extension` (`.png`) holds; null for another. */
export function mimeOfExtension(extension: string): string | null {
  const shared = uploadMimeTypeOf(extension)
  return shared?.startsWith('image/') ? shared : (COMPRESSED[extension.toLowerCase()] ?? null)
}

/** The kinds the image editor writes back: those the browser encodes. */
export type PaintedKind = PictureEncoding['type']

const PAINTED: readonly string[] = [PICTURE_MIMES.png, PICTURE_MIMES.jpeg, PICTURE_MIMES.webp]

export const isPaintedKind = (mime: string | null): mime is PaintedKind =>
  mime !== null && PAINTED.includes(mime)

/**
 * Why the image editor cannot paint an image of a kind: compressed for the graphics card (KTX2,
 * DDS), or of a kind it does not know.
 */
type KindRefusal = 'compressed' | 'unknown'

/** Why it cannot paint an image: its kind, or the image is not in the file to be written back. */
export type ModelImageRefusal = KindRefusal | 'unwritable'

/** Why an image of kind `mime` cannot be painted, by its kind alone; null when it can. */
export function kindRefusal(mime: string | null): KindRefusal | null {
  if (isPaintedKind(mime)) return null
  return mime !== null && Object.values(COMPRESSED).includes(mime) ? 'compressed' : 'unknown'
}

/** Why an image of kind `mime` cannot be painted, in words an agent can act on. */
export function kindWords(mime: string | null): string {
  return kindRefusal(mime) === 'compressed'
    ? `it is compressed for the graphics card (${mime === PICTURE_MIMES.ktx2 ? 'KTX2, Basis Universal' : 'DDS'}), which the image editor neither decodes nor encodes: export the model with PNG or JPEG textures to paint them`
    : `it is of a kind the image editor does not paint (${mime ?? 'unknown'}): PNG, JPEG and WebP are`
}

export type ModelImageRef = {
  /** The glTF file that carries it. */
  model: string
  /** Its index in the file's `images`. */
  index: number
  /** Its kind, as the file says it; null for one of a kind no glTF reader knows. */
  mime: string | null
}

/** The document path of image `index` of `model`, of kind `mime`. */
export const modelImagePath = (model: string, index: number, mime: string | null): string =>
  `${model}${MARK}${index}${DOCUMENT_EXTENSIONS.find(one => mimeOfExtension(one) === mime) ?? UNKNOWN}`

/** The model and the image a document path names; null for any other path. */
export function modelImageOf(path: string): ModelImageRef | null {
  const found = MODEL_IMAGE.exec(path)
  if (!found?.[1] || !found[2] || !found[3]) return null
  return { model: found[1], index: Number(found[2]), mime: mimeOfExtension(found[3]) }
}

export const isModelImage = (path: string): boolean => modelImageOf(path) !== null

/** The project file a document is held in: a model's image in its model, any other in itself. */
export const modelImageFile = (path: string): string => modelImageOf(path)?.model ?? path

/**
 * The project file a `.gltf` names beside it; null for an address that climbs out of the project,
 * or names its folder rather than a file.
 */
export const besideModel = (model: string, uri: string): string | null =>
  pathFrom(dirname(model), uri) || null

/** A model image's name on its tab: the model's file, and which of its images — `Car.glb › 2`. */
export function modelImageTitle(path: string): string | null {
  const image = modelImageOf(path)
  return image ? `${basename(image.model)} › ${image.index}` : null
}
