import { currentViewport } from '@/engine/viewportRegistry'
import type { BodyPart } from '@/features/physics/partName'
import { ragdollAssetFamily } from '@/features/physics/ragdollAssetFamily'
import { keyedParts } from '@/model/ragdollAsset'
import { modelIn } from '@/runtime/actors'

/**
 * The body a model actor's ragdoll is made of, as the editor knows it: the parts of the ragdoll
 * asset it names, else those its model's compile fitted, as the view in front loaded them — and
 * what its settings hold of parts it no longer has.
 */

/**
 * The part control a ragdoll's root part has none of: no joint holds it, and the engine throws at
 * play (`RagdollPartControl.pose`); its schema does not say so (`docs/fr/ecarts-moteur.md`).
 */
export const JOINT_POSE = 'pose'

/** The parts the compile fitted to the model actor `id`'s model, as the view in front loaded it;
 *  null until it has, and for a model compiled before the engine fitted ragdolls. */
export function compiledParts(id: string): readonly BodyPart[] | null {
  const group = currentViewport()?.objectOf(id)
  return (group && modelIn(group)?.skeleton.ragdoll?.parts) ?? null
}

/** The parts of the ragdoll asset at `path`, as held, unsaved edits included: read first. */
export async function assetParts(path: string): Promise<readonly BodyPart[]> {
  return ragdollAssetFamily.value(await ragdollAssetFamily.target(path, false)).parts
}

/**
 * The keys of the parts of `parts` no joint holds, which take no pose (`JOINT_POSE`): the root, and
 * any other part with no parent, in an asset written by hand.
 */
export const jointlessKeys = (parts: readonly BodyPart[]): string[] =>
  keyedParts(parts).flatMap(([key, part]) => (part.parent === -1 ? [key] : []))

/**
 * The keys of `held` — parts' settings — that name no part of `parts`, each once: a bone renamed or
 * gone since they were set, their values kept and acting on none.
 */
export function orphanKeys(held: Iterable<string>, parts: readonly BodyPart[]): string[] {
  const keys = new Set(keyedParts(parts).map(([key]) => key))
  return [...new Set(held)].filter(key => !keys.has(key))
}
