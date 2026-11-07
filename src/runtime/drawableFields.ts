import type { LightType } from '@/model/level'

/**
 * Pairs of engine fields each valid alone, which the engine refuses together by stopping every
 * frame. A person reaches them one row at a time, and a file or an agent can hold them: the stored
 * values stay, and what is drawn meanwhile is what the engine can draw.
 *
 * Reached only through `applyMaterialFields` and `applyLightFields` (`declaredFields.ts`), and by
 * the material file's creation, which keeps the corrected fields it diffs against. Removable once the
 * engine degrades such a pair instead of stopping (`validate.ts:65`, `plan.ts:41`).
 */

/** `scene/light/validate.ts:65`: a bulb in nits shines from its area, which a radius of 0 lacks. */
export function drawableLightFields<V>(
  light: LightType,
  fields: Record<string, V | string> | undefined,
): Record<string, V | string> | undefined {
  if (!fields || fields.intensityUnits !== 'nits') return fields
  if (light !== 'point' && light !== 'spot') return fields
  // `fields.ts:268`: falling off by its own exponent, a bulb reads no unit.
  if (fields.inverseSquared === false) return fields
  const radius = fields.radius
  return typeof radius === 'number' && radius > 0
    ? fields
    : { ...fields, intensityUnits: 'unitless' }
}

/** `plan.ts:41`: a transmissive surface takes no blending but the normal one. */
export function drawableMaterialFields<V>(
  parameters: Record<string, unknown>,
  fields: Record<string, V | string> | undefined,
): Record<string, V | string> | undefined {
  if (!fields || fields.blending === undefined || fields.blending === 'normal') return fields
  const transmission = parameters.transmission
  return typeof transmission === 'number' && transmission > 0
    ? { ...fields, blending: 'normal' }
    : fields
}
