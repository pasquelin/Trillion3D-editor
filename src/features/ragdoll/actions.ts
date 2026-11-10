import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { checkValue, loadEngineSchema, type FieldSchema } from '@/engine/engineSchema'
import { replaceActor } from '@/model/edits'
import { actorById } from '@/model/hierarchy'
import { JsonValue } from '@/model/level'
import { requireSameModel } from '@/model/physicsAsset'
import { physicsAssetFamily } from '@/features/physics/physicsAssetFamily'
import { editLevel, noLevel, requireModelActor } from '@/stores/level'
import { isPlainRecord } from '@shared/guards'

/** Refuses a field `fields` lacks, or a value out of its bounds, naming it as a `noun`. */
function checked(
  values: Record<string, unknown>,
  fields: Record<string, FieldSchema>,
  noun: string,
) {
  for (const [field, value] of Object.entries(values)) {
    const schema = fields[field]
    if (!schema) throw new Error(`${field} is no ${noun}: ${Object.keys(fields).join(', ')}`)
    const problem = checkValue(schema, value)
    if (problem) throw new Error(`${field} ${problem}`)
  }
}

/** `base` with `values` laid over it, a null taking its field back to the engine's default. */
function merged(base: Record<string, JsonValue>, values: Record<string, JsonValue>) {
  const next = { ...base }
  for (const [field, value] of Object.entries(values))
    if (value === null) delete next[field]
    else next[field] = value
  return next
}

export const RAGDOLL_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'model.setRagdoll',
    title: 'actions.model.setRagdoll',
    description:
      "Sets a model actor's ragdoll (`id`, or several at once with `ids`) — its Details › Ragdoll, as a skeletal mesh's Simulate Physics and physical animation: on (true: in play its skeleton is simulated by the ragdoll its compile fitted, model.ragdoll; false: none), and values, its controls as the engine's RAGDOLL_SCHEMA.ragdoll names them (engine.schema { ragdoll: true }): mode (animated follows the animation, active is pulled toward it by its muscles and reacts to hits, limp falls as a rag doll: how it moves when the game starts), strength, hold; and reflexes, each 0 to 1, as RAGDOLL_SCHEMA.reflexes names them: balance (steps to catch a push, else falls), brace (hands out when falling), protectHead, writhe (moves weakly once down), getUp (gets up by itself), stagger (yields to a hit). A value null goes back to its default; values or reflexes alone turn it on. asset names a physics asset (physicsAsset.create, a .physics.json) its ragdoll is made of in place of the compiled one, as a skeletal mesh's Physics Asset Override; null goes back to the compiled one. Scripts drive it in play: self.ragdoll (fall, hit, recover, mode, reflexes) and the RagdollStumbled, RagdollLostBalance, RagdollBraced, RagdollFallen, RagdollSettled and RagdollGotUp events. A model compiled before the engine fitted ragdolls has none: compile it again (model.compile). One undo step. Returns the actor's ragdoll.",
    input: z.object({
      id: z.string().optional().describe('The model actor'),
      ids: z
        .array(z.string())
        .min(1)
        .optional()
        .describe('Several model actors given the same settings, one undo step; wins over id'),
      on: z.boolean().optional(),
      values: z.record(z.string(), JsonValue).optional(),
      reflexes: z.record(z.string(), z.number().nullable()).optional(),
      asset: z
        .string()
        .nullable()
        .optional()
        .describe(
          'A physics asset (physicsAsset.create) its ragdoll is made of; null the compiled one',
        ),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, ids, on, values = {}, reflexes = {}, asset }) => {
      const chosen = ids ?? (id ? [id] : [])
      const actors = chosen.map(requireModelActor)
      if (!actors.length) throw new Error('Give id or ids')
      const { ragdoll: controls = {}, reflexes: reflexFields = {} } = (await loadEngineSchema())
        .ragdoll
      checked(values, controls, 'ragdoll control')
      checked(reflexes, reflexFields, 'reflex')
      const asked = Object.keys(values).length + Object.keys(reflexes).length > 0
      // An asset is read before it is named, by its project path: one of another model's skeleton
      // is refused.
      const named = asset ? await physicsAssetFamily.target(asset, false) : asset
      if (named) {
        const { model } = physicsAssetFamily.value(named)
        for (const actor of actors) requireSameModel(model, actor.source)
      }
      const changed = editLevel(`ragdoll:${chosen.join(',')}`, level =>
        actors.reduce((edited, actor) => {
          const { ragdoll, physicsAsset, ...bare } = actor
          const chosen = named === undefined ? physicsAsset : (named ?? undefined)
          const rest = chosen ? { ...bare, physicsAsset: chosen } : bare
          // Left unsaid, it stays as it was; values, reflexes or an asset alone turn it on.
          const kept = on ?? (Boolean(ragdoll) || asked || Boolean(named))
          if (!kept) return replaceActor(edited, rest)
          const next = merged(ragdoll ?? {}, values)
          const held = next.reflexes
          const reflexed = merged(isPlainRecord(held) ? held : {}, reflexes)
          if (Object.keys(reflexed).length) next.reflexes = reflexed
          else delete next.reflexes
          return replaceActor(edited, { ...rest, ragdoll: next })
        }, level),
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
