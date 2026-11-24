import { z } from 'zod'
import { defineAction, editContext, type ActionDef } from '@/core/actions/registry'
import { checkValues, loadEngineSchema } from '@/engine/engineSchema'
import { replaceActor } from '@/model/edits'
import { actorById } from '@/model/hierarchy'
import { JsonValue } from '@/model/level'
import { requireSameModel } from '@/model/ragdollAsset'
import { ragdollAssetFamily } from '@/features/physics/ragdollAssetFamily'
import { editLevel, noLevel, requireModelActor } from '@/stores/level'
import { withFields } from '@shared/collections'
import { engineFields } from '@shared/legacyNames'
import { patchedFamily, patchedTuning } from './ragdollFamilies'

/** A family's values by name, each set or, null, back to the engine's default. */
const FamilyPatch = z.record(z.string(), z.number().nullable())

export const RAGDOLL_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'model.setRagdoll',
    title: 'actions.model.setRagdoll',
    // A skeleton simulated: the physics' alone.
    module: 'physics',
    description:
      "Sets a model actor's ragdoll (`id`, or several at once with `ids`) — its Details › Ragdoll: on (true: in play its skeleton is simulated by the ragdoll its compile fitted, model.ragdoll; false: none), and values, its controls as the engine's RAGDOLL_SCHEMA.ragdoll names them (engine.schema { ragdoll: true }): mode (animated follows the animation, active is pulled toward it by its muscles and reacts to hits, limp falls as a rag doll: how it moves when the game starts), strength, hold; and reflexes, each 0 to 1, as RAGDOLL_SCHEMA.reflexes names them: balance (steps to catch a push, else falls), brace (hands out when falling), protectHead, writhe (moves weakly once down), getUp (gets up by itself), stagger (yields to a hit); damping, as RAGDOLL_SCHEMA.damping names it; and tuning, the values fitting each behaviour to the body, by group then by name as RAGDOLL_SCHEMA.tuning lists them, each with its unit, default and bounds ({ fall: { land: 0.6 } }). A value null goes back to its default; a tuning group null, or reflexes, damping or tuning given as null, goes back whole; a value set in values, reflexes, damping or tuning turns it on, nulls alone leave a model with none as it is. asset names a ragdoll asset (ragdollAsset.create, a .physics.json) its ragdoll is made of in place of the compiled one; null goes back to the compiled one. Scripts drive it in play: self.ragdoll (fall, hit, recover, mode, reflexes, tuning) and an event on the game's bus for each one RAGDOLL_SCHEMA.on.event lists, named Ragdoll and the event (RagdollStumbled … RagdollStruck), with { actor } and, where it tells them, the part and the actor that struck (game.d.ts, RagdollEventData). A model compiled before the engine fitted ragdolls has none: compile it again (model.compile). One undo step. Returns the actor's ragdoll.",
    input: z.object({
      id: z.string().optional().describe('The model actor'),
      ids: z
        .array(z.string())
        .min(1)
        .optional()
        .describe('Several model actors given the same settings, one undo step; wins over id'),
      on: z.boolean().optional(),
      values: engineFields(z.record(z.string(), JsonValue)).optional(),
      reflexes: FamilyPatch.nullable().optional().describe('By name, as RAGDOLL_SCHEMA.reflexes'),
      damping: FamilyPatch.nullable().optional().describe('By name, as RAGDOLL_SCHEMA.damping'),
      tuning: z
        .record(z.string(), FamilyPatch.nullable())
        .nullable()
        .optional()
        .describe('By group then by name, as RAGDOLL_SCHEMA.tuning'),
      asset: z
        .string()
        .nullable()
        .optional()
        .describe(
          'A ragdoll asset (ragdollAsset.create) its ragdoll is made of; null the compiled one',
        ),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, ids, on, values = {}, reflexes = {}, damping = {}, tuning = {}, asset }) => {
      const chosen = ids ?? (id ? [id] : [])
      if (!chosen.length) throw new Error('Give id or ids')
      const actors = () => chosen.map(requireModelActor)
      // Refused before the fetches: an id that names no model.
      actors()
      const within = editContext()
      const families = (await loadEngineSchema()).ragdoll
      checkValues(values, families.ragdoll ?? {}, 'ragdoll control')
      checkValues(reflexes ?? {}, families.reflexes ?? {}, 'reflex')
      checkValues(damping ?? {}, families.damping ?? {}, 'damping value')
      // A group's values are checked as the fields of its section: a name it lacks, a value past
      // its bounds refused, each named under its group.
      checkValues(tuning ?? {}, families.tuning ?? {}, 'tuning group')
      // An asset is read before it is named, by its project path: one of another model's skeleton
      // is refused.
      const named = asset ? await ragdollAssetFamily.target(asset, false) : asset
      if (named) {
        const { model } = ragdollAssetFamily.value(named)
        for (const actor of actors()) requireSameModel(model, actor.source)
      }
      // Read again: the fetches may have let another edit land meanwhile.
      const changed = within(() =>
        editLevel(`ragdoll:${chosen.join(',')}`, level =>
          actors().reduce((edited, actor) => {
            const { ragdoll, ragdollAsset, ...bare } = actor
            const chosen = named === undefined ? ragdollAsset : (named ?? undefined)
            const rest = chosen ? { ...bare, ragdollAsset: chosen } : bare
            const set = withFields(ragdoll ?? {}, values)
            // Each family keeps only the values set on it, none once empty; the ragdoll holds JSON,
            // which a family's values are one shape of.
            const next = withFields<JsonValue>(set, {
              reflexes: patchedFamily(set.reflexes, reflexes),
              damping: patchedFamily(set.damping, damping),
              tuning: patchedTuning(set.tuning, tuning),
            })
            // Left unsaid, it stays as it was; a value set or an asset alone turn it on: a reset
            // to the defaults (nulls alone) leaves one off as it is, not `{}`.
            const kept = on ?? (Boolean(ragdoll) || Object.keys(next).length > 0 || Boolean(named))
            if (!kept) return replaceActor(edited, rest)
            return replaceActor(edited, { ...rest, ragdoll: next })
          }, level),
        ),
      )
      const read = (one: string) => {
        const after = actorById(changed, one)
        return after?.kind === 'model' ? (after.ragdoll ?? null) : null
      }
      return chosen.length === 1
        ? read(chosen[0] ?? '')
        : Object.fromEntries(chosen.map(one => [one, read(one)]))
    },
  }),
]
