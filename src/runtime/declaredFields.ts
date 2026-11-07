import type { Material } from 'trillion3d'
import { applyFields, type EngineValues } from '@/engine/engineSettings'
import type { LightType } from '@/model/level'
import { drawableLightFields, drawableMaterialFields } from './drawableFields'

/**
 * Material fields the engine reads from the material but only declares (`declare` in
 * `material.ts:141`), so the material has no field of that name until one is written:
 * `applyFields` asks `field in target` and refuses them. The surface record reads them straight off
 * the material (`session/world/materials/surface.ts:165`), and the material's own setter takes
 * any key (`material.ts:177`), so a plain assignment is what carries them.
 */
const DECLARED_ONLY = ['translucentDirectionalLightShadowQuality'] as const

/**
 * `applyFields` for a material, which also writes the fields the engine only declares, and never
 * hands the engine a pair it refuses (`drawableFields.ts`): no caller can forget it.
 * `parameters` are the material's own, which the pairs are read against.
 */
export function applyMaterialFields(
  material: Material | Record<string, unknown>,
  fields: EngineValues | undefined,
  parameters: Record<string, unknown>,
): string[] {
  const values = drawableMaterialFields(parameters, fields)
  if (!values) return []
  const rest: Record<string, EngineValues[string]> = {}
  // `as`: a material is written by field name, the engine's own objects expose their parameters so.
  const target = material as Record<string, unknown>
  for (const [field, value] of Object.entries(values)) {
    if ((DECLARED_ONLY as readonly string[]).includes(field)) {
      if (typeof value === 'number') target[field] = value
    } else rest[field] = value
  }
  return applyFields(material, rest)
}

/** `applyFields` for a light, never handing the engine a pair it refuses (`drawableFields.ts`). */
export const applyLightFields = (
  light: object,
  type: LightType,
  fields: EngineValues | undefined,
): string[] => applyFields(light, drawableLightFields(type, fields))
