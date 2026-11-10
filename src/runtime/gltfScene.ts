import { clamp } from '@shared/numeric'
import { colourFromLinearRgb } from '@shared/domain/color'
import { sameValues } from '@/helpers/objects'
import { createActor, IDENTITY, meshActor } from '@/model/factory'
import type { Actor, ActorOf, MaterialDesc, Transform, Vec3 } from '@/model/level'
import { modelImagePath } from '@/model/modelImage'
import { eulerOf, tidy } from '@/model/transforms'
import { decompose } from './animation/quat'
import { readFloats, readIndices } from './gltfAccessors'
import {
  GltfFileError,
  gltfName,
  heldBuffer,
  jsonRecord,
  jsonRecords,
  openGltf,
} from './gltfContainer'
import { gltfImages, gltfMaterials, type GltfMaterial } from './gltfImages'
import { boxSizeOf, type GeometryBlock } from './geometryBlocks'

/**
 * A glTF model read as a scene, as Blender imports one: each node an actor under its parent, a
 * node drawing a mesh of one material a mesh actor, one of several materials a group holding a
 * mesh actor per material; a node drawing nothing an empty group, a joint of a skin a bone, and a
 * mesh a skin bends names those bones (`MeshActor.skin`). Each mesh actor draws a geometry
 * block (`geometryBlocks.ts`), shared where nodes share a mesh, and wears its material as the file
 * describes it — its maps the images inside the file (`Models/Car.glb#images/2.png`) —, shared with
 * every actor of the same material (`materialShare`).
 */

type Json = Record<string, unknown>

const TRIANGLES = 4
/** The extensions whose meshes this reader cannot unpack. */
const PACKED = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression']

const nameOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null
const numbers = (value: unknown, fallback: number[]): number[] =>
  Array.isArray(value) && value.every(item => typeof item === 'number') ? value : fallback
const vec3 = (values: readonly number[]): Vec3 => [
  tidy(values[0] ?? 0),
  tidy(values[1] ?? 0),
  tidy(values[2] ?? 0),
]

/** Where a node stands under its parent: its translation, rotation and scale, or its matrix's. */
function transformOf(node: Json): Transform {
  const matrix = numbers(node.matrix, [])
  if (matrix.length === 16) {
    const { t, q, s } = decompose(matrix)
    return { position: vec3(t), rotation: eulerOf(q), scale: vec3(s) }
  }
  const [x = 0, y = 0, z = 0, w = 1] = numbers(node.rotation, [0, 0, 0, 1])
  return {
    position: vec3(numbers(node.translation, [0, 0, 0])),
    rotation: eulerOf([x, y, z, w]),
    scale: vec3(numbers(node.scale, [1, 1, 1])),
  }
}

/** The slots of the level's material each glTF map fills: one picture can fill two. */
const SLOTS: Record<string, (keyof MaterialDesc)[]> = {
  baseColor: ['map'],
  normal: ['normalMap'],
  // glTF keeps roughness in green and metalness in blue: the channels the level's maps read.
  metallicRoughness: ['roughnessMap', 'metalnessMap'],
  occlusion: ['aoMap'],
  emissive: ['emissiveMap'],
}

/** A physical field the level's material takes from one number of a glTF material extension. */
type PhysicalField = 'transmission' | 'ior' | 'thickness' | 'clearcoat' | 'clearcoatRoughness'

/**
 * The physical fields glTF keeps in material extensions: the extension, its number, the value it
 * means when absent and the range the level's field takes. Read here, written by
 * `gltfSceneWrite.ts`: glass (transmission, index, thickness) and varnish.
 */
export const PHYSICAL_EXTENSIONS: readonly {
  field: PhysicalField
  extension: string
  factor: string
  none: number
  range: [number, number]
}[] = [
  {
    field: 'transmission',
    extension: 'KHR_materials_transmission',
    factor: 'transmissionFactor',
    none: 0,
    range: [0, 1],
  },
  { field: 'ior', extension: 'KHR_materials_ior', factor: 'ior', none: 1.5, range: [1, 3] },
  {
    field: 'thickness',
    extension: 'KHR_materials_volume',
    factor: 'thicknessFactor',
    none: 0,
    range: [0, Infinity],
  },
  {
    field: 'clearcoat',
    extension: 'KHR_materials_clearcoat',
    factor: 'clearcoatFactor',
    none: 0,
    range: [0, 1],
  },
  {
    field: 'clearcoatRoughness',
    extension: 'KHR_materials_clearcoat',
    factor: 'clearcoatRoughnessFactor',
    none: 0,
    range: [0, 1],
  },
]

/** The physical fields a material's `extensions` give; none for a material without them. */
function physicalOf(extensions: Json): Partial<Pick<MaterialDesc, PhysicalField>> {
  const found: Partial<Pick<MaterialDesc, PhysicalField>> = {}
  for (const { field, extension, factor, range } of PHYSICAL_EXTENSIONS) {
    const value = jsonRecord(extensions[extension])[factor]
    if (typeof value === 'number') found[field] = clamp(value, ...range)
  }
  return found
}

