import type { SceneMaterial } from 'trillion3d'
import { bonesOf, type ModelMetadata } from '@/runtime/animation/modelClips'
import type { MapSlot, ModelSourceFacts, SourceImage } from './modelSource'

export type ModelFacts = {
  /** None: the model has no skeleton, and nothing made for one can play on it. */
  bones: number
  triangles: number
  vertices: number
  draws: number
  /** The images once compressed for the GPU, with their mip levels. */
  imageBytes: number
  materials: readonly SceneMaterial[]
  /** One per picture the compile decoded, by its index in the source's images. */
  textures: readonly { image: number; width: number; height: number }[]
}

/** A block format holds a pixel in a byte (BC7, ASTC 4×4); its mip levels add a third. */
const BYTES_PER_PIXEL = 4 / 3

/** The model's numbers, read off its compile. The level of detail its pages add is not counted. */
export function modelFactsOf(
  metadata: ModelMetadata | undefined,
  materials: readonly SceneMaterial[],
): ModelFacts {
  const primitives = metadata?.primitives ?? []
  const worn = new Set(primitives.flatMap(primitive => primitive.material ?? []))
  const vertices = primitives
    .flatMap(primitive => primitive.pages)
    .filter(page => !page.level)
    .reduce((sum, page) => sum + (page.geometry?.vertexCount ?? 0), 0)
  // One entry per atlas a texture is held in: the same picture may stand twice.
  const textures = [
    ...new Map((metadata?.texturePreviews ?? []).map(entry => [entry.image, entry])).values(),
  ].map(({ image, width, height }) => ({ image, width, height }))
  return {
    bones: bonesOf(metadata),
    triangles: metadata?.sourceTriangles ?? 0,
    vertices,
    draws: primitives.length,
    imageBytes: Math.round(
      textures.reduce((sum, { width, height }) => sum + width * height * BYTES_PER_PIXEL, 0),
    ),
    // The world lists all it holds: another model loaded out of sight for its clips, say.
    materials: worn.size ? materials.filter(one => worn.has(Number(one.id))) : materials,
    textures,
  }
}

export type ModelInfoImage = {
  /** Its index in the source's images, which a material's maps point at. */
  image: number
  slots: readonly MapSlot[]
  width: number
  height: number
  /** The picture, where its source file holds it. */
  source: SourceImage | null
}

export type ModelInfo = Omit<ModelFacts, 'materials' | 'textures'> & {
  materials: readonly (SceneMaterial & {
    maps: readonly { slot: MapSlot; image: number }[]
    /** Whether its source file knows it by a name of its own: only then can a change be saved. */
    inSource: boolean
  })[]
  images: readonly ModelInfoImage[]
  /** Its source changed since the compile: what its materials wear is not known until the next. */
  stale: boolean
}

/** The compile's numbers, with the names and the maps only the source file holds, if it was read. */
export function joinModelInfo(facts: ModelFacts, source: ModelSourceFacts | null): ModelInfo {
  const { materials, textures, ...numbers } = facts
  const sourceMaterials = source?.materials ?? []
  const joined = materials.map(material => {
    // By name only: its id is its rank in the world's table, not in the file. A name said twice
    // says nothing, and no map is better than another material's.
    const [found, second] = sourceMaterials.filter(one => one.name === material.name)
    const own = second ? undefined : found
    const maps = source?.stale ? [] : (own?.maps ?? [])
    return { ...material, maps, inSource: own !== undefined }
  })
  const images = textures.map(({ image, width, height }) => ({
    image,
    slots: [
      ...new Set(
        joined.flatMap(material =>
          material.maps.filter(map => map.image === image).map(map => map.slot),
        ),
      ),
    ],
    width,
    height,
    source: source?.stale ? null : (source?.images[image] ?? null),
  }))
  return { ...numbers, materials: joined, images, stale: Boolean(source?.stale) }
}
