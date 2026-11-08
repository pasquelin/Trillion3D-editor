import { z } from 'zod'
import {
  gridName,
  gridsOf,
  NO_OPTIONS,
  ruleFields,
  ruleWith,
  sameGrid,
  settingsOfRule,
  type ObjectPatch,
  type ObjectSettings,
  type Options,
} from '@/features/compile/hlodModel'
import type { Actor, ActorOf, Level } from '@/model/level'
import { useLevelStore } from '@/stores/level'
import { withoutKey } from '@shared/collections'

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
 * its own, never streamed nor replaced. Null when it enters. Asked of the engine: every case.
 */
export const PartitionRefusal = z.enum(['animated', 'moving', 'scripted', 'graphMaterial'])
export type PartitionRefusal = z.infer<typeof PartitionRefusal>

/** Whether a model plays a clip or a graph: an animation set to play nothing leaves it still. */
function playsAnimation(actor: ActorOf<'model'>): boolean {
  const { animation } = actor
  if (!animation) return actor.animator !== undefined
  return animation.mode === 'graph' || Boolean(animation.clip)
}

export function partitionRefusal(actor: Actor): PartitionRefusal | null {
  if (actor.kind === 'model' && playsAnimation(actor)) return 'animated'
  if (actor.components.some(component => component.enabled)) return 'scripted'
  if (actor.kind === 'mesh' && (actor.physics === 'dynamic' || actor.physics === 'kinematic'))
    return 'moving'
  // A material graph is not compiled yet: the engine is asked to bake it into pictures.
  if (actor.kind === 'mesh' && actor.materialFile) return 'graphMaterial'
  return null
}

/**
 * What an actor sets for itself, among the scene's `options`: a grid the scene does not hold,
 * removed since or left behind in the scene it was pasted from, reads as the default.
 */
export function actorSettingsOf(rule: Options | undefined, options: Options): ObjectSettings {
  const own = settingsOfRule(rule)
  const grid = own.runtimeGrid
  return {
    ...own,
    runtimeGrid:
      grid !== null && gridsOf(options).some((one, at) => sameGrid(gridName(one, at), grid))
        ? grid
        : null,
  }
}

/** An actor's rule with `patch` applied. */
export function withActorSettings(rule: Options | undefined, patch: ObjectPatch): Options {
  const fields = ruleFields(rule, patch)
  if (patch.hlodLayer !== undefined) fields.hlodLayer = patch.hlodLayer
  return ruleWith(rule ?? NO_OPTIONS, fields)
}

/** An actor's rule once `names` are the scene's grids: a grid gone is let go of. */
export function ruleAmongGrids(rule: Options, names: readonly string[]): Options {
  const grid = rule.runtimeGrid
  return typeof grid === 'string' && !names.some(name => sameGrid(name, grid))
    ? withoutKey(rule, 'runtimeGrid')
    : rule
}

/** The actor holding `rule`: itself when that changes nothing, no field for an empty rule. */
export function withRule(actor: Actor, rule: Options): Actor {
  const kept = Object.keys(rule).length ? rule : undefined
  return JSON.stringify(kept) === JSON.stringify(actor.partition)
    ? actor
    : { ...actor, partition: kept }
}
