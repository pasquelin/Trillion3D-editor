import { modelImageFile } from '@/model/modelImage'
import { onceByKey } from '@/helpers/onceByKey'
import { mapsOf, type ActorOf, type MaterialDesc, type Transform } from '@/model/level'
import type { MaterialProperties } from '@/model/materialAsset'
import { blockDigest, heldGeometry, type GeometryBlock } from '@/runtime/geometryBlocks'
import type { SavedGraph } from '@/runtime/materialGraph'
import { uvPlacement } from '@/runtime/uvTiling'
import { normalizePath } from '@/vfs/types'
import { digest } from '@shared/hash'

/**
 * What names a hand-placed mesh actor as a model of the scene's world (`docs/compiler/input-formats.md`
 * « World files »): its shape or its held geometry written as a glTF (`meshWorld.ts`), its material
 * named by the material file it wears — `Materials/Rust.mtlx`, the exact glTF name the job's
 * `materials` setting names (`docs/compiler/hlod/graph-materials.md`). The mesh sits at the world's
 * origin; the world file places it, as it places any model. Nothing here needs the glTF writer.
 *
 * Its path in the world is made of three things: its key (`meshKeyOf`: the geometry's content, the
 * shape's size, the material's name), its pose (`meshPoseOf`, for maps that lie by the world) and
 * its stamp (what the material reads: its resolved file, its parents and its graph by content, its
 * pictures by size and date). The world file therefore changes with an edited material, parent,
 * graph or picture, and the build is stale then. None of it needs the engine: the geometry and the
 * graph are made only when a glTF is written.
 */

/**
 * How the glTFs the editor writes itself are named: at the world's top, where the engine's world
 * driver serves a model's files as the scene does (an image's URI is then its project path, which
 * no `..` could name), under a name no project file takes.
 */
export const MESH_PREFIX = '_scene_mesh-'

/** What a material file the mesh wears says, read without the engine. */
export type MaterialLook = {
  /** The surface the glTF material holds where no graph output replaces it. */
  surface: MaterialDesc
  properties: Pick<MaterialProperties, 'blendMode' | 'twoSided' | 'opacityMaskClipValue'>
  /** The file as the build reads it, its parents and functions resolved: its stamp, by content. */
  content: string
  /** The files it is read from: the file, its parents, its functions. */
  files: string[]
  /** The pictures it names: its surface's maps and its graph's images. */
  pictures: string[]
  /** What the file refused, in words for the build's result. */
  notes: string[]
}

/** A picture a mesh wears: its kind, and its bytes when the project holds no file of it. */
export type MeshPicture = { mime: string; bytes: Uint8Array | null }

/** What a mesh is written from: the engine and the project behind them. */
export type MeshWorldParts = {
  /**
   * The geometry the mesh draws: its held block, or its shape made into one, where `place` is the
   * pose the maps lie by for world-placed UVs, `surface` the material they are placed by (the
   * mesh's own, or its file's); null draws nothing.
   */
  geometry: (
    actor: ActorOf<'mesh'>,
    place: Transform,
    surface: MaterialDesc,
  ) => Promise<GeometryBlock | null>
  /**
   * A picture a map names; null when it does not read. `bytes` null: the project holds the file
   * itself, which a glTF links to (the job is handed it once) rather than holds a copy of.
   */
  picture: (path: string) => Promise<MeshPicture | null>
  /** The material file `path` as the build reads it; null when it does not read. */
  look: (path: string) => Promise<MaterialLook | null>
  /** The graph of the file `path` as a job names it: null for none, or one the engine refuses. */
  graph: (path: string) => Promise<{ graph: SavedGraph | null; notes: string[] }>
  /** What the project holds of the file `path`: its size and date as a text, not its bytes. */
  stamp: (path: string) => Promise<string>
}

/** `parts`, each material file, graph, picture and stamp read once, by its normalised path. */
export function onceParts(parts: MeshWorldParts): MeshWorldParts {
  const pictures = onceByKey((path: string) => parts.picture(path))
  const looks = onceByKey((path: string) => parts.look(path))
  const graphs = onceByKey((path: string) => parts.graph(path))
  const stamps = onceByKey((path: string) => parts.stamp(path))
  return {
    geometry: parts.geometry,
    picture: path => pictures.get(normalizePath(path)),
    look: path => looks.get(normalizePath(path)),
    graph: path => graphs.get(normalizePath(path)),
    stamp: path => stamps.get(normalizePath(path)),
  }
}

