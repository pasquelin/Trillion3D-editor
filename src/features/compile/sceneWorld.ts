import { hungTransform } from '@/model/mounts'
import { hlodLayerFamily, linkOf, readChain } from '@/features/hlod/layerFamily'
import {
  entersPartition,
  partitionOf,
  partitionRefusal,
  sceneLayerOf,
  type PartitionRefusal,
  type PlacedActor,
} from '@/features/level/partitionRule'
import { actorsById } from '@/model/hierarchy'
import { modelFolderOfManifest } from '@/model/compiledModel'
import { saysOwnSwitches } from '@/model/engineFields'
import { LAYER_FILE_FIELDS } from '@/model/hlodLayer'
import type { Actor, ActorOf, JsonValue, Level, Transform } from '@/model/level'
import { composedTransform, quatOf } from '@/model/transforms'
import type { FileSystem } from '@/vfs/types'
import { withoutKey } from '@shared/collections'
import {
  ENGINE_CHAIN,
  isRecord,
  OBJECT_SETTING_FIELDS,
  type HlodLayer,
  type Options,
} from './hlodModel'
import { listedOnce, modelSourceIn } from './modelSource'
import {
  meshDrawsNothing,
  meshKeyOf,
  meshPoseOf,
  meshSourceOf,
  onceParts,
  stampKeyOf,
  stampsFor,
  type MeshStamp,
  type MeshWorldParts,
} from './meshIdentity'
import type { MeshFiles, MeshToWrite } from './meshWorld'
import { worldFileOf, type WorldActorEntry } from './worldFile'

/**
 * A scene as the world its HLOD is built from (`docs/compiler/input-formats.md` « World files »):
 * each model actor placed by its source, under its own id, at its place in the world, with its
 * rule; the scene's grids and HLOD chain as the job's options, its layer files turned into the
 * compiler's layers, each named by its path. A hand-placed mesh actor goes in as a glTF the editor
 * writes (`meshWorld.ts`), its material graph named in the job's `materials`. A model's own
 * `.compile.json` is not read: the world names everything.
 */

/** Why an actor that could stream is not in the world: the compiler's reasons, or the editor's. */
export type LeftOutReason = PartitionRefusal | 'mesh' | 'unsourced' | 'hidden' | 'modelSwitches'

export type SceneWorld = {
  /** The world file's text, every source a project path. */
  world: string
  /** The ids of the actors it places. */
  actors: string[]
  leftOut: { id: string; reason: LeftOutReason }[]
  options: Options
  /**
   * Writes the meshes' glTFs and names their graphs: what the job is handed besides the project's
   * files, with `materials` for its options. Called once the build will run, so a world that has
   * not changed writes nothing.
   */
  meshes: () => Promise<MeshFiles>
}

/** A world actor's settings from its rule: what it names, none when it names nothing. */
export function worldSettingsOf(rule: Options | undefined): Record<string, JsonValue> | undefined {
  const settings: Record<string, JsonValue> = {}
  if (typeof rule?.hlodLayer === 'string') settings.hlod = rule.hlodLayer
  for (const field of OBJECT_SETTING_FIELDS) {
    const value = rule?.[field]
    if (value !== undefined && value !== null) settings[field] = value
  }
  return Object.keys(settings).length ? settings : undefined
}

/**
 * Why `actor` stays out of the world whatever its source, or null: what the game drives, a hidden
 * actor, a mesh the glTF cannot hold — one bound to bones is the game's to bend — or that draws
 * nothing, a model or a mesh saying of its own object what the engine does not by itself — its
 * grass under it, how it moves (`saysOwnSwitches`): the built world is one model, read by its own
 * root alone (`undersideObjects.ts`, `castingMark.ts`, `offsetRow.ts`), so such an actor draws
 * itself, its word read. A built world is stale for an actor that has come to have one, until the
 * next build leaves it out.
 */
export function leftOutReason(actor: PlacedActor): LeftOutReason | null {
  const refused = partitionRefusal(actor)
  if (refused) return refused
  if (!actor.visible) return 'hidden'
  if (actor.kind === 'mesh' && (actor.skin || meshDrawsNothing(actor))) return 'mesh'
  return saysOwnSwitches(actor) ? 'modelSwitches' : null
}

/**
 * The compiler's layers from the layer files `paths` name and every layer their chains reach, as
 * the engine builds a chain: ending at an always-loaded layer (`linkOf`).
 */
async function layersFrom(paths: readonly string[]): Promise<HlodLayer[]> {
  const reached = new Set<string>()
  for (const path of paths)
    for (const layer of (await readChain(path, { built: true })).chain) reached.add(layer)
  return [...reached].map(path => {
    const file = hlodLayerFamily.value(path)
    const parent = linkOf(file).parent
    const settings = Object.fromEntries(
      Object.entries(file).filter(
        ([field]) => field !== 'parent' && !LAYER_FILE_FIELDS.includes(field),
      ),
    )
    return { ...settings, name: path, ...(parent && reached.has(parent) ? { parent } : {}) }
  })
}

/**
 * The job's options: the scene's grids and settings for every object, and its HLOD — the scene's
 * layer chain and the actors' own, or the engine's chain for objects naming none.
 */
