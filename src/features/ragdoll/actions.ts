import { z } from 'zod'
import { defineAction, editContext, type ActionDef } from '@/core/actions/registry'
import { checkValues, loadEngineSchema } from '@/engine/engineSchema'
import { replaceActor } from '@/model/edits'
import { actorById } from '@/model/hierarchy'
import { JsonValue } from '@/model/level'
import { boneNameOf, GET_UP_CLIPS, keyedParts, PARTS, requireSameModel } from '@/model/ragdollAsset'
import { useViewportClips } from '@/features/animation/viewportClips'
import { storedClip } from '@/features/character/motionLibrary'
import type { BodyPart } from '@/features/physics/partName'
import { ragdollAssetFamily } from '@/features/physics/ragdollAssetFamily'
import { isMotionPath } from '@/runtime/animation/motionPath'
import { editLevel, noLevel, noLevelOpen, requireModelActor } from '@/stores/level'
import { withFields } from '@shared/collections'
import { engineFields } from '@shared/legacyNames'
import { assetParts, compiledParts, JOINT_POSE, jointlessKeys, orphanKeys } from './ragdollBody'
import {
  NO_VALUES,
  patchedFamily,
  patchedGroups,
  valuesUnder,
  type FamilyValues,
} from './ragdollFamilies'

/** A family's values by name, each set or, null, back to the engine's default. */
const FamilyPatch = z.record(z.string(), z.number().nullable())

/** A part's controls by name (`RAGDOLL_SCHEMA.partControl`): a number, a pose or a collision, each
 *  set whole or, null, back to the engine's default. */
const PartPatch = z.record(z.string(), JsonValue)

/** The sides `getUpClips` names, each to be checked as the engine names them: a clip is named here
 *  and made by the game, so only its side is the schema's to check. */
const sidesOf = (clips: Record<string, unknown> | null) =>
  Object.fromEntries(Object.keys(clips ?? {}).map(side => [side, null]))

/**
 * The get-up clips as the document keeps them, as Details › Animation keeps a clip (`storedClip`):
 * a library clip as the project's copy, so the exported game carries it.
 */
async function storedClips(actorId: string, clips: Record<string, string | null>) {
  const stored: Record<string, string | null> = {}
  for (const [side, clip] of Object.entries(clips))
    stored[side] = clip === null ? null : ((await storedClip(actorId, clip)) ?? clip)
  return stored
}

/**
 * The parts of the ragdoll an actor is made of — the asset at `asset`, else the compiled one — as
 * far as the editor knows them: null for an asset it cannot read, or a model the view has not
 * loaded, whose parts nothing here can check.
 */
const bodyOf = (id: string, asset: string | undefined): Promise<readonly BodyPart[] | null> =>
  asset ? assetParts(asset).catch(() => null) : Promise.resolve(compiledParts(id))

/**
 * Refuses a pose given a part of `body` no joint holds, the root (`jointlessKeys`): the engine
 * throws in play. A pose the actor's parts (`held`) hold already — written before its body was
 * known — is taken back value by value: a value they keep is no new pose; a null one is, kept as
 * given (`patchedGroups`).
 */
function refuseRootPose(
  body: readonly BodyPart[] | null,
  parts: FamilyValues | null,
  held: FamilyValues,
) {
  // A pose that is no record never comes this far: `checkValues` refused it.
  const poseIn = (values: FamilyValues, root: string) =>
    valuesUnder(valuesUnder(values, root), JOINT_POSE)
  for (const root of body ? jointlessKeys(body) : []) {
    const kept = poseIn(held, root)
    const added = Object.entries(poseIn(parts ?? NO_VALUES, root)).some(
      ([turn, value]) => value !== kept[turn],
    )
    if (added)
      throw new Error(`${root} is the root part, which no joint holds: it takes no ${JOINT_POSE}`)
  }
}

/** A clip `clips` — a model's own, by name — does not hold: a motion file is the project's. */
const unshipped = (clip: JsonValue, clips: readonly string[] | null) =>
  clips !== null && typeof clip === 'string' && !isMotionPath(clip) && !clips.includes(clip)

/**
 * What an actor's ragdoll holds that acts on nothing of its model, as the editor knows it — a part
 * key no part of `body` bears, a pose of a part of it no joint holds (`jointlessKeys`), written
 * before it was known, a clip none of its model's own `clips` is —: kept, as a model not loaded
 * yet lists none, and said.
 */
