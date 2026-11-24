import { z } from 'zod'
import { normalizePath, projectPathOf } from '@/vfs/types'
import { Vec3 } from './level'

/**
 * A ragdoll asset: a skinned model's ragdoll as the project keeps it — the capsules on its bones
 * and the joints between them, a part a bone (`RagdollAsset`).
 * Made from the ragdoll the model's compile fitted, edited part by part, refitted by the compile's
 * own rules; a model actor's Details › Ragdoll names it in place of the compiled one.
 *
 * Its fields are the engine's (`RAGDOLL_SCHEMA.part`); the engine checks a whole asset
 * (`ragdoll.check`), so a value is held here as the file says and refused by the action that
 * writes it.
 */

export const RAGDOLL_ASSET_EXTENSION = '.physics.json'
const FORMAT = 'trillion3d.ragdollAsset'

const Quat = z.tuple([z.number(), z.number(), z.number(), z.number()])

const Joint = z.object({
  position: Vec3,
  twistAxis: Vec3,
  planeAxis: Vec3,
  normalHalfCone: z.number(),
  planeHalfCone: z.number(),
  twistMin: z.number(),
  twistMax: z.number(),
})

/** One part: a bone's capsule and its joint to its parent part, as the engine names them. */
export const PhysicsPart = z.object({
  bone: z.number().int().min(0),
  parent: z.number().int().min(-1),
  role: z.string(),
  side: z.number().int().min(-1).max(1),
  center: Vec3,
  rotation: Quat,
  radius: z.number(),
  halfHeight: z.number(),
  mass: z.number(),
  joint: Joint,
})
export type PhysicsPart = z.infer<typeof PhysicsPart>

export const RagdollAssetFile = z.object({
  format: z.literal(FORMAT),
  version: z.literal(1),
  model: z
    .string()
    .refine(path => projectPathOf(path) !== null, {
      message: 'A model is the path of its manifest inside the project',
      abort: true,
    })
    .overwrite(normalizePath)
    .describe("The compiled model it is the ragdoll of: its manifest.json's project path"),
  parts: z.array(PhysicsPart).describe('Root first, every part after its parent'),
})
export type RagdollAssetFile = z.infer<typeof RagdollAssetFile>

export function ragdollAssetFileOf(value: unknown): RagdollAssetFile {
  const read = RagdollAssetFile.safeParse(value)
  if (!read.success) throw new Error(z.prettifyError(read.error))
  return read.data
}

/** A part as its key reads it: the bone it moves, by its rank and by its name. */
type Keyed = { readonly bone: number; readonly boneName?: unknown }

/** The name of the bone a part moves; null for one its source left unnamed. */
export const boneNameOf = (part: Keyed): string | null =>
  typeof part.boneName === 'string' && part.boneName ? part.boneName : null

/**
 * Each of `parts` in order, with its key, how the editor and the game name a part: by the name of
 * its bone, which holds whatever rank a source saved again gives the bone, as the engine binds a
 * part (`boneName`); `name#rank` where several bones of the body bear that name, as the engine
 * tells them apart by their rank; by its bone's rank where the source left it unnamed.
 */
export function keyedParts<T extends Keyed>(parts: readonly T[]): [key: string, part: T][] {
  const borne = new Map<string, number>()
  for (const part of parts) {
    const name = boneNameOf(part)
    if (name) borne.set(name, (borne.get(name) ?? 0) + 1)
  }
  return parts.map((part): [string, T] => {
    const name = boneNameOf(part)
    if (!name) return [String(part.bone), part]
    return [(borne.get(name) ?? 0) > 1 ? `${name}#${part.bone}` : name, part]
  })
}

/** A ragdoll asset of `model` holding `parts`. */
export const ragdollAssetFile = (
  model: string,
  parts: readonly PhysicsPart[],
): RagdollAssetFile => ({
  format: FORMAT,
  version: 1,
  model,
  parts: [...parts],
})

/** Refuses an asset made for `model` on a model actor showing `source`: its bones are another skeleton's. */
export function requireSameModel(model: string, source: string): void {
  if (normalizePath(model) !== normalizePath(source))
    throw new Error(
      `The ragdoll asset is made for ${model}, the actor shows ${source}: its bones are another skeleton's`,
    )
}