/** Material `index` of the file as the level describes one; glTF's default material for none. */
function materialOf(
  json: Json,
  index: number | null,
  maps: GltfMaterial['maps'],
  picture: (image: number) => string,
): MaterialDesc {
  const material = index === null ? {} : jsonRecord(jsonRecords(json.materials)[index])
  const pbr = jsonRecord(material.pbrMetallicRoughness)
  const extensions = jsonRecord(material.extensions)
  const base = numbers(pbr.baseColorFactor, [1, 1, 1, 1])
  const emissive = numbers(material.emissiveFactor, [0, 0, 0])
  const strength = jsonRecord(extensions.KHR_materials_emissive_strength).emissiveStrength
  const opacity = material.alphaMode === 'BLEND' ? (base[3] ?? 1) : 1
  const physical = physicalOf(extensions)
  const unlit = 'KHR_materials_unlit' in extensions
  const desc: MaterialDesc = {
    // Glass and varnish are the physical surface's: an unlit one shows neither.
    ...(unlit ? { kind: 'basic' } : Object.keys(physical).length ? { kind: 'physical' } : {}),
    ...(unlit ? {} : physical),
    color: colourFromLinearRgb(base),
    roughness: clamp(Number(pbr.roughnessFactor ?? 1), 0, 1),
    metalness: clamp(Number(pbr.metallicFactor ?? 1), 0, 1),
    ...(opacity < 1 ? { opacity: clamp(opacity, 0, 1) } : {}),
    ...(emissive.some(value => value > 0)
      ? {
          emissive: colourFromLinearRgb(emissive),
          emissiveIntensity: typeof strength === 'number' ? strength : 1,
        }
      : {}),
  }
  const slotted: Record<string, string> = {}
  // A texture's own image first, else the one an extension gives (WebP, KTX2): `maps` lists them
  // in that order.
  for (const { slot, image, via } of maps)
    for (const field of SLOTS[slot] ?? [])
      if (via === null || !(field in slotted)) slotted[field] = picture(image)
  return { ...desc, ...slotted }
}

/** A primitive's geometry; null for one this reader cannot draw (lines, points, packed data). */
function blockOf(json: Json, bin: Uint8Array, primitive: Json): GeometryBlock | null {
  if (Number(primitive.mode ?? TRIANGLES) !== TRIANGLES) return null
  const attributes = jsonRecord(primitive.attributes)
  const read = (name: string, size: number) => {
    const index = attributes[name]
    const values = typeof index === 'number' ? readFloats(json, bin, index) : null
    return values?.size === size ? values.values : null
  }
  const positions = read('POSITION', 3)
  if (!positions) return null
  const indices = typeof primitive.indices === 'number'
  const joints = read('JOINTS_0', 4)
  const weights = read('WEIGHTS_0', 4)
  const skinned = joints && weights
  return {
    positions,
    normals: read('NORMAL', 3),
    uvs: read('TEXCOORD_0', 2),
    indices: indices ? readIndices(json, bin, Number(primitive.indices)) : null,
    joints: skinned ? Uint16Array.from(joints) : null,
    weights: skinned ? weights : null,
  }
}

/** Sixteen numbers a joint, column-major, the identity for each when the skin gives none. */
function inverseBindOf(json: Json, bin: Uint8Array | null, skin: Json, joints: number): number[] {
  const index = skin.inverseBindMatrices
  const read = typeof index === 'number' && bin ? readFloats(json, bin, index) : null
  if (read?.size === 16 && read.values.length === joints * 16) return Array.from(read.values)
  return Array.from({ length: joints }, () => [
    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
  ]).flat()
}

/**
 * The model `path` holds, `bytes`, as the actors of a scene; each geometry block given to `hold`,
 * which answers the id its actors name it by, and each actor made of a node given to `from` with
 * the node's rank in the file — what its animations name it by. Refused, saying why, for meshes
 * this reader cannot unpack, or data kept in a file beside a `.gltf`.
 */
