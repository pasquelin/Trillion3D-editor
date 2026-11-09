import { hexToLinear } from '@shared/color'
import { isRecord } from '@shared/guards'
import type { ActorOf, Level, MaterialDesc, TextureSlot } from '@/model/level'
import { modelImageOf, modelImagePath } from '@/model/modelImage'
import { quatOf } from '@/model/transforms'
import { GltfFileError, glb, heldBuffer, jsonRecord, jsonRecords, openGltf } from './gltfContainer'
import { gltfImages, textureImages } from './gltfImages'
import { PHYSICAL_EXTENSIONS } from './gltfScene'
import { geometryBounds, type GeometryBlock } from './geometryBlocks'

/**
 * A model open as a scene written back into its glTF file (`gltfScene.ts` read it): each actor a
 * node under its parent, each mesh actor a mesh of its geometry wearing its material — one glTF
 * material per material the file shared (`materialShare`), its other fields (two-sided, cut-out,
 * extensions) kept as the file had them —, every image of the file kept, the pictures a map names
 * elsewhere laid in beside them. The binary is laid afresh: what no node draws any more goes.
 */

type Json = Record<string, unknown>

/** A picture a map names outside the model's own images: its bytes and kind, read beforehand. */
export type PictureBytes = { bytes: Uint8Array; mime: string }

/** What the writer is handed besides the document: geometry and pictures read beforehand. */
export type ModelSceneParts = {
  /** The geometry a mesh draws: its block, or its shape made into one; null draws nothing. */
  geometryOf: (actor: ActorOf<'mesh'>) => GeometryBlock | null
  /** Each picture a map names that is not one of the model's own, by its path. */
  pictures: ReadonlyMap<string, PictureBytes>
}

const FLOAT = 5126
const UNSIGNED_SHORT = 5123
const UNSIGNED_INT = 5125
const ARRAY_BUFFER = 34962
const ELEMENT_ARRAY_BUFFER = 34963
const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3 }
/** The texture extension a picture of a kind glTF does not read itself is given by. */
const IMAGE_EXTENSION: Record<string, string> = {
  'image/webp': 'EXT_texture_webp',
  'image/ktx2': 'KHR_texture_basisu',
}
/** The material extensions this writer decides; the file's others are kept. */
const OWN_EXTENSIONS = ['KHR_materials_unlit', 'KHR_materials_emissive_strength']

/** How a material reaches the textures of the file being written. */
type MaterialTextures = {
  /** The image of the written file a map's picture is; null for none, or one not to be found. */
  image: (picture: string | undefined) => number | null
  /** The written file's texture showing image `image`. */
  texture: (image: number) => number
  /** The image the source file's texture `index` showed; null when it showed none. */
  shown: (index: number) => number | null
}

/**
 * `value` with each map it holds (`…Texture`) pointing at the written file's texture showing what
 * the source's did, a map whose image is gone left out: an extension's maps (clearcoat, sheen…).
 */
function withTextures(value: unknown, moved: (index: number) => number | null): unknown {
  if (!isRecord(value)) return value
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, inner]): [string, unknown][] => {
      if (!(key.endsWith('Texture') && isRecord(inner) && typeof inner.index === 'number'))
        return [[key, withTextures(inner, moved)]]
      const index = moved(inner.index)
      return index === null ? [] : [[key, { ...inner, index }]]
    }),
  )
}