function warningsOf(
  ragdoll: FamilyValues,
  body: readonly BodyPart[] | null,
  clips: readonly string[] | null,
): string[] {
  const keys = body ? orphanKeys(Object.keys(valuesUnder(ragdoll, PARTS)), body) : []
  const posed = (body ? jointlessKeys(body) : []).filter(
    key => valuesUnder(valuesUnder(ragdoll, PARTS), key)[JOINT_POSE] !== undefined,
  )
  const sides = Object.entries(valuesUnder(ragdoll, GET_UP_CLIPS))
  const unknown = sides.filter(([, clip]) => unshipped(clip, clips))
  return [
    ...keys.map(key => `${PARTS}.${key} names no part of its ragdoll: kept, it acts on none`),
    ...posed.map(
      key => `${PARTS}.${key}.${JOINT_POSE}: the root part takes no pose: kept, it acts on none`,
    ),
    ...unknown.map(([side, clip]) => `${GET_UP_CLIPS}.${side}: its model ships no clip ${clip}`),
  ]
}

/** A part as `model.ragdollParts` lists it: its key, then what the asset says of it. */
const listedPart = (key: string, part: BodyPart) => ({
  key,
  bone: part.bone,
  boneName: boneNameOf(part),
  role: part.role,
  side: part.side,
  parent: part.parent,
})

/** The names of the clips the model actor `id` ships, once the viewport read them; else null. */
const ownClips = (id: string): readonly string[] | null =>
  useViewportClips.getState().byActor[id]?.map(clip => clip.name) ?? null

