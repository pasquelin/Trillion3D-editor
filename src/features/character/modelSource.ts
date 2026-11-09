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
import { type FileSystem } from '@/vfs/types'
import { projectFs, useProjectStore } from '@/stores/project'
import type { Size } from '@/engines/core/geometry'
import { pictureSizeOf } from '@/features/image/pictureSize'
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

/** The maps the character tab names, in the order it lists them. */
const MAP_SLOTS: readonly MapSlot[] = [
  'baseColor',
  'metallicRoughness',
  'normal',
  'occlusion',
  'emissive',
]

/** The bytes of a picture the file holds; null for one it names beside it, or cannot read. */
function heldPicture(file: GltfFile, image: GltfImage): Uint8Array<ArrayBuffer> | null {
  try {
    const held = heldImage(file, image.place)
    if (!held) return null
    // Copied out of a buffer view: a view would keep the whole file in memory for as long as the
    // panel lives. A data address's bytes are their own buffer already.
    return image.place.kind !== 'view' && held.buffer instanceof ArrayBuffer
      ? new Uint8Array(held.buffer, held.byteOffset, held.byteLength)
      : new Uint8Array(held)
  } catch {
    // A data address that does not read, a view past its buffer: no picture, the rest still is.
    return null
  }
}

/** A file a `.gltf` names beside it, by its address, as a project path; refused out of the project. */
export function besidePath(source: string, uri: string): string {
  const path = besideModel(source, uri)
  if (!path) throw new Error(`${source} names ${uri}, outside the project`)
  return path
}

/**
 * The bytes of an image of `source`: the file holds them, or names the picture beside it that does.
 * Refused, saying why, when they cannot be read.
 */
export async function imageBytesOf(
  source: string,
  file: GltfFile,
  { place }: GltfImage,
): Promise<Uint8Array> {
  if (place.kind === 'file') return projectFs().read(besidePath(source, place.uri))
  const held = heldImage(file, place)
  if (!held) throw new Error(`${source}: ${unwritable(file, place) ?? 'the image cannot be read'}`)
  return held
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
   * image editor holds pictures up to 2048 a side, and opens a larger one reduced, asked.
   */
  size: Size | null
}

/**
 * The facts of image `image` of the glTF file `source`, from `bytes` when they were read; a picture
 * beside a `.gltf` whose kind nothing names is told by its own first bytes — one reading for the
 * Details and for `model.listImages`, which then never disagree.
 */
export async function imageFacts(
  source: string,
  file: GltfFile,
  image: GltfImage,
  bytes: Uint8Array | null,
): Promise<ImageFacts> {
  const { place } = image
  const beside = place.kind === 'file' ? besideModel(source, place.uri) : null
  // A picture beside a `.gltf` read for its size, and for its kind when nothing names it: none
  // without a project to read it in.
  const files = useProjectStore.getState().fs
  const read = bytes ?? (beside && files ? await files.read(beside).catch(() => null) : null)
  const mime = imageMime(image, read)
  const held =
    place.kind === 'file' && !beside
      ? 'it names a file outside the project'
      : unwritable(file, place)
  const kind = kindRefusal(mime)
  return {
    mime,
    beside,
    path: modelImagePath(source, image.index, mime),
    size: read && pictureSizeOf(read),
    refusal:
      held !== null
        ? { kind: 'unwritable', reason: held }
        : kind
          ? { kind, reason: kindWords(mime) }
          : null,
  }
}

/** One picture of `source`, as the tab shows it and the image editor opens it. */
async function sourceImage(source: string, file: GltfFile, image: GltfImage): Promise<SourceImage> {
  const bytes = heldPicture(file, image)
  const { mime, beside, path, refusal, size } = await imageFacts(source, file, image, bytes)
  return {
    name: image.name ?? `#${image.index}`,
    mime: mime ?? 'image/png',
    picture: bytes ? { bytes } : beside ? { path: beside } : null,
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

/** Few: a source's pictures may weigh more than the rest of the tab together. */
const SOURCES_KEPT = 3

/** The glTF file a model is compiled from, as its compile settings name it; null for another kind. */
export async function gltfSourceOf(manifest: string): Promise<string | null> {
  // Imported on the way: the compile's modules arrive with the first call, not with the catalogue.
  const { readModelSettings } = await import('@/features/compile/modelSettings')
  const { source } = await readModelSettings(modelFolderOfManifest(manifest))
  return source && isGltfPath(source) ? source : null
}

/** The read of a source, shared while it is under way: a tab and its Details ask together. */
type KnownSource = { modified: number; facts: Promise<ModelSourceFacts | null> }

/** What the last sources read said, oldest first, by project. */
const known = new WeakMap<FileSystem, Map<string, KnownSource>>()

/**
 * What the source a model was compiled from says of it, when that source is known and read. The
 * compile keeps images and maps by number only, so their names and pictures are read here. Read
 * again only once the file has changed.
 */
export async function readModelSource(manifest: string): Promise<ModelSourceFacts | null> {
  const source = await gltfSourceOf(manifest).catch(() => null)
  if (!source) return null
  const fs = projectFs()
  const [stamp, compiled] = await Promise.all([
    fs.stat(source).catch(() => null),
    fs.stat(manifest).catch(() => null),
  ])
  if (!stamp) return null
  const stale = compiled !== null && stamp.modified > compiled.modified
  const files = known.get(fs) ?? new Map<string, KnownSource>()
  known.set(fs, files)
  const keep = (entry: KnownSource) => {
    files.delete(source)
    files.set(source, entry)
    for (const oldest of files.keys()) if (files.size > SOURCES_KEPT) files.delete(oldest)
    return entry.facts
  }
  const held = files.get(source)
  const facts = await keep(
    held?.modified === stamp.modified
      ? held
      : {
          modified: stamp.modified,
          facts: fs
            .read(source)
            .catch(() => null)
            .then(bytes => (bytes ? modelSourceFacts(bytes, source) : null)),
        },
  )
  return facts && stale ? { ...facts, stale } : facts
}
