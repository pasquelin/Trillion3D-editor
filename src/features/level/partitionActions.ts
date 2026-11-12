import { z } from 'zod'
import { defineAction, editContext, type ActionDef } from '@/core/actions/registry'
import { currentEditGesture, inEditGesture, newEditGesture } from '@/core/gesture'
import {
  checkGrid,
  checkGrids,
  ElementSettingsInput,
  GridsInput,
  withGridRenamed,
} from '@/features/compile/hlodInput'
import {
  everyObjectBesides,
  gridName,
  gridNamesIn,
  heldGrids,
  ruleAmongGrids,
  ruleGridRenamed,
  withGrids,
  type Options,
} from '@/features/compile/hlodModel'
import { ruleGrids, withGridsLeft, withPresetGrid } from '@/features/compile/loadingDistances'
import { checkLayerFile } from '@/features/hlod/layerFamily'
import { HLOD_LAYER_EXTENSION } from '@/model/hlodLayer'
import { actorById, actorsById } from '@/model/hierarchy'
import type { Actor, JsonValue, Level } from '@/model/level'
import { aimAtLevel, editLevel, noLevel, requireAimed, requireLevel } from '@/stores/level'
import { withField } from '@shared/collections'
import { isPlainRecord } from '@shared/guards'
import {
  actorSettingsOf,
  entersPartition,
  partitionOf,
  partitionRefusal,
  sceneLayerOf,
  withActorSettings,
  withRule,
  type PartitionRefusal,
} from './partitionRule'

/**
 * A scene's loading and HLOD, as agents reach them: its grids — the loading distances — and its
 * default HLOD layer (`Level.partition`), and each actor's own rule (`Actor.partition`), under the
 * compiler's names. A layer is a `.hlod.json` file (`hlodLayer.*`), named by its path. Saved and
 * undone with the scene; `level.buildHlod` builds the scene's HLOD from them.
 */

/** Why the build leaves an actor out, in words an agent acts on. */
const REFUSED: Record<PartitionRefusal, string> = {
  animated: 'it is an animated model, which the scene build leaves as an object of its own',
  scripted: 'a component moves it or runs a script, which keeps it an object of its own',
  moving: 'its physics moves it, which keeps it an object of its own',
  source:
    'it carries a streaming source, which stays loaded for the cells around it to load: an object of its own',
}

/** Whether a change only takes settings back to their defaults. */
const clearsOnly = (patch: Record<string, unknown>): boolean =>
  Object.values(patch).every(
    value =>
      value === null ||
      value === undefined ||
      (isPlainRecord(value) && Object.values(value).every(end => end === null)),
  )

/** Whether `actors` are the level's own: an edit that changes nothing leaves no undo step. */
const sameActors = (level: Level, actors: readonly Actor[]) =>
  actors.every((actor, at) => actor === level.actors[at])

/**
 * The level holding `options` and `actors`: itself when that changes nothing, its own list of
 * actors kept when none of them changed — what keys on that list (the grass, the indexes) is not
 * redone at each step of a drag. One undo step of the gesture `within` carries, or of its own: `editLevel` would
 * merge two edits of the same id that carry none, two clicks on « Add ».
 */
function commitPartition(
  label: string,
  options: Options,
  actors: readonly Actor[],
  within = editContext(),
): Level {
  const level = requireLevel()
  const same = sameActors(level, actors)
  if (same && JSON.stringify(options) === JSON.stringify(partitionOf(level))) return level
  const kept = same ? level.actors : [...actors]
  return within(() =>
    inEditGesture(currentEditGesture() ?? newEditGesture(), () =>
      editLevel(`partition:${label}`, current => ({
        ...current,
        partition: Object.keys(options).length ? options : undefined,
        actors: kept,
      })),
    ),
  )
}

/** `follow`: what a rule on an actor becomes, when the edit changes what rules name. */
function editPartition(
  label: string,
  change: (options: Options) => Options,
  follow?: (rule: Options) => Options,
): Level {
  const level = requireLevel()
  const actors = follow
    ? level.actors.map(actor =>
        actor.partition ? withRule(actor, follow(actor.partition)) : actor,
      )
    : level.actors
  return commitPartition(label, change(partitionOf(level)), actors)
}

/** What a scene's partition comes to, whole: what an agent edits and gives back. */
const described = (level: Level) => {
  const options = partitionOf(level)
  return {
    defaultLayer: sceneLayerOf(options),
    // The default grid, unwritten, by the name an actor or a rename gives it.
    grids: heldGrids(options).map((grid, at) => ({ ...grid, name: gridName(grid, at) })),
  }
}

