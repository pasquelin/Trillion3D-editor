import type { Light, LoadedModel, LoadOptions, Material, Mesh, Object3D, Texture } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { EngineValues } from '@/engine/engineSettings'
import type { Actor, ActorOf, Transform, Vec3 } from '@/model/level'
import { cameraBody } from '@/engine/cameraBody'
import { asMarker, markerTokens } from '@/engine/markerPaint'
import { playerStartBody } from '@/engine/startBody'
import { capsuleSizeOf, socketOf } from '@/model/avatarParts'
import { railCurve, railLength, railPose } from '@/model/cameraRail'
import { CRANE_PIVOT } from '@/model/cameraCrane'
import { isCameraRig } from '@/model/factory'
import { isMaterialPath } from '@/model/materialAsset'
import { isMesh } from './meshes'
import {
  applyLightFields,
  applyMaterialFields,
  checkedParameters,
  fieldOf,
  madeAfresh,
  warnRefused,
  writeObjectFields,
} from './objectFields'
import { engineGeometry, heldGeometry } from './geometryBlocks'
import type { FrameWorld } from './afterFrame'
import { keep, lightReady, registerLight } from './lightFiles'
import { wearLightPattern, wearMaterialFile } from './materialFiles'
import { lightParameters } from './lightParams'
import { inPlaceFields, materialRecipe } from './materialParams'
import { placesItsMaps, placeUvs, uvPlacement, type UvPlacement } from './uvTiling'
import { withoutNulls } from '@shared/collections'
import { allWarned } from '@shared/promises'
import {
  fieldsOutOfKind,
  FROM_PARENT_FIELDS,
  iesFileOf,
  MODEL_OBJECT_FIELDS,
  sourceFileOf,
  type EngineTarget,
} from '@/model/engineFields'
import { isPlainRecord, writeOrNote } from '@shared/guards'
import { cachedOn } from '@/engines/core/cachedOn'
import { modelIn, ownOf } from './actors'
import { DEG } from '@shared/vec3'
import { modelLoaded, modelStale } from './modelLoadHook'
import { PREVIOUS_FORMAT_VERSION } from '#engine/packages/sdk-core/src/contracts/base.ts'
import type { LoadPriority } from '#engine/packages/sdk-core/src/contracts/loadPriority.ts'
import {
  prioritySetting,
  settingFits,
} from '#engine/packages/sdk-core/src/contracts/settingRules.ts'
import { cubeCaptureBody } from './cubeCaptures'
import { fogSphereBody } from './fogSpheres'
import { planarReflectionBody } from './planarReflections'
import { waterBody, waterExclusionBody } from './water'
import { hangBoom, holderOf, mountUnder, type Boom } from './mounts'

/**
 * A level's actors as engine objects. Shared by the editor's viewport, the play mode and every
 * exported game, so what the editor shows is what the game draws. No React, no editor store:
 * this file ships inside the exported player.
 */

/** Where an actor's files come from: the editor reads the project, an exported game its folder. */
export type AssetSource = {
  /** A URL the engine can fetch for a project path (`blob:` in the editor, relative in a game). */
  url(path: string): Promise<string>
  /**
   * What a document of the game says (`assetRead.ts`): the editor answers the one it holds,
   * unsaved edits included, before its file — what the viewport shows is what Play runs —, a game
   * fetches its file. Every loader reads through here, so the two cannot diverge.
   */
  read(path: string): Promise<unknown>
}

/**
 * The documents of one kind a game finds by name — its interfaces, control maps, Level Sequences:
 * the project's files in the editor, the export's index of them (`DOCUMENT_INDEXES`) in a game.
 */
export type DocumentSource = {
  /** Every document of that kind, by project path. */
  list(): Promise<string[]>
  read(path: string): Promise<unknown>
}

/** The id of the actor an engine object stands for, kept on the object itself. */
export const ACTOR_ID = 't3dActorId'

/** The actors hung under `object`, on its mount where it has one: a list of its own to move off. */
export const hungActors = (object: Object3D): Object3D[] =>
  holderOf(object).children.filter(child => typeof child.userData[ACTOR_ID] === 'string')

export function actorIdOf(object: Object3D | null): string | null {
  let current: Object3D | null = object
  while (current) {
    const id = current.userData[ACTOR_ID]
    if (typeof id === 'string') return id
    current = current.parent
  }
  return null
}

export function applyTransform(object: Object3D, transform: Transform): void {
  const [px, py, pz] = transform.position
  const [rx, ry, rz] = transform.rotation
  const [sx, sy, sz] = transform.scale
  object.position.set(px, py, pz)
  object.rotation.set(rx * DEG, ry * DEG, rz * DEG)
  object.scale.set(sx, sy, sz)
}