export const RAGDOLL_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'model.setRagdoll',
    title: 'actions.model.setRagdoll',
    // A skeleton simulated: the physics' alone.
    module: 'physics',
    description:
      "Sets a model actor's ragdoll (`id`, or several at once with `ids`) — its Details › Ragdoll: on (true: in play its skeleton is simulated by the ragdoll its compile fitted, model.ragdoll; false: none), and values, its controls as the engine's RAGDOLL_SCHEMA.ragdoll names them (engine.schema { ragdoll: true }): mode (animated follows the animation, active is pulled toward it by its muscles and reacts to hits, limp falls as a rag doll: how it moves when the game starts), strength, hold; and reflexes, as RAGDOLL_SCHEMA.reflexes names them, each with its bounds ({ getUp: 0 } leaves it lying once down); damping, as RAGDOLL_SCHEMA.damping names it; and tuning, the values fitting each behaviour to the body, by group then by name as RAGDOLL_SCHEMA.tuning lists them, each with its unit, default and bounds ({ fall: { land: 0.6 } }); parts, each part's own controls under its key — the name of the bone it moves, name#rank where several bones bear that name, its bone's rank for a bone with none: model.ragdollParts lists a model's parts and their keys —, then by name as RAGDOLL_SCHEMA.partControl names them, each with its bounds, the root part taking no pose ({ thigh_l: { strength: 0.2 } }); and getUpClips, the clips it gets up by, by side as RAGDOLL_SCHEMA.getUpClips names them: a clip the model ships, by its name (model.listClips), or a motion file of the project, as model.setAnimation names one ({ faceUp: 'Animations/GetUp.glb' }); a side with none gets up by its own muscles. A value null goes back to its default; a tuning group or a part null, or reflexes, damping, tuning, parts or getUpClips given as null, goes back whole; a value set in values, reflexes, damping, tuning, parts or getUpClips turns it on, nulls alone leave a model with none as it is. asset names a ragdoll asset (ragdollAsset.create, a .physics.json) its ragdoll is made of in place of the compiled one; null goes back to the compiled one. Scripts drive it in play: self.ragdoll (fall, hit, recover, mode, reflexes, tuning) and an event on the game's bus for each one RAGDOLL_SCHEMA.on.event lists, named Ragdoll and the event (RagdollStumbled … RagdollStruck), with { actor } and, where it tells them, the part and the actor that struck (game.d.ts, RagdollEventData). A model compiled before the engine fitted ragdolls has none: compile it again (model.compile). One undo step. Returns the actor's ragdoll (by id, with ids), and warnings where it holds what acts on nothing of its model as far as the editor knows it — a part key no part bears, its parts known once its asset is read or the viewport has loaded the model; a pose of the root part, set before they were known, until it is taken back; a clip the model does not ship, once its clips are read (model.listClips) —: kept, as a model not loaded yet lists none, and acting on nothing.",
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
      parts: z
        .record(z.string().min(1), PartPatch.nullable())
        .nullable()
        .optional()
        .describe('By part key (model.ragdollParts), then by name, as RAGDOLL_SCHEMA.partControl'),
      getUpClips: z
        .record(z.string(), z.string().min(1).nullable())
        .nullable()
        .optional()
        .describe(
          "By side, as RAGDOLL_SCHEMA.getUpClips: a clip the model ships, by its name, or a motion file of the project ('Animations/GetUp.glb')",
        ),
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
    run: async ({
      id,
      ids,
      on,
      values = {},
      reflexes = {},
      damping = {},
      tuning = {},
      parts = {},
      getUpClips = {},
      asset,
    }) => {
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
      for (const part of Object.values(parts ?? {}))
        if (part) checkValues(part, families.partControl ?? {}, 'part control')
      checkValues(sidesOf(getUpClips), families.getUpClips ?? {}, 'get-up clip side')
      // An asset is read before it is named, by its project path: one of another model's skeleton
      // is refused.
      const named = asset ? await ragdollAssetFamily.target(asset, false) : asset
      if (named) {
        const { model } = ragdollAssetFamily.value(named)
        for (const actor of actors()) requireSameModel(model, actor.source)
      }
      // The asset each one is made of once changed: the one named, else its own.
      const madeOf = (own?: string) => (named === undefined ? own : (named ?? undefined))
      // Each one's body as the editor knows it, all read together before anything is written.
      const bodies = new Map(
        await Promise.all(
          actors().map(async (actor): Promise<[string, readonly BodyPart[] | null]> => {
            const body = await bodyOf(actor.id, madeOf(actor.ragdollAsset))
            return [actor.id, body]
          }),
        ),
      )
      // A pose given a part no joint holds is refused on each one read again: before a clip is
      // copied, and last with no wait before the edit, which reads what landed meanwhile — a pose
      // of the root another call took back.
      const refusePoses = () => {
        for (const actor of actors())
          refuseRootPose(
            bodies.get(actor.id) ?? null,
            parts,
            valuesUnder(actor.ragdoll ?? NO_VALUES, PARTS),
          )
      }
      refusePoses()
      // Copied once nothing refuses the change: a refused one leaves no file behind.
      const clips = getUpClips && (await storedClips(chosen[0] ?? '', getUpClips))
      refusePoses()
      // Read again: the fetches may have let another edit land meanwhile.
      const changed = within(() =>
        editLevel(`ragdoll:${chosen.join(',')}`, level =>
          actors().reduce((edited, actor) => {
            const { ragdoll, ragdollAsset, ...bare } = actor
            const chosen = madeOf(ragdollAsset)
            const rest = chosen ? { ...bare, ragdollAsset: chosen } : bare
            const set = withFields(ragdoll ?? {}, values)
            // Each family keeps only the values set on it, none once empty; the ragdoll holds JSON,
            // which a family's values are one shape of.
            const next = withFields<JsonValue>(set, {
              reflexes: patchedFamily(set.reflexes, reflexes),
              damping: patchedFamily(set.damping, damping),
              tuning: patchedGroups(set.tuning, tuning),
              [PARTS]: patchedGroups(set[PARTS], parts),
              [GET_UP_CLIPS]: patchedFamily(set[GET_UP_CLIPS], clips),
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
        const ragdoll = after?.kind === 'model' ? (after.ragdoll ?? null) : null
        const warnings = ragdoll ? warningsOf(ragdoll, bodies.get(one) ?? null, ownClips(one)) : []
        return warnings.length ? { ...ragdoll, warnings } : ragdoll
      }
      return chosen.length === 1
        ? read(chosen[0] ?? '')
        : Object.fromEntries(chosen.map(one => [one, read(one)]))
    },
  }),
  defineAction({
    name: 'model.ragdollParts',
    title: 'actions.model.ragdollParts',
    module: 'physics',
    description:
      "The parts of a model actor's ragdoll as model.setRagdoll { parts } names them: for each, key (what parts takes it under), bone (its skeleton rank), boneName, role, side and parent (its parent part's rank, -1 the root, which takes no pose) — read from the ragdoll asset it is made of (asset; null for none), else from the ragdoll its model's compile fitted, known once the viewport has loaded the model: parts is null until then —; and orphans, the keys its settings hold that name no part any more (a bone renamed or gone), kept and acting on none.",
    input: z.object({ id: z.string().describe('The model actor') }),
    risk: 'read',
    unavailable: noLevelOpen,
    run: async ({ id }) => {
      const actor = requireModelActor(id)
      const asset = actor.ragdollAsset ?? null
      const body = asset ? await assetParts(asset) : compiledParts(id)
      const held = Object.keys(valuesUnder(actor.ragdoll ?? NO_VALUES, PARTS))
      return {
        asset,
        parts: body && keyedParts(body).map(([key, part]) => listedPart(key, part)),
        orphans: body && orphanKeys(held, body),
      }
    },
  }),
]
