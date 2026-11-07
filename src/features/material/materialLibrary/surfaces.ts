import type { MaterialDesc } from '@/model/level'
import { MaterialProperties, newMaterial } from '@/model/materialAsset'
import type { Template } from './graphKit'

/** The fields a table row adds to its colour and roughness. */
type Extra = Partial<MaterialDesc>

/** A surface with no graph, as a table row. */
export const plain =
  (surface: MaterialDesc, properties: Partial<MaterialProperties> = {}): Template =>
  () => ({ ...newMaterial(surface), properties: MaterialProperties.parse(properties) })

/** The base attributes of a non-metal of the standard kind, for a graph's fallback too. */
export const litSurface = (color: string, roughness: number, extra: Extra = {}): MaterialDesc => ({
  kind: 'standard',
  color,
  roughness,
  metalness: 0,
  ...extra,
})

/** The base attributes of the physical kind: varnish, cloth, glass, and the graph's lobes. */
export const physicalSurface = (
  color: string,
  roughness: number,
  extra: Extra = {},
): MaterialDesc => ({ ...litSurface(color, roughness, extra), kind: 'physical' })

export const lit = (color: string, roughness: number, extra: Extra = {}): Template =>
  plain(litSurface(color, roughness, extra))

export const physical = (color: string, roughness: number, extra: Extra = {}): Template =>
  plain(physicalSurface(color, roughness, extra))

/** A bare metal: `color` is its measured reflectance. */
export const metal = (color: string, roughness: number): Template =>
  lit(color, roughness, { metalness: 1 })

/** A clear coat over a surface: paints and lacquers. */
export const coated = (color: string, roughness: number, extra: Extra = {}): Template =>
  physical(color, roughness, { clearcoat: 1, clearcoatRoughness: 0.03, ...extra })

/** Light through a body of index `ior`, blended as the engine draws transmission. */
export const seeThrough = (
  color: string,
  roughness: number,
  ior: number,
  extra: Extra = {},
): Template =>
  plain(physicalSurface(color, roughness, { transmission: 1, ior, thickness: 0.1, ...extra }), {
    blendMode: 'translucent',
  })

/** Light entering the matter: wax, milk, jade. Subsurface draws both faces by itself. */
export const waxy = (
  color: string,
  roughness: number,
  subsurfaceColor: string,
  extra: Extra = {},
): Template => lit(color, roughness, { shadingModel: 'subsurface', subsurfaceColor, ...extra })

/** Light through a thin sheet, lit from behind: both faces drawn. */
export const foliage = (color: string, roughness: number, subsurfaceColor: string): Template =>
  plain(litSurface(color, roughness, { shadingModel: 'twoSidedFoliage', subsurfaceColor }), {
    twoSided: true,
  })

/** A dark body whose colour is its own light. */
export const glowing = (emissive: string, emissiveIntensity: number): Template =>
  lit('#0c0c0c', 0.4, { emissive, emissiveIntensity })