/** The material file `actor` wears, normalised, once; null when it wears none. */
export const fileOf = (actor: ActorOf<'mesh'>): string | null =>
  actor.materialFile ? normalizePath(actor.materialFile) : null

/** The block `actor` holds, null when it holds none or it was let go. */
export const heldBlockOf = (actor: ActorOf<'mesh'>): GeometryBlock | null =>
  actor.geometry ? heldGeometry(actor.geometry) : null

/** Whether `actor` holds a block with no vertex: it draws nothing, where a shape always draws. */
export function meshDrawsNothing(actor: ActorOf<'mesh'>): boolean {
  const block = heldBlockOf(actor)
  return block !== null && block.positions.length === 0
}

/**
 * What makes two meshes the same model, apart from what their material reads: what they draw —
 * the content of the block they hold (`blockDigest`, once per block), else the shape and its size,
 * which is what a block let go draws — and the material they wear. A material file is named by its
 * path here, its content is the stamp's; the surface a file-wearing mesh keeps for when the file is
 * let go is the glTF's fallback, so part of it. A scale or a place is the world's.
 *
 * Not in it: the actor's engine material and object fields and its `castShadow`, which a glTF has
 * no place for (`docs/fr/ecarts-moteur.md`).
 */
function madeOf(actor: ActorOf<'mesh'>): string {
  const block = heldBlockOf(actor)
  const drawn = block ? ['block', blockDigest(block)] : [actor.shape, actor.size]
  const file = fileOf(actor)
  return JSON.stringify([drawn, file ?? actor.material, file ? actor.material : null])
}

/**
 * Each key, by its actor object: a drag of one actor asks for every other's. One made of a block's
 * content is kept with the block it was read for, held weakly (a history keeps actor objects long
 * after their block is let go): a block let go draws its box, another key.
 */
const keys = new WeakMap<ActorOf<'mesh'>, { key: string; block: WeakRef<GeometryBlock> | null }>()

/**
 * Whether the maps of `actor` lie by the world: by the surface it draws with — its material file's
 * when `files` says so (`meshPlacedFiles`), else its own.
 */
const placedByWorld = (actor: ActorOf<'mesh'>, files: ReadonlyMap<string, boolean>): boolean => {
  const file = fileOf(actor)
  return (
    (file === null ? undefined : files.get(file)) ?? uvPlacement(actor.material).mode === 'world'
  )
}

/**
 * What names the model of `actor` before its pose and its stamp: the same for the same geometry
 * and material. Free of the pose and of what a material file says, so it can always be compared.
 */
export function meshKeyOf(actor: ActorOf<'mesh'>): string {
  const known = keys.get(actor)
  const block = heldBlockOf(actor)
  // The same block still held, or none then and now: a block collected since is not `null`.
  if (known && (known.block ? known.block.deref() === block : block === null)) return known.key
  const key = digest(madeOf(actor))
  keys.set(actor, { key, block: block && new WeakRef(block) })
  return key
}

/**
 * What the pose adds to the name of a mesh: the pose of a shape the engine makes, whose maps lie
 * by the world (`files` says which material files place theirs so; a block still held keeps the
 * coordinates it was read with, one let go is a shape again), else `'0'`: two such meshes are two
 * glTFs.
 */
export function meshPoseOf(
  actor: ActorOf<'mesh'>,
  place: Transform,
  files: ReadonlyMap<string, boolean> = NO_FILES,
): string {
  return heldBlockOf(actor) === null && placedByWorld(actor, files)
    ? digest(JSON.stringify(place))
    : '0'
}

const NO_FILES: ReadonlyMap<string, boolean> = new Map()

/**
 * Whether each material file the meshes of `actors` wear places its maps by the world; the files
 * that do not read are not in it.
 */
