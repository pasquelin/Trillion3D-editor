import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { currentEditGesture, inEditGesture, newEditGesture } from '@/core/gesture'
import {
  checkElementTargets,
  checkGrids,
  checkLayers,
  ElementSettingsInput,
  GridsInput,
  LayersInput,
  withCheckedLayers,
  withGridRenamed,
  withLayerRenamed,
  type PartitionOwner,
} from '@/features/compile/hlodInput'
import {
  defaultLayerOf,
  gridName,
  gridsOf,
  hlodForm,
  layerName,
  layersOf,
  ruleGridRenamed,
  withGrids,
  type Options,
} from '@/features/compile/hlodModel'
import { showScenePartition } from '@/features/shell/dialogStore'
import { actorById } from '@/model/hierarchy'
import type { Actor, Level } from '@/model/level'
import { editLevel, noLevel, requireLevel } from '@/stores/level'
import {
  actorSettingsOf,
  entersPartition,
  partitionOf,
  ruleAmongGrids,
  ruleAmongLayers,
  ruleLayerRenamed,
  withActorSettings,
  withRule,
} from './partitionRule'

/**
 * A scene's HLOD and streaming, as agents reach them: its layers and grids (`Level.partition`) and
 * each actor's own rule (`Actor.partition`), under the compiler's names. The same forms as a
 * compiled model's, as a scene's build will be a compile of its actors. Saved and undone with the
 * scene; nothing builds them yet (`ecarts-moteur.md`).
 */

const SCENE_OWNER: PartitionOwner = {
  word: 'scene',
  setLayers: 'level.setHlodLayers',
  setGrids: 'level.setPartitionGrids',
}

/**
 * An edit as its own undo step, unless a field's gesture holds it: that gesture's steps are one,
 * and `editLevel` would merge two edits of the same id that carry none, two clicks on « Add ».
 */
const asStep = <T>(edit: () => T): T =>
  inEditGesture(currentEditGesture() ?? newEditGesture(), edit)

/** Whether `actors` are the level's own: an edit that changes nothing leaves no undo step. */
const sameActors = (level: Level, actors: readonly Actor[]) =>
  actors.every((actor, at) => actor === level.actors[at])

/** `follow`: what a rule on an actor becomes, when the edit changes what rules name. */
function editPartition(
  label: string,
  change: (options: Options) => Options,
  follow?: (rule: Options) => Options,
): Level {
  const level = requireLevel()
  const before = partitionOf(level)
  const next = change(before)
  const actors = follow
    ? level.actors.map(actor =>
        actor.partition ? withRule(actor, follow(actor.partition)) : actor,
      )
    : level.actors
  if (JSON.stringify(next) === JSON.stringify(before) && sameActors(level, actors)) return level
  return asStep(() =>
    editLevel(`partition:${label}`, current => ({
      ...current,
      partition: Object.keys(next).length ? next : undefined,
      actors,
    })),
  )
}

/** What a scene's partition comes to, whole: what an agent edits and gives back. */
const described = (level: Level) => {
  const options = partitionOf(level)
  return {
    hlod: {
      form: hlodForm(options),
      layers: layersOf(options),
      default: defaultLayerOf(options),
    },
    grids: gridsOf(options).map((grid, at) => ({ ...grid, name: gridName(grid, at) })),
  }
}

