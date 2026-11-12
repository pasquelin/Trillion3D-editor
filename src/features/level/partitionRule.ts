import { z } from 'zod'
import {
  gridNamesOf,
  hasGrid,
  NO_OPTIONS,
  ruleFields,
  ruleWith,
  settingsOfRule,
  type Besides,
  type ObjectPatch,
  type ObjectSettings,
  type Options,
} from '@/features/compile/hlodModel'
import type { Actor, ActorOf, ComponentType, Level } from '@/model/level'
import { useLevelStore } from '@/stores/level'

/**
 * A scene's loading and HLOD, as a level holds them: its grids — the loading distances — in the
 * compiler's form and its default HLOD layer, a `.hlod.json` path (`Level.partition`), and each
 * actor's rule on the actor (`Actor.partition`), the compiler's names plus `hlodLayer`, its own
 * layer's path, so a copy takes it and a deletion drops it.
 */

export const partitionOf = (level: Level | null): Options => level?.partition ?? NO_OPTIONS

export const useScenePartition = (): Options => useLevelStore(state => partitionOf(state.level))

/**
 * The layer an actor that names none enters: a layer file's path, or null for the engine's default
 * chain.
 */
export const sceneLayerOf = (options: Options): string | null =>
  typeof options.hlodLayer === 'string' ? options.hlodLayer : null

/** What the build will take: anything else, the engine has not said it can stream or replace. */
export const entersPartition = (actor: Actor): boolean =>
  actor.kind === 'mesh' || actor.kind === 'model'

/**
 * Why the scene's build leaves an actor out whole, as the engine's world file refuses it
 * (`docs/compiler/input-formats.md` « World files », engine `40e9f9b6c0`): it stays an object of
 * its own, never streamed nor replaced. Null when it enters. Asked of the engine: every case but
 * `source`, the editor's own and for good (`LASTING`).
 */
export const PartitionRefusal = z.enum([
  'animated',
  'moving',
  'scripted',
  'source',
  'graphMaterial',
])
export type PartitionRefusal = z.infer<typeof PartitionRefusal>

/** Whether a model plays a clip or a graph: an animation set to play nothing leaves it still. */
function playsAnimation(actor: ActorOf<'model'>): boolean {
  const { animation } = actor
  if (!animation) return actor.animator !== undefined
  return animation.mode === 'graph' || Boolean(animation.clip)
}

/** The reasons that hold for good, by design: said before those the engine is asked to lift. */
const LASTING: ReadonlySet<PartitionRefusal | null> = new Set<PartitionRefusal | null>(['source'])

/** Why a component keeps its actor apart: a new type says its own. */
const COMPONENT_REFUSAL: Record<ComponentType, PartitionRefusal> = {
  script: 'scripted',
  rotator: 'scripted',
  oscillator: 'scripted',
  // Loaded by its own cell, a source would unload itself: it stays loaded, its actor apart.
  streamingSource: 'source',
}

export function partitionRefusal(actor: Actor): PartitionRefusal | null {
  const { components } = actor
  const lasting = components.find(one => one.enabled && LASTING.has(COMPONENT_REFUSAL[one.type]))
  if (lasting) return COMPONENT_REFUSAL[lasting.type]
  if (actor.kind === 'model' && playsAnimation(actor)) return 'animated'
  const first = components.find(one => one.enabled)
  if (first) return COMPONENT_REFUSAL[first.type]
  if (actor.kind === 'mesh' && (actor.physics === 'dynamic' || actor.physics === 'kinematic'))
    return 'moving'
  // A material graph is not compiled yet: the engine is asked to bake it into pictures.
  if (actor.kind === 'mesh' && actor.materialFile) return 'graphMaterial'
  return null
}

/** Why `actors` are left out together: a reason that holds for good first, as for one. */
export function partitionRefusalOf(actors: readonly Actor[]): PartitionRefusal | null {
  const reasons = actors.map(partitionRefusal)
  return reasons.find(reason => LASTING.has(reason)) ?? reasons.find(Boolean) ?? null
}

/** Whether the scene's build streams an actor: one it takes and does not leave out. */
export const streamedActor = (actor: Actor): boolean =>
  entersPartition(actor) && partitionRefusal(actor) === null

/**
 * What an actor sets for itself, among the scene's `options`: a grid the scene does not hold,
 * removed since or left behind in the scene it was pasted from, reads as the default.
 */
export const actorSettingsOf = (rule: Options | undefined, options: Options): ObjectSettings =>
  actorSettingsAmong(rule, gridNamesOf(options))

/** The same, among the grids `names`: what a count keyed on the names alone reads. */
export function actorSettingsAmong(
  rule: Options | undefined,
  names: readonly string[],
): ObjectSettings {
  const own = settingsOfRule(rule)
  const grid = own.runtimeGrid
  return {
    ...own,
    runtimeGrid:
      // The default grid, unwritten, is one too: named to leave a grid the scene sets for all.
      grid !== null && hasGrid(names, grid) ? grid : null,
  }
}

/**
 * An actor's rule with `patch` applied, `besides` what the scene sets for every object
 * (`everyObjectBesides`): no rule of the scene stands before an actor's own.
 */
export function withActorSettings(
  rule: Options | undefined,
  patch: ObjectPatch,
  besides: Besides,
): Options {
  const fields = ruleFields(rule, patch, besides)
  if (patch.hlodLayer !== undefined) fields.hlodLayer = patch.hlodLayer
  return ruleWith(rule ?? NO_OPTIONS, fields)
}

/** The actor holding `rule`: itself when that changes nothing, no field for an empty rule. */
export function withRule(actor: Actor, rule: Options): Actor {
  // An edit that leaves the rule as it was hands it back: no actor of hundreds to compare.
  if (rule === actor.partition) return actor
  const kept = Object.keys(rule).length ? rule : undefined
  return JSON.stringify(kept) === JSON.stringify(actor.partition)
    ? actor
    : { ...actor, partition: kept }
}
