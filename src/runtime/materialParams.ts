import {
  PHYSICAL_SLOTS,
  TEXTURE_SLOTS,
  type MaterialDesc,
  type MaterialKind,
  type PhysicalSlot,
  type ShadingModel,
  type TextureSlot,
} from '@/model/level'
import { isLit } from './blendReading'

/**
 * A level's material as the engine's: which `material.<member>` makes it, the parameters it is
 * made with, and the maps to read into it. Pure, so the editor, the play mode and the exported
 * game build the same material, and a test can read what they would build.
 */

export type MaterialMember =
  | 'meshStandard'
  | 'meshPhysical'
  | 'meshBasic'
  | 'meshLambert'
  | 'meshPhong'
  | 'meshToon'
  | 'shadow'

/** The engine member each kind is made by (`material.meshStandard`…). */
export const MATERIAL_MEMBERS: Record<MaterialKind, MaterialMember> = {
  standard: 'meshStandard',
  physical: 'meshPhysical',
  basic: 'meshBasic',
  lambert: 'meshLambert',
  phong: 'meshPhong',
  toon: 'meshToon',
  shadow: 'shadow',
}

/** What each kind reads of the editor's fields, from the engine's surface families
 *  (`surfaceRecord.ts`): only the standard model reads metal and roughness, and no unlit one a
 *  normal; a field a kind does not read is never drawn for it, nor passed to it. */
export type KindReads = {
  metalRough: boolean
  shininess: boolean
  emission: boolean
  lit: boolean
  physical: boolean
  /** Whether the kind takes a shading model of its own (`shadingModel`). */
  shading: boolean
}

export function kindReads(kind: MaterialKind): KindReads {
  return {
    metalRough: kind === 'standard' || kind === 'physical' || kind === 'toon',
    shininess: kind === 'phong',
    emission: kind !== 'shadow',
    lit: isLit(kind),
    physical: kind === 'physical',
    shading: kind === 'standard' || kind === 'physical',
  }
}

/**
 * What each shading model reads beyond the default one, as the engine lights it without a graph
 * (`MaterialParameters.shadingModel`): a subsurface colour, the opacity under the skin, the iris.
 * Subsurface and foliage light a double-sided surface through: they draw both faces.
 */
export function shadingReads(model: ShadingModel | undefined) {
  return {
    subsurfaceColor:
      model === 'subsurface' || model === 'preintegratedSkin' || model === 'twoSidedFoliage',
    subsurfaceOpacity: model === 'preintegratedSkin' || model === 'subsurfaceProfile',
    iris: model === 'eye',
    twoSided: model === 'subsurface' || model === 'twoSidedFoliage',
  }
}

export const kindOf = (desc: MaterialDesc): MaterialKind => desc.kind ?? 'standard'

/** The fields only a physical surface carries, as the engine names them: glass, varnish, cloth. */
export const PHYSICAL_FIELDS = [
  'transmission',
  'ior',
  'thickness',
  'clearcoat',
  'clearcoatRoughness',
  'sheen',
  'sheenColor',
  'sheenRoughness',
  'specularIntensity',
] satisfies (keyof MaterialDesc)[]

/**
 * What the engine draws for a surface field left unset, so a form — the Details, an instance's
 * parameters — shows the value it holds. An unset iris distance reads 0.1 in a compiled page and
 * 0 in a live material (`docs/fr/ecarts-moteur.md`): the page's, which a game draws.
 */
export const SURFACE_UNSET = {
  emissive: '#000000',
  emissiveIntensity: 1,
  opacity: 1,
  shininess: 30,
  subsurfaceColor: '#000000',
  subsurfaceOpacity: 1,
  irisMask: 1,
  irisDistance: 0.1,
  wireframe: false,
  flatShading: false,
  transmission: 0,
  ior: 1.5,
  thickness: 0,
  clearcoat: 0,
  clearcoatRoughness: 0,
  sheen: 0,
  sheenColor: '#000000',
  sheenRoughness: 0,
  specularIntensity: 0.5,
} satisfies Partial<Record<keyof MaterialDesc, MaterialParameterValue>>

export type MaterialParameterValue = string | number | boolean
export type MaterialRecipe = {
  member: MaterialMember
  parameters: Record<string, MaterialParameterValue>
  /** Map slot to project path, in the order they are read. */
  maps: [TextureSlot | PhysicalSlot, string][]
}

/** The matter a body wearing the material is made of: parameters the engine takes when it makes
 *  the material, never a field to write afterwards (`Material.physics` is declared, not held). */
const MATTER = ['physics', 'density']

/** `engine` is the actor's engine fields of the material (`actor.engine.material`), whose matter
 *  joins the parameters. */
