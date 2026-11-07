import type { Material } from 'trillion3d'
import type { MaterialParameterValue } from './materialParams'

/**
 * The engine keeps materials of identical fields as one entry, and the first write into one of
 * them copies it: its mesh moves to another batch, unseen for four to seven frames (measured), so
 * the first edit of a mesh painted like another one flickered. In the editor each material made
 * for a mesh — its own, or a material file's built for it — is kept apart: its emission strength
 * holds a share of its own, at most 1e-4, which no pixel shows (none under a black emission), so
 * no two hold the same fields and every edit of a value is written in place. A game keeps the
 * engine's sharing: nothing edits it.
 */
const APART_STEP = 1e-10
const APART_SHARES = 1_000_000
let apartCount = 0
const apartShares = new WeakMap<Material, number>()

/** Gives `material` an emission share of its own, once: the wearers of one build share it. */
export function keepApart(material: Material): void {
  const strength = material.emissiveIntensity
  if (apartShares.has(material) || typeof strength !== 'number') return
  apartCount = (apartCount % APART_SHARES) + 1
  const share = apartCount * APART_STEP
  apartShares.set(material, share)
  material.emissiveIntensity = strength + share
}

/** `fields` as `material` takes them: an emission strength written with its share added again. */
export function apartFields(
  material: Material,
  fields: Record<string, MaterialParameterValue>,
): Record<string, MaterialParameterValue> {
  const share = apartShares.get(material)
  const strength = fields.emissiveIntensity
  return share === undefined || typeof strength !== 'number'
    ? fields
    : { ...fields, emissiveIntensity: strength + share }
}