async function meshPlacedFiles(
  actors: readonly ActorOf<'mesh'>[],
  parts: MeshWorldParts,
): Promise<Map<string, boolean>> {
  const paths = [...new Set(actors.flatMap(actor => fileOf(actor) ?? []))]
  const looks = await Promise.all(paths.map(path => parts.look(path)))
  return new Map(
    paths.flatMap((path, at): [string, boolean][] => {
      const look = looks[at]
      return look ? [[path, uvPlacement(look.surface).mode === 'world']] : []
    }),
  )
}

const MESH_SOURCE = new RegExp(`^${MESH_PREFIX}([0-9a-f]+)-([0-9a-f]+)-([0-9a-f]+)\\.glb$`)

/** The path in the world of the glTF of a mesh of the key `key`, the pose and the stamp. */
export const meshSourceOf = (key: string, pose: string, stamp: string): string =>
  `${MESH_PREFIX}${key}-${pose}-${stamp}.glb`

/** The key, pose and stamp a mesh's built path is made of; null for a path that is no mesh's. */
export function meshPartsOf(source: string): { key: string; pose: string; stamp: string } | null {
  const found = MESH_SOURCE.exec(source)
  return found?.[1] && found[2] && found[3]
    ? { key: found[1], pose: found[2], stamp: found[3] }
    : null
}

/** What the material of a mesh reads: one stamp, and the files it comes from. */
export type MeshStamp = { stamp: string; files: string[] }

/**
 * What a mesh's stamp is of: its material file (normalised), or the pictures of its own material.
 * Not its pose nor its shape: dragging a mesh never reads a material again.
 */
export function stampKeyOf(actor: ActorOf<'mesh'>): string {
  const known = stampKeys.get(actor)
  if (known !== undefined) return known
  const key = fileOf(actor) ?? `own:${mapsOf(actor.material).map(normalizePath).join('|')}`
  stampKeys.set(actor, key)
  return key
}

/** Each stamp key, by its actor object: a drag asks for every built mesh's at each frame. */
const stampKeys = new WeakMap<ActorOf<'mesh'>, string>()

/**
 * The stamp of each material the meshes of `actors` wear, by `stampKeyOf`, each read once. It is
 * made of the resolved material file by content (a file saved again unchanged is the same) and of
 * its pictures by size and date (their bytes are not read). The files are read as `parts` reads
 * them: the saved ones for a build, the open documents' for what tells a built mesh stale, since
 * the viewport draws the open one. `files` are what a change to makes the stamp read again: the
 * material file asked for included, whether or not it reads, so that creating or fixing it is
 * heard.
 */
async function meshStampsOf(
  actors: readonly ActorOf<'mesh'>[],
  parts: MeshWorldParts,
): Promise<Map<string, MeshStamp>> {
  const stampOf = async (actor: ActorOf<'mesh'>): Promise<MeshStamp> => {
    const file = fileOf(actor)
    const look = file ? await parts.look(file) : null
    const pictures = (look?.pictures ?? mapsOf(actor.material)).map(normalizePath)
    const files = [
      ...(file ? [file] : []),
      ...(look?.files ?? []).map(normalizePath),
      ...pictures.map(modelImageFile),
    ]
    const held = await Promise.all(pictures.map(path => parts.stamp(path)))
    return {
      stamp: digest(JSON.stringify([look?.content ?? null, held])),
      files: [...new Set(files)].sort(),
    }
  }
  const first = new Map<string, ActorOf<'mesh'>>()
  for (const actor of actors) {
    const key = stampKeyOf(actor)
    if (!first.has(key)) first.set(key, actor)
  }
  return new Map(
    await Promise.all(
      [...first].map(async ([key, actor]): Promise<[string, MeshStamp]> => [
        key,
        await stampOf(actor),
      ]),
    ),
  )
}

/**
 * What a build and the staleness of a built mesh read of `actors` (mesh actors): which material
 * files place their maps by the world, and so key a mesh by its pose (`meshKeyOf`), and each
 * material's stamp (`stampKeyOf`).
 */
export async function stampsFor(
  actors: readonly ActorOf<'mesh'>[],
  parts: MeshWorldParts,
): Promise<{ placed: Map<string, boolean>; stamps: Map<string, MeshStamp> }> {
  const [placed, stamps] = await Promise.all([
    meshPlacedFiles(actors, parts),
    meshStampsOf(actors, parts),
  ])
  return { placed, stamps }
}
