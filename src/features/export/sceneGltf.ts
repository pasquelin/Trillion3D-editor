import type { Camera, Material, Mesh, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { ProjectModules } from '@/engine/projectModules'
import { cachedOn } from '@/engines/core/cachedOn'
import { lightActor } from '@/model/factory'
import type { Actor, ActorKind, ActorOf, Level, MaterialDesc } from '@/model/level'
import { PHYSICAL_SLOTS, TEXTURE_SLOTS } from '@/model/level'
import { safeFileName } from '@/model/project'
import { sceneBuilt } from '@/model/sceneBuilt'
import { layersOf } from '@/model/worldEdits'
import { instanceCount } from '@/model/foliageInstances'
import type { FrameWorld } from '@/runtime/afterFrame'
import { actorIdOf, meshGeometry, ownMapsRead, poseOf, type AssetSource } from '@/runtime/build'
import { applyLens, focusMethodOf, lensOf, NO_FOCUS, WIDESCREEN } from '@/runtime/lens'
import { createLevelSync } from '@/runtime/levelSync'
import { materialRecipe } from '@/runtime/materialParams'
import { buildMaterialFile, resolveMaterial } from '@/runtime/materialFiles'
import { isMesh } from '@/runtime/meshes'
import { disposeMaterial } from '@/runtime/textureShelf'
import { placesItsMaps, uvPlacement } from '@/runtime/uvTiling'
import { enabledScatters, enabledTerrains } from '@shared/domain/world'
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
  | 'shadow'
  | 'camera-look'
  | 'material-switch'
  | 'material-file'
  | 'picture'
  | 'landscape'
  | 'scatter'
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
  'planarReflection',
  'cubeCapture',
  'water',
  'waterExclusion',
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

/**
 * Whether the author switched off a shadow `actor` casts when it is placed: a light whose type is
 * placed without one (a point light, one glTF does not know) says nothing by casting none.
 */
const shadowSwitchedOff = (actor: Actor): boolean =>
  (actor.kind === 'mesh' ||
    (actor.kind === 'light' && lightActor(actor.light, actor.name).castShadow)) &&
  !actor.castShadow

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
    // A reader casts every shadow it casts: only the one switched off is another picture.
    if (shadowSwitchedOff(actor)) lost('shadow', actor.name, 'castShadow')
    if (actor.kind === 'camera') {
      // Its lens focuses in perspective alone (`isCine`).
      if (actor.projection !== 'orthographic' && focusMethodOf(actor) !== NO_FOCUS)
        lost('camera-look', actor.name, 'focus')
      if (Object.keys(actor.postProcess ?? {}).length > 0)
        lost('camera-look', actor.name, 'postProcess')
      if (actor.overscan) lost('camera-look', actor.name, 'overscan')
    }
  }
  if (enabledTerrains(layersOf(level)).length > 0) lost('landscape')
  if (enabledScatters(layersOf(level)).length > 0) lost('scatter')
  if ((level.foliage?.types ?? []).some(type => instanceCount(type.instances) > 0)) lost('foliage')
  // The sky, the background, the exposure and the image effects: glTF has none of them.
  lost('surroundings')
  return losses
}

/** A material file read and built, with every fault found on the way. */
type FileBuild = { material: Material; surface: MaterialDesc; faults: readonly string[] }

/** The material files of one export, each built once for every mesh that wears it alike. */
function createFileBuilds(engine: Engine, assets: AssetSource) {
  const builds = new Map<string, Promise<FileBuild>>()
  const made = async (path: string, doubleSided: boolean): Promise<FileBuild> => {
    const { file, faults } = await resolveMaterial(path, assets)
    const build = await buildMaterialFile(engine, file, assets, doubleSided)
    return {
      material: build.material,
      surface: file.surface,
      faults: [...faults, ...build.faults].map(fault => fault.message),
    }
  }
  return {
    of(path: string, doubleSided: boolean): Promise<FileBuild> {
      const key = `${doubleSided}|${path}`
      const known = builds.get(key)
      if (known) return known
      const building = made(path, doubleSided)
      builds.set(key, building)
      return building
    },
    /** Every build let go with its pictures, one still on its way once it lands. */
    async dispose(): Promise<void> {
      for (const built of await Promise.allSettled(builds.values()))
        if (built.status === 'fulfilled') disposeMaterial(built.value.material)
    },
  }
}

