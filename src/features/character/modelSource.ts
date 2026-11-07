import { z } from 'zod'
import { isGltfPath, parseContainer } from '@/runtime/gltfContainer'
import { dirname, joinPath, type FileSystem } from '@/vfs/types'
import { projectFs } from '@/stores/project'
import { modelFolderOfManifest } from '@/model/compiledModel'
import { bytesFromBase64 } from '@shared/base64'

/** A map a material may wear, by what it does. */
export type MapSlot = 'baseColor' | 'normal' | 'metallicRoughness' | 'occlusion' | 'emissive'

export type SourceImage = {
  name: string
  mime: string
  /** The picture itself when the file holds it, else the project file it names. */
  picture: { bytes: Uint8Array<ArrayBuffer> } | { path: string } | null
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

const Slot = z.object({ index: z.number() }).optional()

/** What is read of a glTF's JSON: anything else in it stays the compiler's. */
const Gltf = z.object({
  images: z
    .array(
      z.object({
        name: z.string().optional(),
        uri: z.string().optional(),
        mimeType: z.string().optional(),
        bufferView: z.number().optional(),
      }),
    )
    .default([]),
  textures: z.array(z.object({ source: z.number().optional() })).default([]),
  materials: z
    .array(
      z.object({
        name: z.string().optional(),
        pbrMetallicRoughness: z
          .object({ baseColorTexture: Slot, metallicRoughnessTexture: Slot })
          .optional(),
        normalTexture: Slot,
        occlusionTexture: Slot,
        emissiveTexture: Slot,
      }),
    )
    .default([]),
  bufferViews: z
    .array(
      z.object({
        buffer: z.number().default(0),
        byteOffset: z.number().default(0),
        byteLength: z.number(),
      }),
    )
    .default([]),
})

/** The bytes of a `data:` address in base64; none of a percent-encoded one, or a damaged one. */
function bytesOfDataUri(uri: string): Uint8Array<ArrayBuffer> | null {
  if (!/^data:[^,]*;base64,/.test(uri)) return null
  try {
    return bytesFromBase64(uri)
  } catch {
    return null
  }
}

/** An image the source names beside it; a `data:` URI it could not read is no file. */
function pictureBeside(uri: string | undefined, folder: string): { path: string } | null {
  if (!uri || uri.startsWith('data:')) return null
  try {
    return { path: joinPath(folder, decodeURIComponent(uri)) }
  } catch {
    // Not encoded at all: `100%.png`.
    return { path: joinPath(folder, uri) }
  }
}

/**
 * The names, maps and pictures of a glTF source: what its compile keeps by number only. Null for a
 * file it cannot read, which leaves the numbers to say what they can.
 */
export function modelSourceFacts(bytes: Uint8Array, folder: string): ModelSourceFacts | null {
  let parsed: ReturnType<typeof parseContainer>
  try {
    // A buffer in another file leaves the names and maps, which are all that is read of it.
    parsed = parseContainer(bytes, true)
  } catch {
    return null
  }
  const gltf = Gltf.safeParse(parsed.json)
  if (!gltf.success) return null
  const { images, textures, materials, bufferViews } = gltf.data
  const imageOf = (slot: z.infer<typeof Slot>) => (slot ? textures[slot.index]?.source : undefined)
  return {
    images: images.map((image, at) => {
      const view = image.bufferView === undefined ? undefined : bufferViews[image.bufferView]
      // Copied out: a view would keep the whole file in memory for as long as the panel lives.
      const held =
        // The first buffer is the one the container holds.
        view?.buffer === 0 && parsed.bin
          ? parsed.bin.slice(view.byteOffset, view.byteOffset + view.byteLength)
          : image.uri
            ? bytesOfDataUri(image.uri)
            : null
      return {
        name: image.name ?? image.uri?.split('/').pop() ?? `#${at}`,
        mime: image.mimeType ?? 'image/png',
        picture: held ? { bytes: held } : pictureBeside(image.uri, folder),
      }
    }),
    materials: materials.map((material, at) => ({
      name: material.name ?? `#${at}`,
      maps: (
        [
          ['baseColor', material.pbrMetallicRoughness?.baseColorTexture],
          ['metallicRoughness', material.pbrMetallicRoughness?.metallicRoughnessTexture],
          ['normal', material.normalTexture],
          ['occlusion', material.occlusionTexture],
          ['emissive', material.emissiveTexture],
        ] satisfies [MapSlot, z.infer<typeof Slot>][]
      ).flatMap(([slot, map]) => {
        const image = imageOf(map)
        return image === undefined ? [] : [{ slot, image }]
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
            .then(bytes => (bytes ? modelSourceFacts(bytes, dirname(source)) : null)),
        },
  )
  return facts && stale ? { ...facts, stale } : facts
}