const size = (actor: ActorOf<'mesh'>, name: string, fallback: number) => {
  const value = actor.size[name]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function geometryOf(engine: Engine, actor: ActorOf<'mesh'>) {
  const g = engine.geometry
  switch (actor.shape) {
    case 'box':
      return g.box(size(actor, 'width', 1), size(actor, 'height', 1), size(actor, 'depth', 1))
    case 'sphere':
      return g.sphere(size(actor, 'radius', 0.5), 48, 24)
    case 'cylinder':
      return g.cylinder(
        size(actor, 'radiusTop', 0.5),
        size(actor, 'radiusBottom', 0.5),
        size(actor, 'height', 1),
        40,
      )
    case 'cone':
      return g.cone(size(actor, 'radius', 0.5), size(actor, 'height', 1), 40)
    case 'torus':
      return g.torus(size(actor, 'radius', 0.5), size(actor, 'tube', 0.2), 20, 56)
    case 'plane':
      return g.plane(size(actor, 'width', 4), size(actor, 'height', 4))
    case 'capsule':
      return g.capsule(size(actor, 'radius', 0.35), size(actor, 'length', 1), 8, 24)
  }
}

/**
 * A mesh actor's shape, its maps where `placement` says (its own material's unless a file it wears
 * places them) and, for the mode that reads the world, `pose` where it stands.
 */
export function meshGeometry(
  engine: Engine,
  actor: ActorOf<'mesh'>,
  placement: UvPlacement = uvPlacement(actor.material),
  pose?: ArrayLike<number>,
) {
  // A part read from a file draws its own geometry, on its own texture coordinates — its maps were
  // painted on them. Gone with its document, it draws the box around it, which its size keeps.
  const block = actor.geometry ? heldGeometry(actor.geometry) : null
  if (block) return engineGeometry(engine, block)
  const sized = (name: string, at: number) => size(actor, name, at)
  return placeUvs(geometryOf(engine, actor), actor.shape, sized, placement, pose)
}

/** Where an object stands in the world, read through every parent above it. */
export const poseOf = (object: Object3D): ArrayLike<number> =>
  object.updateWorldMatrix(true, false).matrixWorld.elements

/**
 * The slots each mesh's own material reads its pictures into (`meshMaterial`) and when all are
 * read, while it is held: gone once it is let go (`letGoOwnMaterial`), a picture landing after
 * that freed as it lands.
 */
const ownMaps = new WeakMap<Material, { slots: readonly string[]; loaded: Promise<unknown> }>()

/** Resolves once every picture of a mesh's own material is read or given up. */
export async function ownMapsRead(material: Material): Promise<void> {
  await ownMaps.get(material)?.loaded
}

/**
 * A mesh actor's own material at once, of its kind (`materialParams.ts`), with its engine fields
 * of the material; each map joins it once read, and `loaded` settles when every one has.
 */
export function meshMaterial(
  engine: Engine,
  actor: ActorOf<'mesh'>,
  assets: AssetSource,
): { material: Material; loaded: Promise<unknown> } {
  const { member, parameters, maps } = materialRecipe(
    actor.material,
    actor.shape === 'plane',
    actor.engine?.material,
  )
  // Made of the parameters the engine takes alone: its constructor checks none of them.
  const checked = checkedParameters(member, parameters)
  const material = engine.material[member](checked.parameters)
  warnRefused(material, actor.name, [
    ...checked.refused,
    ...applyMaterialFields(material, actor.engine?.material, parameters),
  ])
  const loaded = Promise.all(
    maps.map(([slot, path]) => attachMap(engine, material, slot, path, assets)),
  )
  ownMaps.set(material, { slots: maps.map(([slot]) => slot), loaded })
  return { material, loaded }
}

const isEngineTexture = (value: unknown): value is Texture =>
  typeof value === 'object' && value !== null && 'isTexture' in value && value.isTexture === true

/**
 * A mesh's own material let go with the pictures read into its slots: each was read for it alone
 * (`attachMap`), and freeing the material leaves them held. Once: a second call frees nothing.
 */
export function letGoOwnMaterial(material: Material): void {
  const own = ownMaps.get(material)
  if (!own) return
  ownMaps.delete(material)
  for (const slot of own.slots) {
    const texture: unknown = material[slot]
    if (isEngineTexture(texture)) texture.dispose()
  }
  material.dispose()
}

/** A map read into its slot; the engine decodes the colour slots as sRGB, the others as data. */
async function attachMap(
  engine: Engine,
  material: Material,
  slot: string,
  path: string,
  assets: AssetSource,
) {
  const map = await readAsset('texture', path, assets, url => engine.loader.texture(url))
  if (!map) return
  // Its material let go while it was read: nothing else would free it.
  if (!ownMaps.has(material)) return map.dispose()
  material[slot] = map
}

/** The engine light an actor stands for, made with the engine's defaults: its values are written
 *  by name with its engine fields (`writeOverrides`), checked, since the engine's constructor takes
 *  what its checks refuse (`docs/fr/ecarts-moteur.md`). */
function lightOf(engine: Engine, actor: ActorOf<'light'>): Light {
  return engine.light[actor.light]()
}

export type BuildOptions = {
  /** The editor draws what a game never shows: triggers, player starts, cameras. */
  editor: boolean
  /** The world that draws these objects: what their lights read is freed with it. */
  world: FrameWorld
  /** What a material file a mesh wears says of where its maps go, at each read: `null`, nothing. */
  placedByFile?: (mesh: Mesh, placement: UvPlacement | null) => void
}

/**
 * What an edit writes into an actor's object as it stands, as ADS's `applyMaterial` and
 * `applyLight` do: the numbers and colours of a mesh's own material (`own`, worn or covered by a
 * material file), its shadow, a light's colour, strength, reach and cone, and the engine fields by
 * name. Nothing here asks for a new object, geometry or material.
 */
export function applyValues(object: Object3D, actor: Actor, own: Material | null): void {
  if (actor.kind === 'mesh' && own) {
    const { parameters } = materialRecipe(
      actor.material,
      actor.shape === 'plane',
      actor.engine?.material,
    )
    const fields = inPlaceFields({ ...parameters, ...actor.engine?.material })
    warnRefused(own, actor.name, applyMaterialFields(own, fields, parameters))
    object.castShadow = actor.castShadow
  }
  if (actor.kind === 'light' && actor.lightPatternScale) {
    const light = object as Light // what `lightOf` built for this light actor
    light.lightPatternScale.set(...actor.lightPatternScale)
  }
  writeOverrides(object, actor)
}

/** The engine object for one actor, its own transform applied; children are attached by the caller. */
export function buildActor(
  engine: Engine,
  actor: Actor,
  assets: AssetSource,
  options: BuildOptions,
): Object3D {
  const object = buildBody(engine, actor, assets, options)
  object.name = actor.name
  object.userData[ACTOR_ID] = actor.id
  object.visible = actor.visible
  applyTransform(object, actor.transform)
  writeOverrides(object, actor)
  const mount = mountUnder(engine, object, actor)
  // Where a rig's camera rides, marked as it moves: a rail's dolly, a crane's mount and its arm.
  if (mount && options.editor && isCameraRig(actor)) {
    mount.add(rigMountMarker(engine))
    const boom = hangBoom(engine, object)
    if (boom) drawBoom(engine, boom)
  }
  // Hung nowhere yet: where it stands is its own pose. A parent's is read once it hangs under it.
  if (actor.kind === 'mesh' && isMesh(object) && uvPlacement(actor.material).mode === 'world')
    object.geometry = meshGeometry(engine, actor, undefined, poseOf(object))
  return object
}

/**
 * What the engine refuses of `written`, `actor`'s engine fields of `target`: the actor's fields
 * with `written` over them, written as a build writes them on an object of its kind made afresh —
 * a pair reads its other half, a stored one too. How an edit is checked before it is kept (the
 * schema carries no bounds); only its own fields are said, a refusal an older file left stopping no
 * edit. A body and wheels are checked by their own rules.
 */
export function refusedEdit(actor: Actor, target: EngineTarget, written: EngineValues): string[] {
  const refused = triedAsBuilt(actor, target, { ...actor.engine?.[target], ...written })
  return refused.filter(reason => Object.hasOwn(written, fieldOf(reason)))
}

/** `fields`, `actor`'s engine fields of `target`, written as its build writes them on an object of
 *  its kind made afresh: what the engine refuses. */
function triedAsBuilt(actor: Actor, target: EngineTarget, fields: EngineValues): string[] {
  if (target === 'light' && actor.kind === 'light')
    return writeLight(madeAfresh('light', actor.light), actor, fields)
  if (actor.kind !== 'mesh') return []
  if (target === 'object') return writeObjectFields(madeAfresh('object'), fields)
  if (target !== 'material') return []
  const { member, parameters } = materialRecipe(actor.material, actor.shape === 'plane', fields)
  return applyMaterialFields(madeAfresh('material', member), fields, parameters)
}

/**
 * Writes a light actor's values on `light` — those its type takes, its engine fields `fields` over
 * them —, a field left null, or refused, keeping the actor's own value under it. What the engine
 * refused.
 */
function writeLight(light: Light, actor: ActorOf<'light'>, fields: EngineValues = {}): string[] {
  const own = lightParameters(actor)
  return applyLightFields(light, actor.light, { ...own, ...withoutNulls(fields) }, own)
}

/**
 * Writes the actor's values and engine fields by name on its light — the values its type takes,
 * its fields over them —, its engine fields on its mesh, or a model's own on its model
 * (`writeModelFields`). Says those refused (`warnRefused`), with any its kind holds none of, which
 * an older file may have left (`fieldsOutOfKind`).
 */
function writeOverrides(object: Object3D, actor: Actor): void {
  const refused = fieldsOutOfKind(actor.kind, actor.engine).map(({ target, field }) =>
    actor.kind === 'model' && target === 'object'
      ? `${field}: a model holds no engine object field of that name`
      : `${field}: a ${actor.kind} holds no engine ${target} fields`,
  )
  // `as`: what `lightOf` built for this light actor.
  if (actor.kind === 'light')
    refused.push(...writeLight(object as Light, actor, actor.engine?.light))
  // `as`: what `buildBody` built for this mesh actor.
  if (actor.kind === 'mesh')
    refused.push(...writeObjectFields(object as Mesh, actor.engine?.object))
  if (actor.kind === 'model') {
    // Kept for the model still on its way, which `loadModel` writes them on as it lands.
    object.userData[MODEL_FIELDS] = actor.engine?.object
    const model = modelIn(object)
    if (model) refused.push(...writeModelFields(model, actor.engine?.object))
  }
  warnRefused(object, actor.name, refused)
}

/** What each compiled model held of its own engine fields as it landed, before any write. */
const landedFields = new WeakMap<Object3D, Record<string, unknown>>()

/**
 * Writes a compiled model's own engine fields (`MODEL_OBJECT_FIELDS`) on `model`, the root the
 * engine reads them on (`undersideObjects.ts`, `loadPriorityOf`), through its own checked members:
 * each one left out at what the model held as it landed, so a field taken away needs no new model
 * — its load priority at none, which follows its parent: the 128 it reads back with none written
 * would hold as its own. Its other fields are written only where their value changed: the engine
 * draws again what clears the grass at each write. A field from the parent is written at each
 * call, since it reads back a number, never the word or the none written. What the engine refused.
 */
function writeModelFields(model: Object3D, fields: unknown): string[] {
  const own = isPlainRecord(fields) ? fields : {}
  const landed = cachedOn(landedFields, model, () =>
    Object.fromEntries(
      MODEL_OBJECT_FIELDS.map(name => [
        name,
        FROM_PARENT_FIELDS.has(name) ? null : Reflect.get(model, name),
      ]),
    ),
  )
  const refused: string[] = []
  for (const name of MODEL_OBJECT_FIELDS) {
    const value = own[name] ?? landed[name]
    // A field from the parent reads back a number, never the word or the none written: written
    // each time, which the engine passes over where it holds it already (`assignRule`).
    if (FROM_PARENT_FIELDS.has(name) || Reflect.get(model, name) !== value)
      writeOrNote(() => Reflect.set(model, name, value), name, refused)
  }
  return refused
}

/**
 * The material file a mesh actor names, put on as each build of it lands; what the mesh wears —
 * its own material, or the file it wore before — shows until the first, the engine drawing it
 * until the new one is ready. Where the file places its maps it speaks for the mesh's geometry,
 * each time it is read: told to whoever keeps the mesh in step, or written at once on a mesh no
 * one does (a spawned one).
 */
export function wearActorFile(
  engine: Engine,
  mesh: Mesh,
  actor: ActorOf<'mesh'>,
  assets: AssetSource,
  options: BuildOptions,
): void {
  if (!actor.materialFile) return
  const placed =
    options.placedByFile ??
    ((worn: Mesh, placement: UvPlacement | null) => {
      if (placement) worn.geometry = meshGeometry(engine, actor, placement, poseOf(worn))
    })
  wearMaterialFile(
    engine,
    mesh,
    actor.materialFile,
    actor.shape === 'plane',
    assets,
    surface => placed(mesh, placesItsMaps(surface) ? uvPlacement(surface) : null),
    options.world,
  )
}

function buildBody(
  engine: Engine,
  actor: Actor,
  assets: AssetSource,
  options: BuildOptions,
): Object3D {
  switch (actor.kind) {
    case 'mesh': {
      const mesh = engine.object.mesh(
        meshGeometry(engine, actor),
        meshMaterial(engine, actor, assets).material,
      )
      mesh.castShadow = actor.castShadow
      wearActorFile(engine, mesh, actor, assets, options)
      return mesh
    }
    case 'light': {
      const light = lightOf(engine, actor)
      // The target rides with the light, one metre ahead on its -Z: rotating the actor aims it.
      light.target.position.set(0, 0, -1)
      light.add(light.target)
      // Read before `loadModel` hands the light back, so it is swapped in with its files on.
      // Settled whatever each read does: `lightReady` means every file is on or given up.
      const wearing: Promise<void>[] = []
      const reads = allWarned(
        [
          attachLightPattern(engine, light, actor, assets, options.world, wearing),
          attachLightFiles(engine, light, actor, assets),
        ],
        `light files of ${actor.name} failed`,
      )
      // Settled too: a function that fails to build is said once and never stops the level.
      const placed = Promise.all(wearing).then(
        () => undefined,
        error => console.warn(`[trillion3d-editor] light pattern of ${actor.name} failed`, error),
      )
      registerLight(light, options.world, reads, placed)
      return light
    }
    case 'trigger': {
      if (!options.editor) return engine.object.group()
      if (actor.shape === 'sphere' || actor.shape === 'capsule') return roundTrigger(engine, actor)
      const [x, y, z] = actor.extent
      const box = engine.math.box3()
      box.min.set(-x, -y, -z)
      box.max.set(x, y, z)
      return markerGroup(engine, engine.helper.box(box, '#36b998'))
    }
    case 'playerStart':
      return options.editor ? playerStartBody(engine) : engine.object.group()
    case 'camera':
      return options.editor ? cameraMarker(engine) : engine.object.group()
    case 'model': {
      const group = engine.object.group()
      group.userData[MODEL_SOURCE] = actor.source
      return group
    }
    case 'group':
    case 'bone':
      return engine.object.group()
    case 'armCamera':
      return options.editor ? armCameraMarker(engine, actor) : engine.object.group()
    case 'cameraRail':
      return options.editor ? railMarker(engine, actor) : engine.object.group()
    case 'cameraCrane':
      return options.editor ? craneMarker(engine) : engine.object.group()
    case 'bodyCapsule':
      return options.editor ? bodyCapsuleMarker(engine, actor) : engine.object.group()
    case 'constraint':
      return options.editor ? constraintMarker(engine) : engine.object.group()
    // The particles are the world's, not the node's (`runtime/particles/effects.ts`).
    case 'particleEffect':
      return options.editor ? particleMarker(engine) : engine.object.group()
    // Heard, never seen: the voice is the world's (`runtime/audio/soundWorld.ts`).
    case 'ambientSound':
      return options.editor ? speakerMarker(engine) : engine.object.group()
    case 'audioVolume': {
      if (!options.editor) return engine.object.group()
      const [x, y, z] = actor.extent
      const box = engine.math.box3()
      box.min.set(-x, -y, -z)
      box.max.set(x, y, z)
      // Yellow, an audio volume's colour in the editor.
      return markerGroup(engine, engine.helper.box(box, '#ffff00'))
    }
    // Drawn by the engine in the editor and in a game alike.
    case 'fogSphere':
      return fogSphereBody(engine, actor, options.editor)
    case 'planarReflection':
      return planarReflectionBody(engine, actor, options.editor)
    case 'cubeCapture':
      return cubeCaptureBody(engine, actor, options.editor)
    case 'water': {
      const mesh = waterBody(engine, actor)
      // Its own, with no picture to read: let go with the actor (`letGoOwnMaterial`).
      const material = ownOf(mesh)
      if (material) ownMaps.set(material, { slots: [], loaded: Promise.resolve() })
      return mesh
    }
    case 'waterExclusion':
      return waterExclusionBody(engine, actor, options.editor)
    // Plays, never seen: its sequence writes the scene's actors (`runtime/sequences.ts`).
    case 'sequencePlayer':
      return options.editor ? clapperMarker(engine) : engine.object.group()
  }
}

/** The sequences' colour, what a cinematic actor is drawn in. */
const CINEMA_LILAC = '#d4b4fd'

/** A Sequence Player: a film's clapperboard, its stick raised, in the sequences' colour. */
function clapperMarker(engine: Engine): Object3D {
  const ink = engine.material.meshBasic({ color: CINEMA_LILAC })
  const board = engine.object.mesh(engine.geometry.box(0.32, 0.22, 0.03), ink)
  const stick = engine.object.mesh(engine.geometry.box(0.32, 0.05, 0.03), ink)
  // Turned a quarter radian about its left end, which rests on the board's top corner.
  const open = 0.25
  stick.position.set(0.16 * Math.cos(open) - 0.16, 0.135 + 0.16 * Math.sin(open), 0)
  stick.rotation.z = open
  board.castShadow = stick.castShadow = false
  return markerGroup(engine, board, stick)
}

/** Where a sound stands and the way it faces (-Z, where a cone is heard): a small loudspeaker. */
function speakerMarker(engine: Engine): Object3D {
  const ink = engine.material.meshBasic({ color: '#37be37' })
  const body = engine.object.mesh(engine.geometry.box(0.14, 0.18, 0.12), ink)
  // A cone's axis is its +Y: laid on its side, its mouth toward -Z.
  const horn = engine.object.mesh(engine.geometry.cone(0.11, 0.14, 16), ink)
  horn.rotation.x = Math.PI / 2
  horn.position.z = -0.12
  body.castShadow = horn.castShadow = false
  return markerGroup(engine, body, horn)
}

/** Where an effect is born and the way it faces: a small star of light, and its up (+Y). */
function particleMarker(engine: Engine): Object3D {
  const core = engine.object.mesh(
    engine.geometry.sphere(0.07, 10, 6),
    engine.material.meshBasic({ color: '#ffb347' }),
  )
  core.castShadow = false
  const axis = engine.helper.arrow(
    engine.math.vector3(0, 1, 0),
    engine.math.vector3(0, 0, 0),
    0.4,
    '#ffb347',
  )
  return markerGroup(engine, core, axis)
}

/**
 * Whether `error` is the engine's refusal of a cache an older compiler wrote, which a compile again
 * cures: `STALE_CACHE`, or `UNSUPPORTED_FORMAT` for a format under the oldest the engine reads. Not
 * one above: a cache NEWER than the engine, written by a later editor, which a compile here would
 * replace with an older one.
 */
export function isStaleCache(error: unknown): boolean {
  if (!(error instanceof Error) || !('code' in error)) return false
  if (error.code === 'STALE_CACHE') return true
  if (error.code !== 'UNSUPPORTED_FORMAT' || !('details' in error)) return false
  const { details } = error
  return (
    isPlainRecord(details) &&
    typeof details.formatVersion === 'number' &&
    details.formatVersion < PREVIOUS_FORMAT_VERSION
  )
}

/** A model actor's manifest path, kept on its group until the scene it joins loads it. */
const MODEL_SOURCE = 't3dModelSource'
/** A model actor's engine object fields, kept on its group for its model to land with. */
const MODEL_FIELDS = 't3dModelFields'

/** What loads a compiled model: a world's scene, its load priority asked with it. */
export type ModelScene = {
  load(url: string, options?: Pick<LoadOptions, 'priority'>): Promise<LoadedModel>
}

/** The engine's rule of a priority (`prioritySetting`): off it, the engine refuses the load. */
const LOAD_PRIORITY_RULE = prioritySetting('loadPriority')

/**
 * A level's load priority as the load takes it: what the engine's rule fits (`settingFits`), a word
 * of its scale or a whole number from 0 to 255. Any other value is left out of the load, which the
 * engine would refuse whole and leave the model unloaded; `writeModelFields` then refuses the field
 * alone, as for any field.
 */
const loadPriorityTaken = (value: unknown): LoadPriority | undefined =>
  // `settingFits` fits only a word of the scale or a whole number on it: a `LoadPriority`.
  settingFits(LOAD_PRIORITY_RULE, value) ? (value as LoadPriority) : undefined

/**
 * Streams a compiled model into its actor's group, once the group is in a world's scene:
 * `scene.load` belongs to the world, which `buildActor` does not know. A light's files are read
 * first by the same call, so what waits on it (a swap, a capture) waits on them. Its load
 * priority goes with the load: written after it lands, a `critical` model would load at 128.
 */
export async function loadModel(
  scene: ModelScene,
  group: Object3D,
  assets: AssetSource,
  wanted: () => boolean = () => true,
): Promise<void> {
  await lightReady(group)
  const source = group.userData[MODEL_SOURCE]
  if (typeof source !== 'string' || !source || !wanted()) return
  try {
    const fields = group.userData[MODEL_FIELDS]
    const priority = loadPriorityTaken(isPlainRecord(fields) ? fields.loadPriority : undefined)
    const url = await assets.url(source)
    const model = await scene.load(url, priority === undefined ? undefined : { priority })
    // The view went, or the object left, while the model streamed: `scene.load` hung it at the
    // scene's root, where it would stay. A world disposed meanwhile is asked nothing for it: the
    // engine lets a disposed world off the models destroyed in it.
    if (!wanted()) {
      model.destroy()
      return
    }
    group.add(model)
    // Its engine fields as the actor holds them now: an edit made while it streamed included.
    const refused = writeModelFields(model, group.userData[MODEL_FIELDS])
    if (refused.length) warnRefused(model, group.name, refused)
    modelLoaded(source, model, scene)
  } catch (error) {
    // Wanted no more — its view gone with its world, or its object left —: what failed of it is
    // no one's to read.
    if (!wanted()) return
    // A cache an older compiler wrote is refused whole: the editor compiles it again, and the
    // manifest it writes loads the model anew.
    if (isStaleCache(error) && modelStale(source, error)) return
    console.warn(`[trillion3d-editor] model ${source} could not be loaded`, error)
  }
}

/**
 * What a file read for an actor gives, or null where it could not be read (said once): a map, a
 * light's file. Each goes through here with its own `load` of the URL the project path stands for.
 */
async function readAsset<T>(
  label: string,
  path: string,
  assets: AssetSource,
  load: (url: string) => Promise<T>,
): Promise<T | null> {
  try {
    return await load(await assets.url(path))
  } catch (error) {
    console.warn(`[trillion3d-editor] ${label} ${path} could not be read`, error)
    return null
  }
}

/**
 * A light pattern from an image: a light pattern material whose emission is the image
 * (`material.lightPattern`), the light's colour multiplied by it where it is projected.
 */
async function attachLightPattern(
  engine: Engine,
  light: Light,
  actor: ActorOf<'light'>,
  assets: AssetSource,
  world: FrameWorld,
  wearing: Promise<void>[],
) {
  const path = actor.lightPattern
  if (!path) return
  if (actor.lightPatternScale) light.lightPatternScale.set(...actor.lightPatternScale)
  // From a material file: worn once the light hangs in a scene, which is `lightPlaced`'s to await.
  if (isMaterialPath(path))
    return void wearing.push(wearLightPattern(engine, light, path, assets, world))
  const emissiveMap = await readAsset('light pattern', path, assets, url =>
    engine.loader.texture(url),
  )
  if (!emissiveMap) return
  const material = engine.material.lightPattern({ emissiveMap })
  if (keep(light, [material, emissiveMap])) light.lightPattern = material
}

/**
 * The files a lamp reads its light from: an IES profile for a point or a spot
 * (`loader.lightProfile`, the measured shape of its light), a picture for a rectangle
 * (`loader.texture`, what its light is multiplied by). A file that cannot be read leaves the lamp
 * as it is, and says so. The loader holds a profile weakly, so it needs no freeing.
 */
async function attachLightFiles(
  engine: Engine,
  light: Light,
  actor: ActorOf<'light'>,
  assets: AssetSource,
) {
  const iesProfile = iesFileOf(actor)
  const sourceTexture = sourceFileOf(actor)
  if (iesProfile) {
    const profile = await readAsset('IES profile', iesProfile, assets, url =>
      engine.loader.lightProfile(url),
    )
    if (profile) light.iesProfile = profile
  }
  if (sourceTexture) {
    const picture = await readAsset('source image', sourceTexture, assets, url =>
      engine.loader.texture(url),
    )
    if (picture && keep(light, [picture])) light.sourceTexture = picture
  }
}

/** Where a constraint holds and its axis: a small ball, and an arrow along its own up (+Y). */
function constraintMarker(engine: Engine): Object3D {
  const ball = engine.object.mesh(
    engine.geometry.sphere(0.08, 12, 8),
    engine.material.meshBasic({ color: '#3fb950' }),
  )
  ball.castShadow = false
  const axis = engine.helper.arrow(
    engine.math.vector3(0, 1, 0),
    engine.math.vector3(0, 0, 0),
    0.6,
    '#3fb950',
  )
  return markerGroup(engine, ball, axis)
}

/** A sphere or capsule trigger, drawn in the box trigger's colour as the edges of its volume. */
function roundTrigger(engine: Engine, actor: ActorOf<'trigger'>): Object3D {
  const radius = actor.radius ?? 1
  const geometry =
    actor.shape === 'sphere'
      ? engine.geometry.sphere(radius, 16, 8)
      : engine.geometry.capsule(radius, 2 * (actor.halfHeight ?? 1), 4, 16)
  const wire = engine.material.meshBasic({ color: '#36b998', wireframe: true })
  const shell = engine.object.mesh(geometry, wire)
  shell.castShadow = false
  return markerGroup(engine, shell)
}

/** An editor-only actor's look, its parts named markers: a drop lands past them, a capture hides
 *  them. */
function markerGroup(engine: Engine, ...parts: Object3D[]): Object3D {
  const group = engine.object.group()
  for (const part of parts) asMarker(part)
  group.add(...parts)
  return group
}

/** The arm's red, the danger token's, and the body's blue, the accent ink's: as the rig aids drew them. */
const ARM_RED = '#ff715b'
const BODY_BLUE = '#6193f3'
/** Metres: a rod thin enough to read as a line, thick enough to be clicked. */
const ARM_ROD = 0.015

/**
 * An arm camera as the view draws it: a red rod from its origin, the point it swings about, out to
 * its socket, where its camera hangs (`socketOf`). Built again when its length or offset changes.
 */
function armCameraMarker(engine: Engine, actor: ActorOf<'armCamera'>): Object3D {
  const [x, y, z] = socketOf(actor) ?? [0, 0, 0]
  const length = Math.hypot(x, y, z)
  if (length < 1e-4) return markerGroup(engine, engine.object.group())
  const rod = engine.object.mesh(
    engine.geometry.cylinder(ARM_ROD, ARM_ROD, length, 6),
    engine.material.meshBasic({ color: ARM_RED }),
  )
  rod.castShadow = false
  // A cylinder stands up its Y axis, centred: turned onto the arm and set halfway along it.
  rod.quaternion.setFromUnitVectors(
    engine.math.vector3(0, 1, 0),
    engine.math.vector3(x / length, y / length, z / length),
  )
  rod.position.set(x / 2, y / 2, z / 2)
  return markerGroup(engine, rod)
}

/** Pieces a rail's drawing lays along each segment of its curve: smooth round a bend. */
const RAIL_STEPS = 24
/** Metres: the dot at each of a rail's points. */
const RAIL_POINT = 0.05

/**
 * A camera rail as the view draws it: a lilac rod along its curve, the arm camera's thickness, and
 * a dot at each of its points. Built again when its points change; its mount is marked apart
 * (`rigMountMarker`), on the node that glides.
 */
function railMarker(engine: Engine, actor: ActorOf<'cameraRail'>): Object3D {
  const curve = railCurve(actor.points)
  const ink = engine.material.meshBasic({ color: CINEMA_LILAC })
  const dot = engine.geometry.sphere(RAIL_POINT, 10, 6)
  const parts = actor.points.map(([x, y, z]) => {
    const point = engine.object.mesh(dot, ink)
    point.position.set(x, y, z)
    return point
  })
  if (railLength(curve) > 1e-4) {
    const count = RAIL_STEPS * curve.segments.length
    const pose = new Float64Array(7)
    const along = Array.from({ length: count + 1 }, (_, at): Vec3 => {
      railPose(curve, at / count, false, pose)
      return [pose[0], pose[1], pose[2]]
    })
    const path = new engine.Path(along)
    parts.push(engine.object.mesh(engine.geometry.tube(path, count, ARM_ROD, 6), ink))
  }
  for (const part of parts) part.castShadow = false
  return markerGroup(engine, ...parts)
}

/** A rig's mount: the plate of a dolly, under the camera it carries. */
function rigMountMarker(engine: Engine): Object3D {
  const plate = engine.object.mesh(
    engine.geometry.box(0.3, 0.06, 0.4),
    engine.material.meshBasic({ color: CINEMA_LILAC }),
  )
  plate.castShadow = false
  return markerGroup(engine, plate)
}

/** Metres: a crane's beam, the side of its square section. */
const CRANE_BEAM = 0.06
/** Metres: how far behind the pivot a crane's counterweight hangs. */
const CRANE_TAIL = 0.6

/**
 * A camera crane's base as the view draws it: a plate on the ground and the column up to the pivot
 * its arm turns on. The arm is drawn apart (`drawBoom`), on the nodes that swing; nothing of it is
 * built again as it moves.
 */
function craneMarker(engine: Engine): Object3D {
  const ink = engine.material.meshBasic({ color: CINEMA_LILAC })
  const plate = engine.object.mesh(engine.geometry.box(0.8, 0.06, 0.8), ink)
  plate.position.set(0, 0.03, 0)
  const column = engine.object.mesh(engine.geometry.cylinder(0.05, 0.05, CRANE_PIVOT, 8), ink)
  column.position.set(0, CRANE_PIVOT / 2, 0)
  for (const part of [plate, column]) part.castShadow = false
  return markerGroup(engine, plate, column)
}

/**
 * A crane's arm as the view draws it, on the nodes its arm turns and stretches (`hangBoom`): a
 * beam of one metre stretched out to the arm's end, and behind the pivot a tail and its
 * counterweight, of their own size.
 */
function drawBoom(engine: Engine, { swing, reach }: Boom): void {
  const ink = engine.material.meshBasic({ color: CINEMA_LILAC })
  const beam = engine.object.mesh(engine.geometry.box(CRANE_BEAM, CRANE_BEAM, 1), ink)
  beam.position.set(0, 0, -0.5)
  const tail = engine.object.mesh(engine.geometry.box(CRANE_BEAM, CRANE_BEAM, CRANE_TAIL), ink)
  tail.position.set(0, 0, CRANE_TAIL / 2)
  const weight = engine.object.mesh(engine.geometry.box(0.25, 0.25, 0.3), ink)
  weight.position.set(0, 0, CRANE_TAIL)
  for (const part of [beam, tail, weight]) part.castShadow = false
  reach.add(markerGroup(engine, beam))
  swing.add(markerGroup(engine, tail, weight))
}

/**
 * An avatar's capsule as the view draws it: the blue wire cage of the body the physics holds,
 * centred on its origin, of its own height and radius (the engine's defaults where it sets none).
 */
function bodyCapsuleMarker(engine: Engine, actor: ActorOf<'bodyCapsule'>): Object3D {
  const { height, radius } = capsuleSizeOf(actor)
  const cage = engine.object.lineSegments(
    engine.geometry.wireframe(
      engine.geometry.capsule(radius, Math.max(0, height - 2 * radius), 4, 8),
    ),
    engine.material.line({ color: BODY_BLUE }),
  )
  return markerGroup(engine, cage)
}

/** ADS's film camera, unlit and outlined in the studio's marker tokens. */
function cameraMarker(engine: Engine): Object3D {
  const { fill, edge } = markerTokens()
  return markerGroup(engine, cameraBody(engine, fill, edge))
}
