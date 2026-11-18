import type { LoadedModel } from 'trillion3d'
import { z } from 'zod'
import { folderField } from '@shared/domain/folderRole'
import { defineAction, editContext, runAction, type ActionDef } from '@/core/actions/registry'
import { capture } from '@/engine/captureStage'
import { SHOT_LOOKS } from '@/engine/assetThumbnails'
import { checkValue, loadEngineSchema, type FieldSchema } from '@/engine/engineSchema'
import { loadEngine } from '@/engine/loadEngine'
import { openDocument } from '@/features/shell/documents'
import { modelNameOf } from '@/model/compiledModel'
import { JsonValue } from '@/model/level'
import {
  PHYSICS_ASSET_EXTENSION,
  physicsAsset,
  PhysicsPart,
  requireSameModel,
  type PhysicsAsset,
} from '@/model/physicsAsset'
import { createFromTemplate } from '@/project/createFromTemplate'
import { ragdollAssetOf } from '@/runtime/ragdolls'
import { requireModelActor } from '@/stores/level'
import { noProject } from '@/stores/project'
import { editorAssets } from '@/vfs/projectUrls'
import { isPlainRecord } from '@shared/guards'
import { engineFields } from '@shared/legacyNames'
import { physicsAssetDocuments } from './physicsAssetDocuments'
import { physicsAssetFamily as family } from './physicsAssetFamily'

/**
 * Physics assets as agents drive them, as a skeletal mesh's Physics Asset: made from the ragdoll a
 * model's compile fitted, a part edited at a time — one undoable step each —, checked by the
 * engine, saved by `physicsAsset.save`. A model actor plays one through Details › Ragdoll
 * (`model.setRagdoll { asset }`).
 */

const FORMAT_HINT = `A physics asset is a ${PHYSICS_ASSET_EXTENSION} (JSON): { format: "trillion3d.physicsAsset", version: 1, model (the compiled model's manifest.json path), parts: [...] }, root first, each part after its parent, as the engine's RAGDOLL_SCHEMA.part says (engine.schema { ragdoll: true }): bone (skeleton rank), parent (part rank, -1 the root), role, side (-1 left, 0 middle, 1 right), center [x,y,z] and rotation [x,y,z,w] of its capsule in its bone's frame at rest, radius, halfHeight (0 a sphere), mass (kg), joint { position, twistAxis, planeAxis, normalHalfCone, planeHalfCone, twistMin, twistMax } (radians).`

const PATH = z
  .string()
  .optional()
  .describe(
    `The physics asset, a ${PHYSICS_ASSET_EXTENSION} path. Default: the one whose tab is in front.`,
  )

const answer = (path: string) => ({ path, asset: family.value(path) })

/** `use` given `model` loaded in the editor's offscreen world, let go after. */
const withModel = <T>(model: string, use: (loaded: LoadedModel) => Promise<T> | T) =>
  capture(SHOT_LOOKS.model, async ({ world }) => {
    const loaded = await world.scene.load(await editorAssets.url(model))
    try {
      return await use(loaded)
    } finally {
      loaded.destroy()
    }
  })

/** The ragdoll the compile fitted to `model`. */
async function compiledRagdoll(model: string): Promise<PhysicsPart[]> {
  const parts = await withModel(model, loaded => loaded.skeleton.ragdoll?.parts ?? null)
  if (!parts)
    throw new Error(
      `${model} carries no ragdoll: a skinned model compiled with this engine does (model.compile)`,
    )
  return parts.map(part => PhysicsPart.parse(part))
}

/** Refuses a field `fields` lacks or a value out of its bounds; a joint's fields one level down. */
function checkFields(values: Record<string, unknown>, fields: Record<string, FieldSchema>) {
  for (const [field, value] of Object.entries(values)) {
    const schema = fields[field]
    if (!schema) throw new Error(`${field} is no part field: ${Object.keys(fields).join(', ')}`)
    if (field === 'joint' && isPlainRecord(value)) checkFields(value, schema.properties ?? {})
    else {
      const problem = checkValue(schema, value)
      if (problem) throw new Error(`${field} ${problem}`)
    }
  }
}

