import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { checkValue, loadEngineSchema } from '@/engine/engineSchema'
import { replaceActor } from '@/model/edits'
import { actorById } from '@/model/hierarchy'
import { JsonValue } from '@/model/level'
import { editLevel, noLevel, requireModelActor } from '@/stores/level'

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
      "Sets a model actor's ragdoll (`id`, or several at once with `ids`) — its Details › Ragdoll, as a skeletal mesh's Simulate Physics and physical animation: on (true: in play its skeleton is simulated by the ragdoll its compile fitted, model.ragdoll; false: none), and values, its controls as the engine's RAGDOLL_SCHEMA.ragdoll names them (engine.schema { ragdoll: true }): mode (animated follows the animation, active is pulled toward it by its muscles and reacts to hits, limp falls as a rag doll: how it moves when the game starts), strength, hold; a value null goes back to its default, values alone turn it on. Scripts drive it in play: self.ragdoll (fall, hit, recover, mode) and the RagdollFallen and RagdollSettled events. A model compiled before the engine fitted ragdolls has none: compile it again (model.compile). One undo step. Returns the actor's ragdoll.",
    input: z.object({
      id: z.string().optional().describe('The model actor'),
      ids: z
        .array(z.string())
        .min(1)
        .optional()
        .describe('Several model actors given the same settings, one undo step; wins over id'),
      on: z.boolean().optional(),
      values: z.record(z.string(), JsonValue).optional(),
    }),
    risk: 'edit',
    unavailable: noLevel,
    run: async ({ id, ids, on, values = {} }) => {
      const chosen = ids ?? (id ? [id] : [])
      const actors = chosen.map(requireModelActor)
      if (!actors.length) throw new Error('Give id or ids')
      const fields = (await loadEngineSchema()).ragdoll.ragdoll ?? {}
      for (const [field, value] of Object.entries(values)) {
        const schema = fields[field]
        if (!schema)
          throw new Error(`${field} is no ragdoll control: ${Object.keys(fields).join(', ')}`)
        const problem = checkValue(schema, value)
        if (problem) throw new Error(`${field} ${problem}`)
      }
      const changed = editLevel(`ragdoll:${chosen.join(',')}`, level =>
        actors.reduce((edited, actor) => {
          const { ragdoll, ...rest } = actor
          // Left unsaid, it stays as it was; values alone turn it on.
          const kept = on ?? (Boolean(ragdoll) || Object.keys(values).length > 0)
          return replaceActor(
            edited,
            kept ? { ...rest, ragdoll: merged(ragdoll ?? {}, values) } : rest,
          )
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
