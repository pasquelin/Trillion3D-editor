import { hungTransform } from '@/model/pawnParts'
import { hlodLayerFamily, linkOf, readChain } from '@/features/hlod/layerFamily'
import {
  entersPartition,
  partitionOf,
  partitionRefusal,
  sceneLayerOf,
  type PartitionRefusal,
} from '@/features/level/partitionRule'
import { actorsById } from '@/model/hierarchy'
import { modelFolderOfManifest } from '@/model/compiledModel'
import { LAYER_FILE_FIELDS } from '@/model/hlodLayer'
import type { Actor, ActorOf, JsonValue, Level, Transform } from '@/model/level'
import { composedTransform, quatOf } from '@/model/transforms'
import type { FileSystem } from '@/vfs/types'
import { withoutKey } from '@shared/collections'
import { ENGINE_CHAIN, isRecord, type HlodLayer, type Options } from './hlodModel'
import { listedOnce, modelSourceIn } from './modelSource'
import { worldFileOf, type WorldActorEntry } from './worldFile'

/**
 * A scene as the world its HLOD is built from (`docs/compiler/input-formats.md` « World files »):
 * each model actor placed by its source, under its own id, at its place in the world, with its
 * rule; the scene's grids and HLOD chain as the job's options, its layer files turned into the
 * compiler's layers, each named by its path. A model's own `.compile.json` is not read: the world
 * names everything.
 */

/** Why an actor that could stream is not in the world: the compiler's reasons, or the editor's. */
export type LeftOutReason = PartitionRefusal | 'mesh' | 'unsourced' | 'hidden'

export type SceneWorld = {
  /** The world file's text, every source a project path. */
  world: string
  /** The ids of the actors it places. */
  actors: string[]
  leftOut: { id: string; reason: LeftOutReason }[]
  options: Options
}

/** What an actor's rule says of it, under the names a world actor's `settings` take; the layer
 *  apart, as `hlod`. */
const RULE_SETTINGS = [
  'hlodInclude',
  'hlodInstance',
  'spatiallyLoaded',
  'runtimeGrid',
  'drawDistance',
  'farField',
]

/** A world actor's settings from its rule: what it names, none when it names nothing. */
export function worldSettingsOf(rule: Options | undefined): Record<string, JsonValue> | undefined {
  const settings: Record<string, JsonValue> = {}
  if (typeof rule?.hlodLayer === 'string') settings.hlod = rule.hlodLayer
  for (const field of RULE_SETTINGS) {
    const value = rule?.[field]
    if (value !== undefined && value !== null) settings[field] = value
  }
  return Object.keys(settings).length ? settings : undefined
}

/** Why `actor` stays out of the world, or null when it goes in by `source`. */
function leftOutOf(actor: Actor, source: string | null): LeftOutReason | null {
  const refused = partitionRefusal(actor)
  if (refused) return refused
  if (!actor.visible) return 'hidden'
  if (actor.kind !== 'model') return 'mesh'
  return source ? null : 'unsourced'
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
function worldPlaceOf(actor: Actor, byId: ReadonlyMap<string, Actor>): Transform {
  const chain: Actor[] = []
  for (
    let at: Actor | undefined = actor;
    at && !chain.includes(at);
    at = at.parentId ? byId.get(at.parentId) : undefined
  )
    chain.unshift(at)
  const [first, ...rest] = chain
  // Each hung where its parent hangs it: at a spring arm's socket (`hungTransform`).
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
export function sceneWorldEntryOf(
  level: Level,
  actor: ActorOf<'model'>,
  byId: ReadonlyMap<string, Actor> = actorsById(level),
): Omit<WorldActorEntry, 'source'> {
  const place = worldPlaceOf(actor, byId)
  const settings = worldSettingsOf(actor.partition)
  return {
    id: actor.id,
    translation: place.position,
    rotation: quatOf(place.rotation),
    scale: place.scale,
    ...(settings ? { settings } : {}),
  }
}

/** The open scene `level` as a world, its models' sources looked up in `fs`. */
export async function sceneWorldOf(fs: FileSystem, level: Level): Promise<SceneWorld> {
  const list = listedOnce(fs)
  const byId = actorsById(level)
  const entries: WorldActorEntry[] = []
  const leftOut: SceneWorld['leftOut'] = []
  const layers = new Set<string>()
  for (const actor of level.actors) {
    if (!entersPartition(actor)) continue
    const source =
      actor.kind === 'model' && actor.source
        ? await modelSourceIn(fs, modelFolderOfManifest(actor.source), list)
        : null
    const reason = leftOutOf(actor, source)
    if (reason || !source || actor.kind !== 'model') {
      leftOut.push({ id: actor.id, reason: reason ?? 'unsourced' })
      continue
    }
    const entry = { ...sceneWorldEntryOf(level, actor, byId), source }
    if (typeof entry.settings?.hlod === 'string') layers.add(entry.settings.hlod)
    entries.push(entry)
  }
  return {
    world: worldFileOf(entries),
    actors: entries.map(entry => entry.id),
    leftOut,
    options: await worldOptionsOf(level, [...layers]),
  }
}
