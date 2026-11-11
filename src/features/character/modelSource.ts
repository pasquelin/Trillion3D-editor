import {
  besideModel,
  kindRefusal,
  kindWords,
  modelImagePath,
  type ModelImageRefusal,
} from '@/model/modelImage'
import {
  gltfImages,
  gltfMaterials,
  heldImage,
  imageMime,
  unwritable,
  type GltfImage,
  type GltfMaterial,
} from '@/runtime/gltfImages'
import { isGltfPath, openGltf, type GltfFile } from '@/runtime/gltfContainer'
import { projectFs } from '@/stores/project'
import type { Size } from '@/engines/core/geometry'
import { asStored, storedSizeOf } from '@/features/image/pictureSize'
import { modelFolderOfManifest } from '@/model/compiledModel'

/** A map a material may wear, by what it does. */
export type MapSlot = 'baseColor' | 'normal' | 'metallicRoughness' | 'occlusion' | 'emissive'

export type SourceImage = {
  name: string
  mime: string
  /** The picture itself when the file holds it, else the project file it names. */
  picture: { bytes: Uint8Array<ArrayBuffer> } | { path: string } | null
  /** The document the image editor paints it by (`model/modelImage.ts`). */
  path: string
  /** Why the image editor cannot paint it, by kind and in words; null when it can. */
  refusal: ImageFacts['refusal']
  /** Its own size, as the image editor opens it (`ImageFacts.size`). */
  size: Size | null
}

export type ModelSourceFacts = {
  /**
   * Changed since the compile: its names still say which materials it holds, so they can be saved,
   * but its pictures and maps may no longer be the ones the model wears.
   */
  stale?: boolean
  images: readonly SourceImage[]
  materials: readonly { name: string; maps: readonly { slot: MapSlot; image: number }[] }[]
}

/** The maps a material may wear, in the order they are listed. */
const MAP_SLOTS: readonly MapSlot[] = [
  'baseColor',
  'metallicRoughness',
  'normal',
  'occlusion',
  'emissive',
]

/** A file a `.gltf` names beside it, by its address, as a project path; refused out of the project. */
export function besidePath(source: string, uri: string): string {
  const path = besideModel(source, uri)
  if (!path) throw new Error(`${source} names ${uri}, outside the project`)
  return path
}

/**
 * The bytes of an image of `source` as the model holds them: the file's own, or the picture beside
 * a `.gltf` it names. Not copied — they may be a view into the model's binary —: a header or a kind
 * is read off them, and only `keptImage` of them is kept, decoded or painted. Refused, saying why,
 * when they cannot be read.
 */
export async function imageBytesOf(
  source: string,
  file: GltfFile,
  { place }: GltfImage,
): Promise<Uint8Array> {
  const read =
    place.kind === 'file'
      ? await projectFs().read(besidePath(source, place.uri))
      : heldImage(file, place)
  if (!read) throw new Error(`${source}: ${unwritable(file, place) ?? 'the image cannot be read'}`)
  return read
}

/**
 * An image's bytes as the editor keeps them — to show, decode or paint: as stored (`asStored`), what
 * the model wears and the image editor paints, and on a buffer of their own when they are a view
 * into a larger one, the model's binary, which they would keep whole in memory for as long as they
 * live. Bytes read for them alone — a data address's, a file's — are not copied again.
 */
export function keptImage(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const stored = asStored(bytes)
  const { buffer, byteOffset, byteLength } = stored
  return buffer instanceof ArrayBuffer && byteLength === buffer.byteLength
    ? new Uint8Array(buffer, byteOffset, byteLength)
    : new Uint8Array(stored)
}

/** What the editor says of an image of a glTF file: the Details' textures and `model.listImages`. */
export type ImageFacts = {
  mime: string | null
  /** The project file a `.gltf` names beside it for the image, when it does. */
  beside: string | null
  /** The document the image editor paints it by (`model/modelImage.ts`). */
  path: string
  /** Why the image editor cannot paint it, by kind and in words; null when it can. */
  refusal: { kind: ModelImageRefusal; reason: string } | null
  /**
   * Its size, off its header, or null when it cannot be read: a fact before it is opened — the
   * image editor holds pictures up to 2048 a side, and opens a larger one reduced, asked. As its
   * pixels are stored (`storedSizeOf`), never turned by an EXIF orientation: as the model maps it,
   * and the editor opens it (`readModelPicture`).
   */
  size: Size | null
}

/**
 * The facts of image `image` of the glTF file `source`, off `bytes`, the image as the model holds
 * it (`imageBytesOf`), or null when it could not be read; a picture beside a `.gltf` whose kind
 * nothing names is told by its own first bytes — one reading for the Details and for
 * `model.listImages`, which then never disagree.
 */
export function imageFacts(
  source: string,
  file: GltfFile,
  image: GltfImage,
  bytes: Uint8Array | null,
): ImageFacts {
  const { place } = image
  const beside = place.kind === 'file' ? besideModel(source, place.uri) : null
  const mime = imageMime(image, bytes)
  const held =
    place.kind === 'file' && !beside
      ? 'it names a file outside the project'
      : unwritable(file, place)
  const kind = kindRefusal(mime)
  return {
    mime,
    beside,
    path: modelImagePath(source, image.index, mime),
    size: bytes && storedSizeOf(bytes),
    refusal:
      held !== null
        ? { kind: 'unwritable', reason: held }
        : kind
          ? { kind, reason: kindWords(mime) }
          : null,
  }
}

/**
 * One picture of `source`, as the tab shows it and the image editor opens it: none read — a data
 * address or a view that does not read, a picture beside it gone, no project to read it in — and the
 * rest still is.
 */
async function sourceImage(source: string, file: GltfFile, image: GltfImage): Promise<SourceImage> {
  const bytes = await imageBytesOf(source, file, image).catch(() => null)
  const { mime, beside, path, refusal, size } = imageFacts(source, file, image, bytes)
  return {
    name: image.name ?? `#${image.index}`,
    mime: mime ?? 'image/png',
    // A picture beside a `.gltf` is shown off its file, the panel holding none of its bytes.
    picture: beside ? { path: beside } : bytes ? { bytes: keptImage(bytes) } : null,
    path,
    refusal,
    size,
  }
}

/**
 * The names, maps and pictures of the glTF file `source`: what its compile keeps by number only.
 * Null for a file it cannot read, which leaves the numbers to say what they can.
 */
export async function modelSourceFacts(
  bytes: Uint8Array,
  source: string,
): Promise<ModelSourceFacts | null> {
  let file: GltfFile
  let images: GltfImage[]
  let materials: GltfMaterial[]
  try {
    file = openGltf(bytes)
    materials = gltfMaterials(file)
    images = gltfImages(file, materials)
  } catch {
    return null
  }
  return {
    images: await Promise.all(images.map(image => sourceImage(source, file, image))),
    // One image per map: the texture's own source comes before one an extension gives (a WebP…).
    materials: materials.map(({ name, maps }, at) => ({
      name: name ?? `#${at}`,
      maps: MAP_SLOTS.flatMap(slot => {
        const map = maps.find(one => one.slot === slot)
        return map ? [{ slot, image: map.image }] : []
      }),
    })),
  }
}

/** The glTF file a model is compiled from, as its compile settings name it; null for another kind. */
export async function gltfSourceOf(manifest: string): Promise<string | null> {
  // Imported on the way: the compile's modules arrive with the first call, not with the catalogue.
  const { readModelSettings } = await import('@/features/compile/modelSettings')
  const { source } = await readModelSettings(modelFolderOfManifest(manifest))
  return source && isGltfPath(source) ? source : null
}