export function readModelScene(
  bytes: Uint8Array,
  path: string,
  hold: (block: GeometryBlock) => string,
  from: (actorId: string, node: number) => void = () => {},
): Actor[] {
  const file = openGltf(bytes)
  const { json } = file
  const packed = PACKED.filter(name =>
    (Array.isArray(json.extensionsUsed) ? json.extensionsUsed : []).includes(name),
  )
  if (packed.length)
    throw new GltfFileError(
      `its meshes are packed (${packed.join(', ')}): export the model without mesh compression to open it as a scene`,
    )
  const bin = heldBuffer(file, 0)
  if (!bin && jsonRecords(json.meshes).length)
    throw new GltfFileError(
      'it keeps its geometry in a file beside it: export it as a single .glb to open it as a scene',
    )
  const materials = gltfMaterials(file)
  const images = gltfImages(file, materials)
  const picture = (image: number) => modelImagePath(path, image, images[image]?.mime ?? null)
  const worn = new Map<number | null, MaterialDesc>()
  const wear = (index: number | null) => {
    const known = worn.get(index)
    if (known) return known
    const made = materialOf(
      json,
      index,
      index === null ? [] : (materials[index]?.maps ?? []),
      picture,
    )
    worn.set(index, made)
    return made
  }
  const meshes = jsonRecords(json.meshes)
  const nodes = jsonRecords(json.nodes)
  const drawn = new Map<string, { id: string; size: Record<string, number> } | null>()
  const drawnOf = (mesh: number, at: number, primitive: Json) => {
    const key = `${mesh}:${at}`
    if (!drawn.has(key)) {
      const block = bin ? blockOf(json, bin, primitive) : null
      drawn.set(key, block && { id: hold(block), size: boxSizeOf(block) })
    }
    return drawn.get(key) ?? null
  }

  const actors: Actor[] = []
  const skins = jsonRecords(json.skins)
  /** Every skin's joints: their nodes are bones, never groups. */
  const joints = new Set(skins.flatMap(skin => numbers(skin.joints, [])))
  /** The bone actor each joint node became. */
  const boneOf = new Map<number, string>()
  /** The meshes a skin bends, given their bones once every node is walked. */
  const bent: { actor: ActorOf<'mesh'>; skin: number }[] = []
  /** A mesh actor drawing primitive `at` of mesh `mesh`, named `name`; none it cannot draw. */
  const part = (
    mesh: number,
    at: number,
    name: string,
    parentId: string | null,
    place: Transform,
    skin: number | null,
  ): string | null => {
    const primitive = jsonRecords(meshes[mesh]?.primitives)[at] ?? {}
    const geometry = drawnOf(mesh, at, primitive)
    if (!geometry) return null
    const material = typeof primitive.material === 'number' ? primitive.material : null
    const actor: ActorOf<'mesh'> = {
      ...meshActor('box', name, place),
      parentId,
      size: geometry.size,
      geometry: geometry.id,
      material: wear(material),
      materialShare: material === null ? 'default' : String(material),
    }
    actors.push(actor)
    if (skin !== null) bent.push({ actor, skin })
    return actor.id
  }
  const materialList = jsonRecords(json.materials)
  // The nodes on the way down: a file whose nodes name an ancestor as a child stops there.
  const walking = new Set<number>()
  const visit = (index: number, parentId: string | null) => {
    const node = nodes[index]
    if (!node || walking.has(index)) return
    const children = numbers(node.children, [])
    const mesh = typeof node.mesh === 'number' ? node.mesh : null
    const skin = typeof node.skin === 'number' && skins[node.skin] ? node.skin : null
    const joint = joints.has(index)
    const primitives = mesh === null ? [] : jsonRecords(meshes[mesh]?.primitives)
    // Unnamed in the file: its mesh's name, else, at the root, the model's — never a bare rank.
    const name =
      nameOf(node.name) ??
      nameOf(meshes[mesh ?? -1]?.name) ??
      (parentId === null ? gltfName(path) : `Node ${index}`)
    if (mesh !== null && primitives.length === 1 && children.length === 0 && !joint) {
      const id = part(mesh, 0, name, parentId, transformOf(node), skin)
      if (id) from(id, index)
      return
    }
    const kind = joint ? 'bone' : 'group'
    const group = { ...createActor(kind, { name }), parentId, transform: transformOf(node) }
    actors.push(group)
    from(group.id, index)
    if (joint) boneOf.set(index, group.id)
    primitives.forEach((primitive, at) => {
      const material = typeof primitive.material === 'number' ? primitive.material : -1
      const worn = nameOf(materialList[material]?.name)
      if (mesh !== null) part(mesh, at, worn ?? `${name} ${at + 1}`, group.id, IDENTITY, skin)
    })
    walking.add(index)
    for (const child of children) visit(child, group.id)
    walking.delete(index)
  }
  const scenes = jsonRecords(json.scenes)
  const chosen = scenes[typeof json.scene === 'number' ? json.scene : 0]
  const childOf = new Set(nodes.flatMap(node => numbers(node.children, [])))
  const roots = chosen
    ? numbers(chosen.nodes, [])
    : nodes.map((_, index) => index).filter(index => !childOf.has(index))
  for (const root of roots) visit(root, null)
  for (const { actor, skin } of bent) {
    const entry = skins[skin] ?? {}
    const nodesOf = numbers(entry.joints, [])
    const bones = nodesOf.flatMap(node => boneOf.get(node) ?? [])
    // A joint outside the scene walked: the mesh is drawn as it lies, unbent.
    if (bones.length === nodesOf.length)
      actor.skin = { joints: bones, inverseBind: inverseBindOf(json, bin, entry, bones.length) }
  }
  return withoutLoneRoot(actors)
}

/**
 * `actors` without the group a file often wraps everything in — its one root, placing nothing —:
 * under the model's own row in the Outliner, it would name the model a second time.
 */
function withoutLoneRoot(actors: Actor[]): Actor[] {
  const roots = actors.filter(actor => actor.parentId === null)
  const [root] = roots
  if (roots.length !== 1 || root?.kind !== 'group' || !sameValues(root.transform, IDENTITY))
    return actors
  return actors.flatMap(actor =>
    actor === root ? [] : [actor.parentId === root.id ? { ...actor, parentId: null } : actor],
  )
}
