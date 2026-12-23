import type { Mesh, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { ProjectModules } from '@/engine/projectModules'
import type { ActorKind, ActorOf, Level } from '@/model/level'
import { PHYSICAL_SLOTS, TEXTURE_SLOTS } from '@/model/level'
import { safeFileName } from '@/model/project'
import { sceneBuilt } from '@/model/sceneBuilt'
import { layersOf } from '@/model/worldEdits'
import { instanceCount } from '@/model/foliageInstances'
import type { FrameWorld } from '@/runtime/afterFrame'
import { actorIdOf, meshGeometry, meshMaterial, poseOf, type AssetSource } from '@/runtime/build'
import { applyLens, lensOf } from '@/runtime/lens'
import { createLevelSync } from '@/runtime/levelSync'
import { materialRecipe } from '@/runtime/materialParams'
import { buildMaterialFile, resolveMaterial } from '@/runtime/materialFiles'
import { isMesh } from '@/runtime/meshes'
import { placesItsMaps, uvPlacement } from '@/runtime/uvTiling'
import { messageOf } from '@shared/guards'

/**
 * The open scene as a glTF 2.0 file, by the engine's own writer (`scene.exportGlb`): its actors
 * built aside as a game builds them, in a scene of no world — nothing is drawn, the view is left
 * alone — once every picture and material file they wear is read. What the format cannot hold is
 * listed (`losses`): what the engine says it left out, and what never reaches the engine's writer.
 */

export type GltfFormat = 'glb' | 'gltf'

/** One thing the file does not hold, or holds otherwise than the scene shows it. */
export type SceneLoss = {
  /** The engine's reason (`GltfSkipReason`), or the editor's own (`OwnReason`). */
  reason: string
  /** The actor concerned, by name; absent for what is the whole scene's. */
  actor?: string
  /** The field concerned, or what was refused, where one is known. */
  field?: string
}

/** What the editor finds lost by itself: the engine's writer never meets it. */
export type OwnReason =
  | 'model'
  | 'actor-kind'
  | 'behaviour'
  | 'light-files'
  | 'material-file'
  | 'picture'
  | 'landscape'
  | 'foliage'
  | 'surroundings'

export type SceneGltf = {
  /** The files by name: the `.glb`, or the `.gltf` and the `.bin` it reads beside it. */
  files: Map<string, Uint8Array>
  losses: SceneLoss[]
}

/** The kinds glTF has no word for: their node is written, empty, where they stand. */
const NOT_IN_GLTF: ReadonlySet<ActorKind> = new Set<ActorKind>([
  'playerStart',
  'trigger',
  'constraint',
  'particleEffect',
  'ambientSound',
  'audioVolume',
  'fogSphere',
  'sequencePlayer',
  'armCamera',
  'cameraRail',
  'cameraCrane',
  'bodyCapsule',
])

/** The scene built aside is drawn by no world: no frame comes, nothing waits on one. */
const UNDRAWN: FrameWorld = { onFrame: () => () => undefined, invalidate: () => undefined }

/** No model is read: its triangles are in GPU pages, which the engine's writer cannot read. */
const NO_MODELS = { load: () => Promise.reject(new Error('An export reads no compiled model')) }

/** What of the scene the engine's writer is never handed. */
function ownLosses(level: Level): SceneLoss[] {
  const losses: SceneLoss[] = []
  const lost = (reason: OwnReason, actor?: string, field?: string) =>
    losses.push({ reason, ...(actor ? { actor } : {}), ...(field ? { field } : {}) })
  for (const actor of level.actors) {
    if (actor.kind === 'model') lost('model', actor.name)
    else if (NOT_IN_GLTF.has(actor.kind)) lost('actor-kind', actor.name, actor.kind)
    if (actor.components.length > 0 || (actor.kind === 'mesh' && actor.physics !== 'none'))
      lost('behaviour', actor.name)
    if (actor.kind === 'light')
      for (const field of [
        'lightPattern',
        'iesProfile',
        'sourceTexture',
      ] satisfies (keyof typeof actor)[])
        if (actor[field]) lost('light-files', actor.name, field)
  }
  if (layersOf(level).some(layer => layer.kind === 'relief')) lost('landscape')
  if ((level.foliage?.types ?? []).some(type => instanceCount(type.instances) > 0)) lost('foliage')
  // The sky, the background, the exposure and the image effects: glTF has none of them.
  lost('surroundings')
  return losses
}

/** Dresses `mesh` in the material file its actor names, its maps where the file lays them. */
async function wearFile(
  engine: Engine,
  mesh: Mesh,
  actor: ActorOf<'mesh'>,
  path: string,
  assets: AssetSource,
): Promise<SceneLoss[]> {
  const lost = (field: string): SceneLoss => ({ reason: 'material-file', actor: actor.name, field })
  try {
    const { file, faults } = await resolveMaterial(path, assets)
    const build = await buildMaterialFile(engine, file, assets, actor.shape === 'plane')
    mesh.material = build.material
    if (placesItsMaps(file.surface))
      mesh.geometry = meshGeometry(engine, actor, uvPlacement(file.surface), poseOf(mesh))
    return [...faults, ...build.faults].map(fault => lost(`${path}: ${fault.message}`))
  } catch (error) {
    return [lost(`${path}: ${messageOf(error)}`)]
  }
}

/** Dresses `mesh` in its own material with its pictures in, each one not read said. */
async function wearOwn(
  engine: Engine,
  mesh: Mesh,
  actor: ActorOf<'mesh'>,
  assets: AssetSource,
): Promise<SceneLoss[]> {
  const { maps } = materialRecipe(actor.material, actor.shape === 'plane', actor.engine?.material)
  if (maps.length === 0) return []
  const { material, loaded } = meshMaterial(engine, actor, assets)
  await loaded
  mesh.material = material
  return maps
    .filter(([slot]) => !material[slot])
    .map(([, path]) => ({ reason: 'picture', actor: actor.name, field: path }))
}

/** The actor each thing the engine may leave out belongs to: a node, a geometry, a material, a map. */
function ownersIn(root: Object3D, nameOf: (id: string) => string | undefined) {
  const owners = new Map<unknown, string>()
  root.traverse(object => {
    const id = actorIdOf(object)
    const name = id ? nameOf(id) : undefined
    if (!name) return
    owners.set(object, name)
    if (!isMesh(object)) return
    owners.set(object.geometry, name)
    for (const material of [object.material].flat()) {
      owners.set(material, name)
      for (const slot of [...TEXTURE_SLOTS, ...PHYSICAL_SLOTS]) {
        const texture: unknown = material[slot]
        if (texture) owners.set(texture, name)
      }
    }
  })
  return owners
}

/** `level` written as `format`, its files named after it. */
export async function sceneAsGltf(
  engine: Engine,
  document: Level,
  assets: AssetSource,
  modules: ProjectModules,
  format: GltfFormat,
): Promise<SceneGltf> {
  const level = sceneBuilt(document, modules)
  const scene = new engine.Scene()
  const sync = createLevelSync(engine, NO_MODELS, scene, assets, {
    editor: false,
    world: UNDRAWN,
    // Its node alone: no model is loaded for an export.
    drawnElsewhere: () => true,
  })
  try {
    // A material file is read here, and waited for: worn as a game wears it, it lands later.
    sync.sync({
      ...level,
      actors: level.actors.map(actor =>
        actor.kind === 'mesh' && actor.materialFile ? { ...actor, materialFile: undefined } : actor,
      ),
    })
    const losses = ownLosses(level)
    const dressed = await Promise.all(
      level.actors.map(async actor => {
        const object = sync.objectOf(actor.id)
        if (!object) return []
        if (actor.kind === 'camera') {
          // A game's camera is its world's, posed on the actor: here the actor carries one.
          const camera = engine.camera.perspective()
          camera.name = `${actor.name} (camera)`
          applyLens(camera, lensOf(actor))
          object.add(camera)
        }
        if (actor.kind !== 'mesh' || !isMesh(object)) return []
        return actor.materialFile
          ? wearFile(engine, object, actor, actor.materialFile, assets)
          : wearOwn(engine, object, actor, assets)
      }),
    )
    await sync.lightsReady()
    const names = new Map(level.actors.map(actor => [actor.id, actor.name]))
    const owners = ownersIn(scene, id => names.get(id))
    const base = safeFileName(level.name)
    const files = new Map<string, Uint8Array>()
    const written =
      format === 'glb'
        ? await scene.exportGlb()
        : await scene.exportGltf(undefined, { bufferUri: encodeURIComponent(`${base}.bin`) })
    if ('glb' in written) files.set(`${base}.glb`, written.glb)
    else {
      files.set(`${base}.gltf`, new TextEncoder().encode(JSON.stringify(written.json)))
      for (const buffer of written.buffers) files.set(`${base}.bin`, buffer)
    }
    const skipped = written.skipped.map(({ item, reason, field }): SceneLoss => {
      const actor = owners.get(item)
      return { reason, ...(actor ? { actor } : {}), ...(field ? { field } : {}) }
    })
    return { files, losses: [...losses, ...dressed.flat(), ...skipped] }
  } finally {
    sync.clear()
  }
}