async function worldOptionsOf(level: Level, actorLayers: readonly string[]): Promise<Options> {
  const partition = partitionOf(level)
  // The editor's own field: the layer is said as `hlod.default` below.
  const options = withoutKey(partition, 'hlodLayer')
  const scene = sceneLayerOf(partition)
  if (scene === null && actorLayers.length === 0)
    return { ...options, hlod: isRecord(partition.hlod) ? partition.hlod : {} }
  const files = await layersFrom(scene === null ? actorLayers : [scene, ...actorLayers])
  // Objects naming no layer go through the engine's chain when the scene names none.
  const layers = scene === null ? [...ENGINE_CHAIN, ...files] : files
  return { ...options, hlod: { layers, default: scene ?? 'hlod0' } }
}

/** Where `actor` stands in the world: its pose folded through every parent above it. */
export function worldPlaceOf(actor: Actor, byId: ReadonlyMap<string, Actor>): Transform {
  const chain: Actor[] = []
  for (
    let at: Actor | undefined = actor;
    at && !chain.includes(at);
    at = at.parentId ? byId.get(at.parentId) : undefined
  )
    chain.unshift(at)
  const [first, ...rest] = chain
  // Each hung where its parent hangs it: on a rig's mount (`hungTransform`).
  return rest.reduce(
    (world, one) =>
      composedTransform(
        world,
        hungTransform(one.parentId ? byId.get(one.parentId) : undefined, one.transform),
      ),
    first?.transform ?? actor.transform,
  )
}

/**
 * What the world says of the model actor `actor` but its source: its place in the world, and its
 * rule. A build writes it with the source; the edit view compares it with the built one.
 */
export function worldEntryAt(
  actor: PlacedActor,
  place: Transform,
): Omit<WorldActorEntry, 'source'> {
  const settings = worldSettingsOf(actor.partition)
  return {
    id: actor.id,
    translation: place.position,
    rotation: quatOf(place.rotation),
    scale: place.scale,
    ...(settings ? { settings } : {}),
  }
}

/**
 * The open scene `level` as a world, its models' sources looked up in `fs`. Given `given`, its
 * hand-placed mesh actors are placed in it too, each by a glTF `SceneWorld.meshes` writes; without,
 * they are left out.
 */
export async function sceneWorldOf(
  fs: FileSystem,
  level: Level,
  given?: MeshWorldParts,
): Promise<SceneWorld> {
  const list = listedOnce(fs)
  const byId = actorsById(level)
  const entries: WorldActorEntry[] = []
  const leftOut: SceneWorld['leftOut'] = []
  const layers = new Set<string>()
  // Each material file and picture read once for the meshes sharing them; stamped before any
  // glTF is made, so a world that has not changed makes none.
  const parts = given ? onceParts(given) : null
  const placedActors = level.actors.filter(entersPartition)
  const reasons = new Map(placedActors.map(actor => [actor.id, leftOutReason(actor)]))
  const meshes = placedActors.filter(
    (actor): actor is ActorOf<'mesh'> =>
      actor.kind === 'mesh' && parts !== null && reasons.get(actor.id) === null,
  )
  // Each model folder's source looked up once, beside the stamps: instances share their folder.
  const folders = new Set(
    placedActors.flatMap(actor =>
      actor.kind === 'model' && actor.source && reasons.get(actor.id) === null
        ? [modelFolderOfManifest(actor.source)]
        : [],
    ),
  )
  const sourceOf = async (folder: string): Promise<[string, string | null]> => [
    folder,
    await modelSourceIn(fs, folder, list),
  ]
  const [{ placed, stamps }, sources] = await Promise.all([
    parts
      ? stampsFor(meshes, parts)
      : { placed: new Map<string, boolean>(), stamps: new Map<string, MeshStamp>() },
    Promise.all([...folders].map(sourceOf)).then(found => new Map(found)),
  ])
  const written = new Map<string, MeshToWrite>()
  for (const actor of placedActors) {
    const reason = reasons.get(actor.id) ?? null
    if (reason !== null) {
      leftOut.push({ id: actor.id, reason })
      continue
    }
    const place = worldPlaceOf(actor, byId)
    let source: string | null = null
    if (actor.kind === 'model') {
      if (actor.source) source = sources.get(modelFolderOfManifest(actor.source)) ?? null
    } else {
      // Actors drawing the same geometry in the same material share one glTF.
      const stamp = stamps.get(stampKeyOf(actor))
      if (stamp) {
        source = meshSourceOf(meshKeyOf(actor), meshPoseOf(actor, place, placed), stamp.stamp)
        if (!written.has(source)) written.set(source, { actor, place })
      }
    }
    if (source === null) {
      leftOut.push({ id: actor.id, reason: actor.kind === 'mesh' ? 'mesh' : 'unsourced' })
      continue
    }
    const entry = { ...worldEntryAt(actor, place), source }
    if (typeof entry.settings?.hlod === 'string') layers.add(entry.settings.hlod)
    entries.push(entry)
  }
  return {
    world: worldFileOf(entries),
    actors: entries.map(entry => entry.id),
    leftOut,
    options: await worldOptionsOf(level, [...layers]),
    // The glTF writer is loaded when a build asks for the files, never to compare a scene.
    meshes: async () => (await import('./meshWorld')).meshFilesOf(written, parts),
  }
}