export const PARTITION_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'level.getPartition',
    title: 'actions.level.getPartition',
    description:
      "Reads the open scene's HLOD layers and streaming grids, and one actor's own settings when `id` is given. Saved with the scene; the engine cannot build them yet.",
    input: z.object({ id: z.string().optional() }),
    risk: 'read',
    unavailable: noLevel,
    run: ({ id }) => {
      const level = requireLevel()
      const actor = id ? actorById(level, id) : null
      if (id && !actor) throw new Error(`No actor "${id}" in the open level`)
      return {
        ...described(level),
        ...(actor ? { actor: actorSettingsOf(actor.partition, partitionOf(level)) } : {}),
      }
    },
  }),
  defineAction({
    name: 'level.setHlodLayers',
    title: 'actions.level.setHlodLayers',
    description:
      "Sets the open scene's HLOD layers, replacing the list, in the form of a compiled model's (`compile.setHlodLayers`). An empty list and no default: the scene builds no HLOD.",
    input: z.object({
      layers: LayersInput,
      default: z.string().nullable().optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ layers, default: fallback }) => {
      // Taken before the await, which leaves it (`inEditGesture`).
      const gesture = currentEditGesture()
      await checkLayers(layers)
      const names = layers.map(layerName)
      return inEditGesture(gesture, () =>
        described(
          editPartition(
            'layers',
            options => withCheckedLayers(options, layers, fallback),
            rule => ruleAmongLayers(rule, names),
          ),
        ),
      )
    },
  }),
  defineAction({
    name: 'level.renameHlodLayer',
    title: 'actions.level.renameHlodLayer',
    description:
      "Renames one HLOD layer of the open scene, everywhere it is named: the layers' parents, the actors put in it, the default.",
    input: z.object({ from: z.string(), to: z.string().min(1) }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ from, to }) =>
      described(
        editPartition(
          'renameLayer',
          options => withLayerRenamed(options, from, to),
          rule => ruleLayerRenamed(rule, from, to),
        ),
      ),
  }),
  defineAction({
    name: 'level.setPartitionGrids',
    title: 'actions.level.setPartitionGrids',
    description:
      "Sets the open scene's streaming grids, replacing the list, in the form of a compiled model's (`compile.setPartitionGrids`).",
    input: z.object({ grids: GridsInput }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ grids }) => {
      checkGrids(grids)
      const names = grids.map(gridName)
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
    description:
      "Sets an actor's (`id`), or several's (`ids`, one undo step), HLOD and streaming settings: its layer, whether it enters the HLOD or stands there as itself, whether and on which grid it streams, its draw distances. A mesh or a compiled model; null takes a setting back to the default. A copy of the actor takes them.",
    input: z.object({
      id: z.string().min(1).optional(),
      ids: z.array(z.string().min(1)).min(1).optional(),
      ...ElementSettingsInput,
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: ({ id, ids, ...patch }) => {
      const chosen = new Set(ids ?? (id ? [id] : []))
      if (chosen.size === 0) throw new Error('Give id or ids')
      if (Object.keys(patch).length === 0) throw new Error('Give at least one setting')
      const level = requireLevel()
      for (const one of chosen) {
        const actor = actorById(level, one)
        if (!actor) throw new Error(`No actor "${one}" in the open level`)
        if (!entersPartition(actor))
          throw new Error(
            `${actor.name} is a ${actor.kind}: only a mesh or a model enters the HLOD`,
          )
      }
      const options = partitionOf(level)
      checkElementTargets(options, patch, SCENE_OWNER)
      const actors = level.actors.map(actor =>
        chosen.has(actor.id) ? withRule(actor, withActorSettings(actor.partition, patch)) : actor,
      )
      const next = sameActors(level, actors)
        ? level
        : asStep(() =>
            editLevel(
              `partition:actors:${[...chosen].join(',')}:${Object.keys(patch).join(',')}`,
              current => ({ ...current, actors }),
            ),
          )
      return {
        actors: next.actors
          .filter(actor => chosen.has(actor.id))
          .map(actor => ({
            id: actor.id,
            settings: actorSettingsOf(actor.partition, options),
          })),
      }
    },
  }),
  defineAction({
    name: 'level.showPartition',
    title: 'actions.level.showPartition',
    description: "Opens the window of the open scene's HLOD layers and streaming grids.",
    input: z.object({}),
    risk: 'read',
    unavailable: noLevel,
    run: () => {
      void showScenePartition()
      return { shown: true }
    },
  }),
]
