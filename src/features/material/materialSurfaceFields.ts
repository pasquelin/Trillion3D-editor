import { materialFields } from '@/features/details/propertyFields'
import type { MaterialFile } from '@/model/materialAsset'

/** What a volume without a graph is made of: its albedo, and the light it gives per metre. */
const VOLUME_FIELDS = new Set(['color', 'emissive', 'emissiveIntensity'])

/** What a light function draws with a surface that names no colour (`materialFiles.ts`). */
const LIGHT_FUNCTION_EMISSIVE = '#ffffff'

/**
 * The fields of the base attributes a material reads where its graph does not decide. The opaque
 * pass reads no opacity: only the cutout does (`pageWgsl.ts` `maskKeep`), and a blended surface, so
 * the row waits for the blend mode.
 */
export function surfaceFields(file: MaterialFile) {
  const { surface, domain, graph, properties } = file
  // A graph's outputs replace every attribute; a surface's family (lit or unlit) is still its own.
  if (graph)
    return materialFields(surface).filter(field => domain === 'surface' && field.name === 'kind')
  // A light function is its emission alone, and white until it names a colour.
  if (domain === 'lightFunction') {
    const emissive = surface.emissive ?? LIGHT_FUNCTION_EMISSIVE
    return materialFields({ ...surface, emissive }).flatMap(field =>
      field.name === 'emissive'
        ? [{ ...field, fallback: LIGHT_FUNCTION_EMISSIVE }]
        : field.name === 'emissiveIntensity'
          ? [field]
          : [],
    )
  }
  // A volume its colour and the light it gives.
  if (domain === 'volume')
    return materialFields(surface).filter(field => VOLUME_FIELDS.has(field.name))
  // A post-process material is its graph alone.
  if (domain === 'postProcess') return []
  const fields = materialFields(surface)
  return blendsOwnWay(file) && properties.blendMode === 'opaque'
    ? fields.map(field =>
        field.name === 'opacity' ? { ...field, blocked: 'details.needs.say.blendMode' } : field,
      )
    : fields
}

/** Whether the blend mode counts: a shadow catcher is always blended (`materialFiles.ts`, `blendFields`). */
export const blendsOwnWay = (file: Pick<MaterialFile, 'surface'>) => file.surface.kind !== 'shadow'
