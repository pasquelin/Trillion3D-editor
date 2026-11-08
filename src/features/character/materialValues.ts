import type { SceneMaterial, SceneMaterialPatch } from 'trillion3d'
import { z } from 'zod'
import { hexToLinear } from '@shared/color'
import { colourFromLinearRgb } from '@shared/domain/color'
import { isPlainRecord } from '@shared/guards'
import type { PropertyField, PropertySpec } from '@shared/domain/propertySpec'

/**
 * A model's material as its tab edits it: the values the engine changes live (`world.setMaterial`)
 * and a glTF file holds, colours as the editor's fields read them.
 */

export const AlphaMode = z.enum(['opaque', 'mask', 'blend'])

export type MaterialValues = {
  color: string
  opacity: number
  metalness: number
  roughness: number
  emissive: string
  alphaMode: z.infer<typeof AlphaMode>
  alphaCutoff: number
}

export type MaterialPatch = Partial<MaterialValues>

const GLTF_ALPHA_CUTOFF = 0.5

export const valuesOfEngine = (material: SceneMaterial): MaterialValues => ({
  color: colourFromLinearRgb(material.baseColor),
  opacity: material.opacity,
  metalness: material.metalness,
  roughness: material.roughness,
  emissive: colourFromLinearRgb(material.emissive),
  alphaMode: material.alphaMode,
  // Read only by a cutout: anything else reports none, and would become one with glTF's own.
  alphaCutoff: material.alphaMode === 'mask' ? material.alphaCutoff : GLTF_ALPHA_CUTOFF,
})

export function enginePatchOf(patch: MaterialPatch): SceneMaterialPatch {
  const { color, emissive, ...rest } = patch
  return {
    ...rest,
    ...(color === undefined ? {} : { baseColor: hexToLinear(color) }),
    ...(emissive === undefined ? {} : { emissive: hexToLinear(emissive) }),
  }
}

const recordOf = (value: unknown): Record<string, unknown> => (isPlainRecord(value) ? value : {})

/** One glTF material with `patch` written in, whatever else it says kept. */
function withMaterialPatch(
  material: Record<string, unknown>,
  patch: MaterialPatch,
): Record<string, unknown> {
  const next = { ...material }
  const pbr = { ...recordOf(material.pbrMetallicRoughness) }
  if (patch.color !== undefined || patch.opacity !== undefined) {
    const [red, green, blue, alpha] = Array.isArray(pbr.baseColorFactor)
      ? pbr.baseColorFactor
      : [1, 1, 1, 1]
    pbr.baseColorFactor = [
      ...(patch.color === undefined ? [red, green, blue] : hexToLinear(patch.color)),
      patch.opacity ?? alpha,
    ]
  }
  if (patch.metalness !== undefined) pbr.metallicFactor = patch.metalness
  if (patch.roughness !== undefined) pbr.roughnessFactor = patch.roughness
  next.pbrMetallicRoughness = pbr
  if (patch.emissive !== undefined) {
    next.emissiveFactor = hexToLinear(patch.emissive)
    // The field reads up to white: a strength kept would multiply what was just chosen.
    const { KHR_materials_emissive_strength: _strength, ...others } = recordOf(material.extensions)
    next.extensions = others
  }
  if (patch.alphaMode !== undefined) next.alphaMode = patch.alphaMode.toUpperCase()
  if (patch.alphaCutoff !== undefined) next.alphaCutoff = patch.alphaCutoff
  return next
}

/** A glTF's JSON with these materials changed, each found by its name. */
export function withMaterialChanges(
  json: Record<string, unknown>,
  changes: ReadonlyMap<string, MaterialPatch>,
): Record<string, unknown> {
  const materials: unknown[] = Array.isArray(json.materials) ? json.materials : []
  const named = (name: string) =>
    materials.filter(material => isPlainRecord(material) && material.name === name).length
  const gone = [...changes.keys()].filter(name => named(name) !== 1)
  if (gone.length) throw new Error(`The source no longer holds one ${gone.join(', ')}`)
  return {
    ...json,
    materials: materials.map(material => {
      const patch = isPlainRecord(material) ? changes.get(String(material.name)) : undefined
      return patch && isPlainRecord(material) ? withMaterialPatch(material, patch) : material
    }),
  }
}

const COLOR: PropertySpec = { control: 'color' }
const UNIT: PropertySpec = { control: 'slider', min: 0, max: 1, step: 0.01 }
const ALPHA_MODE: PropertySpec = {
  control: 'choice',
  options: AlphaMode.options,
  labelPrefix: 'character.material.alphaModes.',
}

/**
 * Whether a change of transparency waits for the save to be seen: an open view lays its blended
 * materials out when it opens, and moves none in or out of them.
 */
export const blendWaitsForSave = (saved: MaterialValues, now: MaterialValues): boolean =>
  now.alphaMode !== saved.alphaMode && (now.alphaMode === 'blend' || saved.alphaMode === 'blend')

/**
 * The fields of a material, each resetting to what its file holds. Greyed when no change could be
 * saved, or when its transparency does not read it (glTF: opaque ignores alpha, and only a cutout
 * has a threshold).
 */
export function materialFieldsOf(
  values: MaterialValues,
  saved: MaterialValues,
  inSource: boolean,
): PropertyField[] {
  const field = (name: keyof MaterialValues, spec: PropertySpec, waits?: string): PropertyField => {
    const blocked = inSource ? waits : 'character.needs.materialSource'
    return {
      name,
      value: values[name],
      spec,
      fallback: saved[name],
      ...(blocked ? { blocked } : {}),
    }
  }
  return [
    field('color', COLOR),
    field('roughness', UNIT),
    field('metalness', UNIT),
    field('emissive', COLOR),
    field('alphaMode', ALPHA_MODE),
    field('opacity', UNIT, values.alphaMode === 'blend' ? undefined : 'character.needs.blendFirst'),
    field(
      'alphaCutoff',
      UNIT,
      values.alphaMode === 'mask' ? undefined : 'character.needs.maskFirst',
    ),
  ]
}