export const PARTITION_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'level.getPartition',
    title: 'actions.level.getPartition',
    description: `Reads the open scene's loading and HLOD: its grids (each a loading distance: name, cellSize, loadingRange in metres) and its default HLOD layer (a ${HLOD_LAYER_EXTENSION} path; null: the engine's default chain), and one actor's own settings when \`id\` is given, with why the build would leave it out (refused). Saved with the scene; level.buildHlod builds the scene's HLOD from them.`,
    input: z.object({ id: z.string().optional() }),
    risk: 'read',
    unavailable: noLevel,
    run: ({ id }) => {
      const level = requireLevel()
      const actor = id ? actorById(level, id) : null
      if (id && !actor) throw new Error(`No actor "${id}" in the open level`)
      const refusal = actor ? partitionRefusal(actor) : null
      return {
        ...described(level),
        ...(actor
          ? {
              actor: actorSettingsOf(actor.partition, partitionOf(level)),
              refused: refusal && REFUSED[refusal],
            }
          : {}),
      }
    },
  }),
  defineAction({
    name: 'level.setDefaultHlodLayer',
    title: 'actions.level.setDefaultHlodLayer',
    description: `Sets the HLOD layer every mesh and model of the open scene enters unless it names its own: a ${HLOD_LAYER_EXTENSION} of the project (hlodLayer.list, hlodLayer.create), or null for the engine's default chain (its layers hlod0 to hlod3, which the simple stages show).`,
    input: z.object({ layer: z.string().min(1).nullable() }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ layer }) => {
      // Taken before the await, which leaves it (`editContext`), with the scene it is asked of.
      const within = editContext()
      const aimed = aimAtLevel()
      const path = layer === null ? null : await checkLayerFile(layer)
      requireAimed(aimed, 'the HLOD layer was read')
      return within(() =>
        described(
          editPartition('layer', options => withField<JsonValue>(options, 'hlodLayer', path)),
        ),
      )
    },
  }),
  defineAction({
    name: 'level.setPartitionGrids',
    title: 'actions.level.setPartitionGrids',
    description:
      "Sets the open scene's streaming grids — its loading distances —, replacing the list, in the form of a compiled model's (`compile.setPartitionGrids`). The first is the default an actor loads on; an actor that names a grid no longer listed goes back to it. While loading by zones is off, only an empty list is taken: it turns it back on with the one default grid.",
    input: z.object({ grids: GridsInput }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ grids }) => {
      checkGrids(grids)
      // No grid given brings back the default one: an actor naming it keeps it.
      const names = gridNamesIn(grids)
      return described(
        editPartition(
          'grids',
          options => withGrids(options, grids),
          rule => ruleAmongGrids(rule, names),
        ),
      )
    },
  }),
  defineAction({
    name: 'level.renamePartitionGrid',
    title: 'actions.level.renamePartitionGrid',
    description:
      'Renames one streaming grid of the open scene; the actors whose runtimeGrid named it follow it.',
    input: z.object({ from: z.string(), to: z.string().min(1) }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ from, to }) =>
      described(
        editPartition(
          'renameGrid',
          options => withGridRenamed(options, from, to),
          rule => ruleGridRenamed(rule, from, to),
        ),
      ),
  }),
  defineAction({
    name: 'level.setActorPartition',
    title: 'actions.level.setActorPartition',
    description: `Sets an actor's (\`id\`), or several's (\`ids\`, one undo step), loading and HLOD settings: how far it loads (runtimeGrid: a grid, or a preset distance made into a grid; spatiallyLoaded false: always loaded), its HLOD layer (hlodLayer: a ${HLOD_LAYER_EXTENSION} path; null for the scene's default layer), whether it enters the HLOD or stands there as itself, its draw distances. A mesh or a compiled model the build takes (level.getPartition says why one is refused); null takes a setting back to the default. A copy of the actor takes them.`,
    input: z.object({
      id: z.string().min(1).optional(),
      ids: z.array(z.string().min(1)).min(1).optional(),
      ...ElementSettingsInput,
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, ids, ...given }) => {
      const within = editContext()
      const aimed = aimAtLevel()
      const chosen = new Set(ids ?? (id ? [id] : []))
      if (chosen.size === 0) throw new Error('Give id or ids')
      if (Object.keys(given).length === 0) throw new Error('Give at least one setting')
      const patch =
        typeof given.hlodLayer === 'string'
          ? { ...given, hlodLayer: await checkLayerFile(given.hlodLayer) }
          : given
      requireAimed(aimed, 'the HLOD layer was read')
      const level = requireLevel()
      const byId = actorsById(level)
      for (const one of chosen) {
        const actor = byId.get(one)
        if (!actor) throw new Error(`No actor "${one}" in the open level`)
        if (!entersPartition(actor))
          throw new Error(
            `${actor.name} is a ${actor.kind}: only a mesh or a model enters the HLOD`,
          )
        const refusal = partitionRefusal(actor)
        // Taking settings back stays open: they were set before the actor came to be refused.
        if (refusal && !clearsOnly(patch))
          throw new Error(`${actor.name} is left out of the scene's build: ${REFUSED[refusal]}`)
      }
      // A preset distance no grid holds yet becomes one, in the same step.
      const held = withPresetGrid(partitionOf(level), patch.runtimeGrid)
      checkGrid(held, patch, 'scene')
      const besides = everyObjectBesides(held)
      const actors = level.actors.map(actor =>
        chosen.has(actor.id)
          ? withRule(actor, withActorSettings(actor.partition, patch, besides))
          : actor,
      )
      // And one the actors left that no actor loads on any more goes, in the same step.
      const gridsOfActors = (from: readonly Actor[]) =>
        from.flatMap(actor =>
          typeof actor.partition?.runtimeGrid === 'string' ? [actor.partition.runtimeGrid] : [],
        )
      const options = withGridsLeft(
        held,
        gridsOfActors(level.actors.filter(actor => chosen.has(actor.id))),
        // Named by an actor still, or by the scene's own setting for every object and its rules.
        // The nodes' own extras of the scene's models are not listed here, a scene's models being
        // read by the build alone: a grid only they name is not known to be used.
        [...gridsOfActors(actors), ...ruleGrids(held)],
      )
      const next = commitPartition(
        `actors:${[...chosen].join(',')}:${Object.keys(patch).join(',')}`,
        options,
        actors,
        within,
      )
      return {
        grids: described(next).grids,
        actors: next.actors
          .filter(actor => chosen.has(actor.id))
          .map(actor => ({
            id: actor.id,
            settings: actorSettingsOf(actor.partition, options),
          })),
      }
    },
  }),
]