/** glTF's material `base` (the file's, or none) wearing `desc`, its maps given by `textures`. */
function gltfMaterial(base: Json, desc: MaterialDesc, textures: MaterialTextures): Json {
  const {
    pbrMetallicRoughness: given,
    normalTexture: normal,
    occlusionTexture: occlusion,
    emissiveTexture: emissive,
    emissiveFactor: _emissive,
    extensions: givenExtensions,
    ...kept
  } = base
  const pbrGiven = jsonRecord(given)
  // A map still showing the file's picture keeps what the file set on it: its coordinates, scale,
  // strength, transform. Another picture is a map of its own.
  const map = (slot: TextureSlot, info: unknown) => {
    const image = textures.image(desc[slot])
    if (image === null) return undefined
    const index = textures.texture(image)
    const was = jsonRecord(info)
    const same = typeof was.index === 'number' && textures.shown(was.index) === image
    return same ? { ...was, index } : { index }
  }
  const opacity = desc.opacity ?? 1
  const metallicRoughness = pbrGiven.metallicRoughnessTexture
  const pbr = {
    baseColorFactor: [...hexToLinear(desc.color), opacity],
    metallicFactor: desc.metalness,
    roughnessFactor: desc.roughness,
    baseColorTexture: map('map', pbrGiven.baseColorTexture),
    // One picture holds both in glTF, roughness in green and metalness in blue.
    metallicRoughnessTexture:
      map('roughnessMap', metallicRoughness) ?? map('metalnessMap', metallicRoughness),
  }
  const moved = (index: number) => {
    const image = textures.shown(index)
    return image === null ? null : textures.texture(image)
  }
  const extensions = jsonRecord(
    withTextures(
      Object.fromEntries(
        Object.entries(jsonRecord(givenExtensions)).filter(
          ([name]) => !OWN_EXTENSIONS.includes(name),
        ),
      ),
      moved,
    ),
  )
  // A physical field over what else the file's extension holds (its maps, a volume's colour); a
  // field at its default, or a surface no longer physical, leaves the extension without it.
  for (const { field, extension, factor, none } of PHYSICAL_EXTENSIONS) {
    const value = desc.kind === 'physical' ? desc[field] : undefined
    const kept = Object.entries(jsonRecord(extensions[extension])).filter(([key]) => key !== factor)
    const fields = value === undefined || value === none ? kept : [...kept, [factor, value]]
    extensions[extension] = Object.fromEntries(fields)
  }
  for (const { extension } of PHYSICAL_EXTENSIONS)
    if (!Object.keys(jsonRecord(extensions[extension])).length) extensions[extension] = undefined
  if (desc.kind === 'basic') extensions.KHR_materials_unlit = {}
  const strength = desc.emissiveIntensity ?? 1
  if (desc.emissive && strength !== 1)
    extensions.KHR_materials_emissive_strength = { emissiveStrength: strength }
  return {
    ...kept,
    // A see-through material blends; otherwise the file's mode stays — a picture's own alpha may
    // cut it out or blend it.
    alphaMode: opacity < 1 ? 'BLEND' : kept.alphaMode,
    pbrMetallicRoughness: pbr,
    normalTexture: map('normalMap', normal),
    occlusionTexture: map('aoMap', occlusion),
    emissiveTexture: map('emissiveMap', emissive),
    emissiveFactor: desc.emissive ? hexToLinear(desc.emissive) : undefined,
    extensions: Object.values(extensions).some(value => value !== undefined)
      ? extensions
      : undefined,
  }
}

/** The names of the extensions `value` uses, wherever they stand. */
function extensionNames(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) extensionNames(item, found)
  if (!isRecord(value)) return found
  for (const [key, inner] of Object.entries(value)) {
    if (key === 'extensions' && isRecord(inner))
      for (const name of Object.keys(inner)) found.add(name)
    extensionNames(inner, found)
  }
  return found
}

/** The bytes buffer view `view` of the binary holds. */
function viewBytes(json: Json, bin: Uint8Array, view: number): Uint8Array {
  const entry = jsonRecords(json.bufferViews)[view] ?? {}
  const offset = Number(entry.byteOffset ?? 0)
  return bin.subarray(offset, offset + Number(entry.byteLength ?? 0))
}

/**
 * The model `path` holds, `original`, written again from `level`, the document it was read into.
 * Refused, saying why, for a `.gltf` (written back as a `.glb` only) or a file whose animations the
 * scene does not hold.
 */