export function materialRecipe(
  desc: MaterialDesc,
  doubleSided: boolean,
  engine: Record<string, unknown> = {},
): MaterialRecipe {
  const kind = kindOf(desc)
  const reads = kindReads(kind)
  const opacity = desc.opacity ?? (kind === 'shadow' ? 0.5 : 1)
  const parameters: Record<string, MaterialParameterValue> = {
    color: desc.color,
    opacity,
    // The shadow catcher is always blended (the engine's own kind says so).
    transparent: kind === 'shadow' || opacity < 1,
    side: doubleSided ? 'double' : 'front',
  }
  for (const field of MATTER) {
    const value = engine[field]
    if (typeof value === 'string' || typeof value === 'number') parameters[field] = value
  }
  if (reads.metalRough) {
    parameters.roughness = desc.roughness
    parameters.metalness = desc.metalness
  }
  if (reads.emission) {
    parameters.emissive = desc.emissive ?? '#000000'
    parameters.emissiveIntensity = desc.emissiveIntensity ?? 1
  }
  if (reads.shininess && desc.shininess !== undefined) parameters.shininess = desc.shininess
  if (desc.wireframe) parameters.wireframe = true
  if (desc.flatShading) parameters.flatShading = true
  if (reads.shading && desc.shadingModel && desc.shadingModel !== 'defaultLit') {
    const model = shadingReads(desc.shadingModel)
    parameters.shadingModel = desc.shadingModel
    if (model.twoSided) parameters.side = 'double'
    const inputs = {
      subsurfaceColor: model.subsurfaceColor ? desc.subsurfaceColor : undefined,
      subsurfaceOpacity: model.subsurfaceOpacity ? desc.subsurfaceOpacity : undefined,
      irisMask: model.iris ? desc.irisMask : undefined,
      irisDistance: model.iris ? desc.irisDistance : undefined,
    }
    for (const [field, value] of Object.entries(inputs))
      if (value !== undefined) parameters[field] = value
  }
  if (reads.physical)
    for (const field of PHYSICAL_FIELDS) {
      const value = desc[field]
      if (value !== undefined) parameters[field] = value
    }
  return { member: MATERIAL_MEMBERS[kind], parameters, maps: mapsOf(desc, kind) }
}

/** The slots a kind reads: the colour map on every kind but the shadow catcher, the lit ones
 *  besides on a lit kind, the physical ones on a physical kind. */
export function slotsOf(kind: MaterialKind): (TextureSlot | PhysicalSlot)[] {
  const reads = kindReads(kind)
  if (kind === 'shadow') return []
  const own = TEXTURE_SLOTS.filter(
    slot =>
      slot === 'map' ||
      (slot === 'emissiveMap' && reads.emission) ||
      ((slot === 'normalMap' || slot === 'aoMap') && reads.lit) ||
      ((slot === 'roughnessMap' || slot === 'metalnessMap') && reads.metalRough),
  )
  return reads.physical ? [...own, ...PHYSICAL_SLOTS] : own
}

function mapsOf(desc: MaterialDesc, kind: MaterialKind): MaterialRecipe['maps'] {
  return slotsOf(kind).flatMap(slot => {
    const path = desc[slot]
    return path ? [[slot, path]] : []
  })
}

const isColour = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)

/**
 * Whether a field is written into the material a mesh already wears: a number or a colour, its
 * matter aside. Measured in the editor's world, such a write keeps the mesh drawn, where a new
 * material, or a switch written in place (`transparent`, `side`, `flatShading`), hides it for
 * three to ten frames while the engine seats it again (ADS mutates its material for the same
 * reason: a new one costs a shader).
 */
export const writtenInPlace = (field: string, value: unknown): boolean =>
  !MATTER.includes(field) && (typeof value === 'number' || isColour(value))

/** Fields whose zero (or black) turns a feature of the surface off: turning one on or off seats
 *  the mesh again, measured as a switch is, so it asks for a new material too. */
const FEATURES = ['transmission', 'clearcoat', 'sheen', 'alphaTest', 'subsurfaceColor']

const turnedOn = (value: unknown) =>
  (typeof value === 'number' && value > 0) || (isColour(value) && value.toLowerCase() !== '#000000')

/**
 * What only a new material changes, given its fields: the switches, the names it is made with
 * (one taken away goes back to the engine's default only so), and the features turned on. Two
 * builds of the same shape differ in numbers and colours alone, written in place.
 */
export function fieldsShape(fields: Record<string, unknown>): string {
  const switches = Object.entries(fields)
    .filter(([field, value]) => !writtenInPlace(field, value))
    .sort(([a], [b]) => a.localeCompare(b))
  const names = Object.keys(fields).sort()
  return JSON.stringify({ switches, names, on: FEATURES.filter(field => turnedOn(fields[field])) })
}

/** What a mesh actor's own material is made again for: its member, maps and `fieldsShape`, the
 *  actor's engine fields of the material (`engine`) among the fields. */
export function materialShape(
  recipe: MaterialRecipe,
  engine: Record<string, unknown> = {},
): string {
  const fields = fieldsShape({ ...recipe.parameters, ...engine })
  return JSON.stringify({ member: recipe.member, maps: recipe.maps, fields })
}

/** The fields an edit writes into the material a mesh already wears (`writtenInPlace`). */
export function inPlaceFields(
  fields: Record<string, unknown>,
): Record<string, MaterialParameterValue> {
  const written: Record<string, MaterialParameterValue> = {}
  for (const [field, value] of Object.entries(fields))
    if (writtenInPlace(field, value) && (typeof value === 'number' || typeof value === 'string'))
      written[field] = value
  return written
}
