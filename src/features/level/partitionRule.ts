import {
  gridName,
  gridsOf,
  layerName,
  layersOf,
  NO_OPTIONS,
  ruleFields,
  ruleWith,
  sameGrid,
  settingsOfRule,
  type ObjectPatch,
  type ObjectSettings,
  type Options,
} from '@/features/compile/hlodModel'
import type { Actor, Level } from '@/model/level'
import { useLevelStore } from '@/stores/level'
import { withoutKey } from '@shared/collections'

/**
 * A scene's HLOD and streaming, as a level holds them: its layers and grids in the compiler's form
 * (`Level.partition`), and each actor's rule on the actor (`Actor.partition`), the compiler's names
 * plus `hlodLayer`, so a copy takes it and a deletion drops it.
 */

export const partitionOf = (level: Level | null): Options => level?.partition ?? NO_OPTIONS

export const useScenePartition = (): Options => useLevelStore(state => partitionOf(state.level))

/** What the build will take: anything else, the engine has not said it can stream or replace. */
export const entersPartition = (actor: Actor): boolean =>
  actor.kind === 'mesh' || actor.kind === 'model'

/**
 * What an actor sets for itself, among the scene's `options`: a layer or a grid the scene does not
 * hold, removed since or left behind in the scene it was pasted from, reads as the default.
 */
export function actorSettingsOf(rule: Options | undefined, options: Options): ObjectSettings {
  const own = settingsOfRule(rule)
  const { hlodLayer: layer, runtimeGrid: grid } = own
  return {
    ...own,
    hlodLayer: layersOf(options).some(one => layerName(one) === layer) ? layer : null,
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

/** An actor's rule after layer `from` became `to`. */
export const ruleLayerRenamed = (rule: Options, from: string, to: string): Options =>
  rule.hlodLayer === from ? { ...rule, hlodLayer: to } : rule

/** An actor's rule once `names` are the scene's layers: a layer gone is let go of. */
export const ruleAmongLayers = (rule: Options, names: readonly string[]): Options =>
  typeof rule.hlodLayer === 'string' && !names.includes(rule.hlodLayer)
    ? withoutKey(rule, 'hlodLayer')
    : rule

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