/** Whether `values` sends a field back, a joint's field included: null, as a reset does. */
const resets = (values: Record<string, JsonValue>): boolean =>
  Object.values(values).some(value => value === null || (isPlainRecord(value) && resets(value)))

/** `values` laid over `held`, a null field taking its value from `fit`. */
function laid(
  held: Record<string, unknown>,
  values: Record<string, unknown>,
  fit: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const next = { ...held }
  for (const [field, value] of Object.entries(values)) {
    if (value !== null) next[field] = value
    else if (fit && field in fit) next[field] = fit[field]
    else
      throw new Error(
        `${field} has no fitted value to go back to: the compile fitted no part on this bone`,
      )
  }
  return next
}

/**
 * `part` with `values` laid over it, a joint's fields merged into its joint; a field set to null
 * goes back to what the compile fitted to the same bone (`fit`), as a body's reset to its default.
 */
function withValues(
  part: PhysicsPart,
  values: Record<string, JsonValue>,
  fit: PhysicsPart | undefined,
): PhysicsPart {
  const { joint, ...rest } = values
  return PhysicsPart.parse({
    ...laid(part, rest, fit),
    joint:
      joint === null
        ? laid(part, { joint }, fit).joint
        : isPlainRecord(joint)
          ? laid(part.joint, joint, fit?.joint)
          : part.joint,
  })
}

/**
 * The engine's problems with an asset, by part and field, its bones checked against its model's
 * skeleton; none for one it makes a ragdoll of.
 */
async function problemsOf(asset: PhysicsAsset) {
  const engine = await loadEngine()
  return withModel(asset.model, loaded => engine.ragdoll.check(ragdollAssetOf(asset), loaded))
}

