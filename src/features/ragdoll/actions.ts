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
import { isPlainRecord } from '@shared/guards'
import { engineFields } from '@shared/legacyNames'

export const RAGDOLL_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'model.setRagdoll',
    title: 'actions.model.setRagdoll',
    // A skeleton simulated: the physics' alone.
    module: 'physics',
    description:
      "Sets a model actor's ragdoll (`id`, or several at once with `ids`) — its Details › Ragdoll, as a skeletal mesh's Simulate Physics and physical animation: on (true: in play its skeleton is simulated by the ragdoll its compile fitted, model.ragdoll; false: none), and values, its controls as the engine's RAGDOLL_SCHEMA.ragdoll names them (engine.schema { ragdoll: true }): mode (animated follows the animation, active is pulled toward it by its muscles and reacts to hits, limp falls as a rag doll: how it moves when the game starts), strength, hold; and reflexes, each 0 to 1, as RAGDOLL_SCHEMA.reflexes names them: balance (steps to catch a push, else falls), brace (hands out when falling), protectHead, writhe (moves weakly once down), getUp (gets up by itself), stagger (yields to a hit). A value null goes back to its default; values or reflexes alone turn it on. asset names a ragdoll asset (ragdollAsset.create, a .physics.json) its ragdoll is made of in place of the compiled one, as a skeletal mesh's Physics Asset Override; null goes back to the compiled one. Scripts drive it in play: self.ragdoll (fall, hit, recover, mode, reflexes) and the RagdollStumbled, RagdollLostBalance, RagdollBraced, RagdollFallen, RagdollSettled and RagdollGotUp events. A model compiled before the engine fitted ragdolls has none: compile it again (model.compile). One undo step. Returns the actor's ragdoll.",
    input: z.object({
      id: z.string().optional().describe('The model actor'),
      ids: z
        .array(z.string())
        .min(1)
        .optional()
        .describe('Several model actors given the same settings, one undo step; wins over id'),
      on: z.boolean().optional(),
      values: engineFields(z.record(z.string(), JsonValue)).optional(),
      reflexes: z.record(z.string(), z.number().nullable()).optional(),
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
    run: async ({ id, ids, on, values = {}, reflexes = {}, asset }) => {
      const chosen = ids ?? (id ? [id] : [])
      if (!chosen.length) throw new Error('Give id or ids')
      const actors = () => chosen.map(requireModelActor)
      // Refused before the fetches: an id that names no model.
      actors()
      const within = editContext()
      const { ragdoll: controls = {}, reflexes: reflexFields = {} } = (await loadEngineSchema())
        .ragdoll
      checkValues(values, controls, 'ragdoll control')
      checkValues(reflexes, reflexFields, 'reflex')
      const asked = Object.keys(values).length + Object.keys(reflexes).length > 0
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
            // Left unsaid, it stays as it was; values, reflexes or an asset alone turn it on.
            const kept = on ?? (Boolean(ragdoll) || asked || Boolean(named))
            if (!kept) return replaceActor(edited, rest)
            const next = withFields(ragdoll ?? {}, values)
            const held = next.reflexes
            const reflexed = withFields(isPlainRecord(held) ? held : {}, reflexes)
            if (Object.keys(reflexed).length) next.reflexes = reflexed
            else delete next.reflexes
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