/**
 * Dresses `mesh` in the material file its actor names, its maps where the file lays them; one that
 * cannot be read leaves the mesh its own material, whose pictures are waited for then.
 */
async function wearFile(
  engine: Engine,
  mesh: Mesh,
  actor: ActorOf<'mesh'>,
  path: string,
  files: ReturnType<typeof createFileBuilds>,
): Promise<SceneLoss[]> {
  const lost = (why: string): SceneLoss => ({
    reason: 'material-file',
    actor: actor.name,
    field: `${path}: ${why}`,
  })
  try {
    const { material, surface, faults } = await files.of(path, actor.shape === 'plane')
    if (placesItsMaps(surface))
      mesh.geometry = meshGeometry(engine, actor, uvPlacement(surface), poseOf(mesh))
    mesh.material = material
    return faults.map(lost)
  } catch (error) {
    return [lost(messageOf(error)), ...(await ownPictures(mesh, actor))]
  }
}

/** The material's switches glTF has no word for, which the engine's writer passes over in silence. */
const switchesLost = (mesh: Mesh, actor: ActorOf<'mesh'>): SceneLoss[] =>
  ['wireframe', 'flatShading']
    .filter(field => [mesh.material].flat().some(material => material[field] === true))
    .map(field => ({ reason: 'material-switch', actor: actor.name, field }))

/** The camera a camera actor carries in the file: a game's is its world's, posed on the actor. */
function cameraOf(engine: Engine, actor: ActorOf<'camera'>): Camera {
  const camera = engine.camera.perspective()
  camera.name = `${actor.name} (camera)`
  const lens = lensOf(actor)
  applyLens(camera, lens)
  // Free, a view writes the shape it is drawn over: no view draws here.
  const aspect = lens.aspect ?? WIDESCREEN
  camera.aspect = aspect
  camera.right = lens.halfHeight * aspect
  camera.left = -camera.right
  return camera
}

/** Waits for the pictures of the material `mesh` was built with, each one not read said. */
async function ownPictures(mesh: Mesh, actor: ActorOf<'mesh'>): Promise<SceneLoss[]> {
  const { maps } = materialRecipe(actor.material, actor.shape === 'plane', actor.engine?.material)
  const [material] = [mesh.material].flat()
  if (maps.length === 0 || !material) return []
  await ownMapsRead(material)
  return maps
    .filter(([slot]) => !material[slot])
    .map(([, path]) => ({ reason: 'picture', actor: actor.name, field: path }))
}

/** The actors each thing the engine may leave out belongs to, a shared one to several: a node, a geometry, a material, a map. */
function ownersIn(root: Object3D, nameOf: (id: string) => string | undefined) {
  const owners = new WeakMap<object, Set<string>>()
  const own = (item: object, name: string) =>
    cachedOn(owners, item, () => new Set<string>()).add(name)
  root.traverse(object => {
    const id = actorIdOf(object)
    const name = id ? nameOf(id) : undefined
    if (!name) return
    own(object, name)
    if (!isMesh(object)) return
    own(object.geometry, name)
    for (const material of [object.material].flat()) {
      own(material, name)
      for (const slot of [...TEXTURE_SLOTS, ...PHYSICAL_SLOTS]) {
        const texture: unknown = material[slot]
        if (typeof texture === 'object' && texture) own(texture, name)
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
  const materials = createFileBuilds(engine, assets)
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
        if (actor.kind === 'camera') object.add(cameraOf(engine, actor))
        if (actor.kind !== 'mesh' || !isMesh(object)) return []
        const unread = actor.materialFile
          ? await wearFile(engine, object, actor, actor.materialFile, materials)
          : await ownPictures(object, actor)
        return [...unread, ...switchesLost(object, actor)]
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
    const skipped = written.skipped.flatMap(({ item, reason, field }): SceneLoss[] => {
      const loss = { reason, ...(field ? { field } : {}) }
      const names = [...(owners.get(item) ?? [])]
      return names.length > 0 ? names.map(actor => ({ ...loss, actor })) : [loss]
    })
    return { files, losses: [...losses, ...dressed.flat(), ...skipped] }
  } finally {
    // The nodes first, which wear them.
    try {
      sync.clear()
    } finally {
      await materials.dispose()
    }
  }
}