const ACTIONS: ActionDef[] = [
  defineAction({
    name: 'physicsAsset.create',
    title: 'actions.physicsAsset.create',
    description: `Creates a physics asset of a compiled skinned model — the Create Physics Asset of a skeletal mesh: the ragdoll its compile fitted (a capsule on each bone that counts, swing-twist joints, masses by volume), written as <name>${PHYSICS_ASSET_EXTENSION} beside the models (the models role's folder, or folder), opened in its tab, where its parts are picked, edited and simulated. A model compiled before the engine fitted ragdolls has none: compile it again (model.compile). Returns its path and asset. ${FORMAT_HINT}`,
    input: z.object({
      model: z.string().describe("The compiled model: its manifest.json's project path"),
      name: z.string().optional(),
      folder: folderField('models'),
      actor: z
        .string()
        .optional()
        .describe(
          'A model actor whose ragdoll it becomes (model.setRagdoll { asset }), one undo step',
        ),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ model, name, folder, actor }) => {
      // Refused before anything is written: no file is left behind for an actor that cannot take it.
      if (actor) requireSameModel(model, requireModelActor(actor).source)
      const asset = physicsAsset(model, await compiledRagdoll(model))
      const { path } = await createFromTemplate({
        role: 'models',
        extension: PHYSICS_ASSET_EXTENSION,
        stem: modelNameOf(model),
        name,
        folder,
        value: asset,
        create: physicsAssetDocuments.create,
      })
      if (actor) {
        const linked = await runAction('model.setRagdoll', { id: actor, asset: path })
        if (!linked.ok) throw new Error(linked.error)
      }
      openDocument('physicsAsset', path)
      return { path, asset }
    },
  }),
  defineAction({
    name: 'physicsAsset.list',
    title: 'actions.physicsAsset.list',
    description: `Every physics asset of the project: its path, its model and how many parts it holds, or the problem that keeps it from reading.`,
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: () => family.list(asset => ({ model: asset.model, parts: asset.parts.length })),
  }),
  family.getAction(
    {
      path: PATH,
      description: `Reads a physics asset as its tab holds it, unsaved edits included, and the engine's problems with it (ragdoll.check: { part, field, message }, none for one a ragdoll is made of). ${FORMAT_HINT}`,
    },
    async at => {
      const held = answer(at)
      return { ...held, problems: await problemsOf(held.asset) }
    },
  ),
  defineAction({
    name: 'physicsAsset.setPart',
    title: 'actions.physicsAsset.setPart',
    description: `Changes a part of a physics asset — its body and its constraint in the physics asset editor: values, its fields as RAGDOLL_SCHEMA.part names them (role, side, center, rotation, radius, halfHeight, mass, and joint { … } merged into its joint), each checked against the engine's bounds; a field null goes back to what the model's compile fitted to the same bone; bone and parent keep the tree and are refused here. One undoable step; save with physicsAsset.save. Returns the asset and the engine's problems with it.`,
    input: z.object({
      path: PATH,
      part: z.number().int().min(0).describe("The part's rank in the asset"),
      // The engine's part fields, by its names (`engineFields`).
      values: engineFields(z.record(z.string(), JsonValue)),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, part, values }) => {
      if ('bone' in values || 'parent' in values)
        throw new Error('bone and parent hold the tree: a part is moved by refitting it')
      // Taken before the reads: a field's scrub stays one step of its gesture, named after this.
      const within = editContext()
      const fields = (await loadEngineSchema()).ragdoll.part ?? {}
      checkFields(values, fields)
      const target = await family.target(path, false)
      const before = family.value(target)
      const bone = before.parts[part]?.bone
      if (bone === undefined)
        throw new Error(`No part ${part}: the asset holds ${before.parts.length}`)
      // A reset reads the model's fit; anything else needs no model.
      const fit = resets(values)
        ? (await compiledRagdoll(before.model)).find(one => one.bone === bone)
        : undefined
      const at = await within(() =>
        family.edit(target, asset => ({
          ...asset,
          parts: asset.parts.map((one, rank) =>
            rank === part ? withValues(one, values, fit) : one,
          ),
        })),
      )
      const asset = family.value(at)
      return { ...answer(at), problems: await problemsOf(asset) }
    },
  }),
  defineAction({
    name: 'physicsAsset.removePart',
    title: 'actions.physicsAsset.removePart',
    description:
      'Removes a part of a physics asset and every part hanging from it, as deleting a body does; the parts after it renumbered, their parents with them. One undoable step.',
    input: z.object({ path: PATH, part: z.number().int().min(1).describe('Not the root, 0') }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, part }) => {
      const at = await family.edit(path, asset => {
        if (!asset.parts[part]) throw new Error(`No part ${part}`)
        // A part goes with every part below it, wherever a hand-written file put them; the
        // ranks left are counted again.
        const gone = new Set([part])
        for (let grew = true; grew;) {
          grew = false
          asset.parts.forEach((one, rank) => {
            if (gone.has(rank) || !gone.has(one.parent)) return
            gone.add(rank)
            grew = true
          })
        }
        const kept = asset.parts.flatMap((one, rank) => (gone.has(rank) ? [] : [{ one, rank }]))
        const rankOf = new Map(kept.map(({ rank }, at) => [rank, at]))
        return {
          ...asset,
          parts: kept.map(({ one }) => ({ ...one, parent: rankOf.get(one.parent) ?? -1 })),
        }
      })
      return answer(at)
    },
  }),
  ...family.historyActions({
    path: PATH,
    save: `Saves a physics asset's edits to its ${PHYSICS_ASSET_EXTENSION} file.`,
    undo: "Takes a physics asset's last edit back.",
    redo: "Applies a physics asset's edit taken back again.",
  }),
]

/** Every one of them the physics' alone: refused while the project switches it off. */
export const PHYSICS_ASSET_ACTIONS: ActionDef[] = ACTIONS.map(def => ({
  ...def,
  module: 'physics',
}))
