import { inBatches } from '@shared/collections'
import { emptyLevel, IDENTITY } from '@/model/factory'
import { JsonValue, mapsOf, type ActorOf, type Transform } from '@/model/level'
import { urlPath } from '@/features/export/layout'
import { blendReadingOf } from '@/runtime/blendReading'
import { glb } from '@/runtime/gltfContainer'
import { writeModelScene, type PictureBytes } from '@/runtime/gltfSceneWrite'
import { normalizePath } from '@/vfs/types'
import { digest } from '@shared/hash'
import { fileOf, type MeshWorldParts } from './meshIdentity'
import type { WorldExtras } from './worldFile'

/**
 * A hand-placed mesh actor written as a glTF for the scene's world (`meshIdentity.ts` names it):
 * its shape or its held geometry, its material named by the file it wears, the graph's saved form
 * and the clip value the job names. The only part of the mesh code that needs the glTF writer,
 * loaded when a build starts.
 */

/** What the world holds of the meshes: their glTFs, and what the job is told of their materials. */
export type MeshFiles = {
  extras: WorldExtras
  /** The graph of each material they wear, as the job's `materials` entry names it. */
  graphs: Record<string, JsonValue>
  notes: string[]
}

/** How many glTFs are written at once. */
const WRITE_AT_ONCE = 4

/** An empty `.glb`: the file a mesh is written into, which the writer lays afresh. */
const EMPTY_GLB = glb({ asset: { version: '2.0' } }, [])

/** The mesh `actor` written as a glTF named `source`. */
async function meshFileOf(
  actor: ActorOf<'mesh'>,
  source: string,
  place: Transform,
  parts: MeshWorldParts,
) {
  const file = fileOf(actor)
  const look = file ? await parts.look(file) : null
  const surface = look?.surface ?? actor.material
  // The pictures the project holds files of are linked from the glTF and handed to the job once.
  const paths = [...new Set(mapsOf(surface))]
  const [geometry, baked, reads] = await Promise.all([
    parts.geometry(actor, place, surface),
    look && file ? parts.graph(file) : null,
    Promise.all(paths.map(path => parts.picture(path))),
  ])
  // A shape always has vertices, and a held block with none is left out at placement.
  if (!geometry?.positions.length)
    throw new Error(
      `${actor.name}: its geometry is empty (internal error: it should have been left out)`,
    )
  const notes = [...(look?.notes ?? []), ...(baked?.notes ?? [])]
  if (file && !look) notes.push(`${file} could not be read: its mesh keeps its own material`)
  const pictures = new Map<string, PictureBytes>()
  const linked = new Map<string, string>()
  paths.forEach((path, at) => {
    const read = reads[at]
    if (!read) return
    pictures.set(path, { mime: read.mime, bytes: read.bytes ?? new Uint8Array() })
    if (read.bytes === null) linked.set(path, normalizePath(path))
  })
  // Named after the file, else after the surface it keeps (part of the key): never after the
  // actor's name, which the key does not hold and unrelated meshes may share.
  const material = look && file ? file : `Material-${digest(JSON.stringify(actor.material))}`
  // The mesh alone, at the origin and unscaled, with no bone nor parent: the world places it.
  const alone: ActorOf<'mesh'> = {
    ...actor,
    parentId: null,
    transform: IDENTITY,
    material: surface,
    materialShare: undefined,
    skin: undefined,
    components: [],
  }
  const level = { ...emptyLevel('Mesh'), actors: [alone] }
  const properties = look?.properties
  // How the runtime draws it, the shadow catcher's rule included (`blendReading.ts`).
  const blend = look ? blendReadingOf(look) : 'opaque'
  const bytes = writeModelScene(EMPTY_GLB, source, level, {
    geometryOf: () => geometry,
    pictures,
    // The glTF stands at the world's top: the file's project path is its URI, percent-encoded.
    pictureUri: picture => {
      const path = linked.get(picture)
      return path && urlPath(path)
    },
    nodeOf: () => null,
    materialBase: () => ({
      name: material,
      // The pass the runtime draws it by, which the bake reads the graph through.
      ...(properties && blend === 'mask'
        ? { alphaMode: 'MASK', alphaCutoff: properties.opacityMaskClipValue }
        : blend !== 'opaque'
          ? { alphaMode: 'BLEND' }
          : {}),
      ...(properties?.twoSided ? { doubleSided: true } : {}),
    }),
  })
  const saved = baked?.graph
  return {
    bytes,
    material,
    notes,
    graph: saved
      ? {
          graph: saved.graph,
          textures: saved.textures,
          // The material's own clip value, which its HLOD cuts a mask at.
          ...(properties && blend === 'mask'
            ? { opacityMaskClipValue: properties.opacityMaskClipValue }
            : {}),
        }
      : null,
    images: [
      ...linked.values(),
      ...Object.values(saved?.textures ?? {}).map(one => normalizePath(one.image)),
    ],
  }
}

/** A mesh to write: its actor, and where it stands in the world. */
export type MeshToWrite = { actor: ActorOf<'mesh'>; place: Transform }

/**
 * The glTFs of `meshes` — by path, each with the first actor that made it — and the graph each
 * material of them names (`materials.<name>.graph` of the job): written once the build is sure to
 * run, never for a world that has not changed.
 */
export async function meshFilesOf(
  meshes: ReadonlyMap<string, MeshToWrite>,
  parts: MeshWorldParts | null,
): Promise<MeshFiles> {
  const files = new Map<string, Uint8Array>()
  const graphs: Record<string, JsonValue> = {}
  if (!parts) return { extras: { files, project: [] }, graphs, notes: [] }
  const images = new Set<string>()
  const notes = new Set<string>()
  // A few at a time: each is cpu and an engine shape, and all are held on the job at the end.
  const list = [...meshes]
  const made = await inBatches(list, WRITE_AT_ONCE, ([source, { actor, place }]) =>
    meshFileOf(actor, source, place, parts),
  )
  list.forEach(([source], at) => {
    const one = made[at]
    if (!one) return
    files.set(source, one.bytes)
    for (const image of one.images) images.add(image)
    // One entry for a material, however many glTFs wear it (the file names its graph alone).
    if (one.graph && !(one.material in graphs)) {
      // The graph's saved form is JSON the engine's types do not show as such: checked as it is.
      const entry = JsonValue.safeParse({ graph: one.graph })
      if (entry.success) graphs[one.material] = entry.data
      else notes.add(`${one.material}: its graph is not JSON, so the HLOD does not bake it`)
    }
    for (const note of one.notes) notes.add(note)
  })
  return { extras: { files, project: [...images] }, graphs, notes: [...notes] }
}