export function writeModelScene(
  original: Uint8Array,
  path: string,
  level: Level,
  parts: ModelSceneParts,
): Uint8Array {
  const file = openGltf(original)
  if (!file.chunks)
    throw new GltfFileError(
      'a .gltf is not written back yet: export the model as one .glb to save it',
    )
  const source = file.json
  if (jsonRecords(source.animations).length)
    throw new GltfFileError('its animations would be lost: the scene of a model does not hold them')
  const bin = heldBuffer(file, 0) ?? new Uint8Array()

  const pieces: Uint8Array[] = []
  const views: Json[] = []
  const accessors: Json[] = []
  let length = 0
  const lay = (bytes: Uint8Array, target?: number): number => {
    const pad = (4 - (length % 4)) % 4
    if (pad) pieces.push(new Uint8Array(pad))
    length += pad
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength, target })
    pieces.push(bytes)
    length += bytes.byteLength
    return views.length - 1
  }
  const accessor = (
    values: Float32Array | Uint16Array | Uint32Array,
    type: string,
    componentType: number,
    target: number,
    extra: Json = {},
  ): number => {
    const view = lay(new Uint8Array(values.buffer, values.byteOffset, values.byteLength), target)
    const count = values.length / (SIZE[type] ?? 1)
    accessors.push({ bufferView: view, componentType, count, type, ...extra })
    return accessors.length - 1
  }

  // Every image of the file, its bytes laid again; a picture from elsewhere joins once named.
  const images: Json[] = []
  const imageAt = new Map<string, number>()
  const mimeOf: string[] = []
  for (const image of gltfImages(file)) {
    const entry = jsonRecords(source.images)[image.index] ?? {}
    const { bufferView: _view, ...rest } = entry
    images.push(
      image.place.kind === 'view'
        ? { ...rest, bufferView: lay(viewBytes(source, bin, image.place.view)) }
        : entry,
    )
    mimeOf.push(image.mime ?? '')
    imageAt.set(modelImagePath(path, image.index, image.mime), image.index)
  }
  const imageOf = (picture: string): number | null => {
    const known = imageAt.get(picture)
    if (known !== undefined) return known
    const own = modelImageOf(picture)
    if (own?.model === path && own.index < images.length) return own.index
    const read = parts.pictures.get(picture)
    if (!read) return null
    images.push({ mimeType: read.mime, bufferView: lay(read.bytes) })
    mimeOf.push(read.mime)
    imageAt.set(picture, images.length - 1)
    return images.length - 1
  }

  // A texture per image, on the sampler the file first showed it with.
  const shownBy = textureImages(source)
  const samplerOf = new Map<number, unknown>()
  for (const texture of jsonRecords(source.textures))
    if (typeof texture.source === 'number' && !samplerOf.has(texture.source))
      samplerOf.set(texture.source, texture.sampler)
  const textures: Json[] = []
  const textureAt = new Map<number, number>()
  const tools: MaterialTextures = {
    image: picture => (picture === undefined ? null : imageOf(picture)),
    texture: image => {
      const known = textureAt.get(image)
      if (known !== undefined) return known
      const extension = IMAGE_EXTENSION[mimeOf[image] ?? '']
      textures.push({
        sampler: samplerOf.get(image),
        ...(extension ? { extensions: { [extension]: { source: image } } } : { source: image }),
      })
      textureAt.set(image, textures.length - 1)
      return textures.length - 1
    },
    // As the reader takes it (`gltfScene.ts`): the texture's own image, else the one an extension
    // gives.
    shown: index => shownBy[index]?.[0]?.image ?? null,
  }

  // One material per material the file shared; one per look for a mesh added since.
  const materials: Json[] = []
  const materialAt = new Map<string, number>()
  const materialOf = (actor: ActorOf<'mesh'>): number => {
    const key = actor.materialShare ?? `own:${JSON.stringify(actor.material)}`
    const known = materialAt.get(key)
    if (known !== undefined) return known
    const share = Number(actor.materialShare)
    const base = Number.isInteger(share) ? (jsonRecords(source.materials)[share] ?? {}) : {}
    materials.push(gltfMaterial({ name: actor.name, ...base }, actor.material, tools))
    materialAt.set(key, materials.length - 1)
    return materials.length - 1
  }

  // One mesh per geometry and material: nodes the file drew one mesh with still share it.
  const meshes: Json[] = []
  const meshAt = new Map<string, number | null>()
  const meshOf = (actor: ActorOf<'mesh'>): number | null => {
    const material = materialOf(actor)
    const key = `${actor.geometry ?? `shape:${actor.id}`}|${material}`
    if (meshAt.has(key)) return meshAt.get(key) ?? null
    const block = parts.geometryOf(actor)
    if (!block?.positions.length) {
      meshAt.set(key, null)
      return null
    }
    const attributes: Json = {
      POSITION: accessor(block.positions, 'VEC3', FLOAT, ARRAY_BUFFER, geometryBounds(block)),
    }
    if (block.normals) attributes.NORMAL = accessor(block.normals, 'VEC3', FLOAT, ARRAY_BUFFER)
    if (block.uvs) attributes.TEXCOORD_0 = accessor(block.uvs, 'VEC2', FLOAT, ARRAY_BUFFER)
    const vertices = block.positions.length / 3
    const indices = block.indices
      ? vertices > 0xffff
        ? accessor(block.indices, 'SCALAR', UNSIGNED_INT, ELEMENT_ARRAY_BUFFER)
        : accessor(Uint16Array.from(block.indices), 'SCALAR', UNSIGNED_SHORT, ELEMENT_ARRAY_BUFFER)
      : undefined
    meshes.push({ name: actor.name, primitives: [{ attributes, indices, material }] })
    meshAt.set(key, meshes.length - 1)
    return meshes.length - 1
  }

  // Each actor a node, its children those naming it their parent.
  const nodeAt = new Map(level.actors.map((actor, index) => [actor.id, index]))
  const childrenOf = new Map<string, number[]>()
  level.actors.forEach((actor, index) => {
    if (actor.parentId === null || !nodeAt.has(actor.parentId)) return
    const siblings = childrenOf.get(actor.parentId) ?? []
    childrenOf.set(actor.parentId, siblings)
    siblings.push(index)
  })
  const nodes = level.actors.map(actor => {
    const { position, rotation, scale } = actor.transform
    const children = childrenOf.get(actor.id) ?? []
    const mesh = actor.kind === 'mesh' ? meshOf(actor) : null
    return {
      name: actor.name,
      translation: position.some(value => value !== 0) ? [...position] : undefined,
      rotation: rotation.some(value => value !== 0) ? quatOf(rotation) : undefined,
      scale: scale.some(value => value !== 1) ? [...scale] : undefined,
      mesh: mesh ?? undefined,
      children: children.length ? children : undefined,
    }
  })
  const roots = level.actors
    .filter(actor => actor.parentId === null || !nodeAt.has(actor.parentId))
    .map(actor => nodeAt.get(actor.id) ?? 0)

  // No fallback picture is written beside a WebP or KTX2 one: a reader must know its extension.
  const used = extensionNames({ materials, textures })
  const givenRequired = Array.isArray(source.extensionsRequired) ? source.extensionsRequired : []
  const required = [
    ...new Set([
      ...givenRequired.filter((name): name is string => typeof name === 'string'),
      ...Object.values(IMAGE_EXTENSION),
    ]),
  ].filter(name => used.has(name))
  const json = {
    asset: source.asset ?? { version: '2.0' },
    extensionsUsed: used.size ? [...used] : undefined,
    extensionsRequired: required.length ? required : undefined,
    scene: 0,
    scenes: [{ nodes: roots }],
    nodes,
    meshes,
    materials,
    textures: textures.length ? textures : undefined,
    images: images.length ? images : undefined,
    samplers: source.samplers,
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: length }],
  }
  // Its `undefined` members are left out: JSON writes none of them.
  return glb(json, pieces)
}
