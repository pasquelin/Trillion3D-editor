import {
  besideModel,
  kindRefusal,
  kindWords,
  modelImagePath,
  type ModelImageRefusal,
} from '@/model/modelImage'
import { heldImage, imageMime, unwritable, type GltfImage } from '@/runtime/gltfImages'
import { isGltfPath, type GltfFile } from '@/runtime/gltfContainer'
import { projectFs } from '@/stores/project'
import type { Size } from '@/engines/core/geometry'
import { storedSizeOf } from '@/features/image/pictureSize'
import { modelFolderOfManifest } from '@/model/compiledModel'

/** A file a `.gltf` names beside it, by its address, as a project path; refused out of the project. */
export function besidePath(source: string, uri: string): string {
  const path = besideModel(source, uri)
  if (!path) throw new Error(`${source} names ${uri}, outside the project`)
  return path
}

/**
 * The bytes of an image of `source` as the model holds them: the file's own, or the picture beside
 * a `.gltf` it names. Not copied — they may be a view into the model's binary —: a header or a kind
 * is read off them, and what is kept, decoded or painted is a copy (`readModelPicture`). Refused,
 * saying why, when they cannot be read.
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

/** What the editor says of an image of a glTF file: what `model.listImages` lists of it. */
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
 * The facts of image `image` of the glTF file `source`, with its bytes as the model holds them
 * (`imageBytesOf`) — null when they cannot be read: a data address or a view that does not read, a
 * picture beside it gone, no project to read it in. A picture beside a `.gltf` whose kind nothing
 * names is told by its own first bytes.
 */
export async function readImageFacts(
  source: string,
  file: GltfFile,
  image: GltfImage,
): Promise<ImageFacts & { bytes: Uint8Array | null }> {
  const { place } = image
  const bytes = await imageBytesOf(source, file, image).catch(() => null)
  const beside = place.kind === 'file' ? besideModel(source, place.uri) : null
  const mime = imageMime(image, bytes)
  const held =
    place.kind === 'file' && !beside
      ? 'it names a file outside the project'
      : unwritable(file, place)
  const kind = kindRefusal(mime)
  return {
    bytes,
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

/** The glTF file a model is compiled from, as its compile settings name it; null for another kind. */
export async function gltfSourceOf(manifest: string): Promise<string | null> {
  // Imported on the way: the compile's modules arrive with the first call, not with the catalogue.
  const { readModelSettings } = await import('@/features/compile/modelSettings')
  const { source } = await readModelSettings(modelFolderOfManifest(manifest))
  return source && isGltfPath(source) ? source : null
}
