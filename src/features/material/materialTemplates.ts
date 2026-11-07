import { z } from 'zod'
import {
  newFunction,
  newInstance,
  newMaterial,
  type MaterialAsset,
  type MaterialDomain,
  type MaterialFile,
} from '@/model/materialAsset'
import { withStarterGraph } from '@/model/materialGraphEdits'
import type { MaterialNodeTable } from '@/model/materialNodeTable'
import { familiesFrom, idsOf, mergedFamilies, type IdIn } from '@/model/templateFamily'
import { FABRICS } from './materialLibrary/fabrics'
import { GEMS, GLASSES, LIQUIDS } from './materialLibrary/glassAndLiquids'
import { GLOWING, SURFACE_EFFECTS } from './materialLibrary/glowAndEffects'
import { graphBuilder } from './materialLibrary/graphKit'
import { LIGHT_FUNCTIONS } from './materialLibrary/lightFunctions'
import { AGED_METALS, METALS } from './materialLibrary/metals'
import { MINERALS } from './materialLibrary/minerals'
import { NATURE, ORGANICS } from './materialLibrary/organics'
import { CAR_PAINTS, PAINTS, PLASTICS } from './materialLibrary/paints'
import { SCREEN_EFFECTS } from './materialLibrary/screenEffects'
import { STYLIZED } from './materialLibrary/stylized'
import { lit, metal, seeThrough } from './materialLibrary/surfaces'
import { VOLUMES } from './materialLibrary/volumes'
import { WOODS } from './materialLibrary/woods'

/**
 * The image so far, partly greyed and tinted: a first post-process material, its amount
 * and tint two parameters an instance changes.
 */
function postProcess(table: MaterialNodeTable): MaterialFile {
  const { place, wire, out, file } = graphBuilder(table, 'postProcess')
  const scene = place('sceneTexture', 40, 40, { id: 'postProcessInput0' })
  const grey = place('desaturation', 280, 140)
  const tint = place('vectorParameter', 280, 260, { name: 'Tint', value: [1, 0.85, 0.7, 1] })
  const tinted = place('multiply', 520, 160)
  const amount = place('scalarParameter', 520, 300, { name: 'Amount', value: 0.6 })
  const mixed = place('lerp', 760, 60)
  wire(scene, grey, 'input')
  wire(grey, tinted, 'a')
  wire(tint, tinted, 'b')
  wire(scene, mixed, 'a')
  wire(tinted, mixed, 'b')
  wire(amount, mixed, 'alpha')
  out(mixed, 'emissive')
  return file()
}

/**
 * A mist that fills the box of the mesh wearing it: its colour and its density parameters, drawn
 * into the fog's volume.
 */
function volume(table: MaterialNodeTable): MaterialFile {
  const { place, wire, out, file } = graphBuilder(table, 'volume')
  const albedo = place('vectorParameter', 40, 40, { name: 'Albedo', value: [0.85, 0.9, 1, 1] })
  const density = place('scalarParameter', 40, 200, { name: 'Density', value: 0.5 })
  const white = place('constant', 40, 300, { value: [1, 1, 1] })
  const extinction = place('multiply', 280, 220)
  wire(density, extinction, 'a')
  wire(white, extinction, 'b')
  out(albedo, 'baseColor')
  out(extinction, 'subsurfaceColor')
  return file()
}

/**
 * A light function of moving stripes: the first coordinate panned, read through a sine into 0..1
 * and tinted by a colour parameter — what a light shines through, its parameters an instance's.
 */
function lightFunction(table: MaterialNodeTable): MaterialFile {
  const { place, wire, out, file } = graphBuilder(table, 'lightFunction')
  const uv = place('texCoord', 40, 40, { uTiling: 4, vTiling: 4 })
  const pan = place('panner', 240, 40, { speedX: 0.25 })
  const u = place('componentMask', 440, 40, { r: true })
  const wave = place('sine', 640, 40)
  const half = place('multiply', 840, 40, { constB: 0.5 })
  const lifted = place('add', 1040, 40, { constB: 0.5 })
  const tint = place('vectorParameter', 840, 220, { name: 'Color', value: [1, 0.85, 0.6, 1] })
  const lit = place('multiply', 1240, 120)
  wire(uv, pan, 'coordinate')
  wire(pan, u, 'input')
  wire(u, wave, 'input')
  wire(wave, half, 'a')
  wire(half, lifted, 'a')
  wire(tint, lit, 'a')
  wire(lifted, lit, 'b')
  out(lit, 'emissive')
  return file()
}

/**
 * What a new material opens on in the « Nouveau… » window, before the library: the looks a first
 * scene asks for (a plain lit surface, a metal, a glass, a glow), a three-parameter starting graph
 * ready for instances, a light function, a post-process, a volume, a material function and an
 * instance, which names `parent` (empty for one to pick).
 */
const ESSENTIALS = {
  default: () => newMaterial(),
  metal: metal('#d6b98c', 0.25),
  glass: seeThrough('#ffffff', 0.05, 1.5),
  emissive: lit('#1f1f1f', 0.6, { emissive: '#ff8a3d', emissiveIntensity: 3 }),
  graph: (table: MaterialNodeTable) => withStarterGraph(newMaterial(), table),
  lightFunction,
  postProcess,
  volume,
  function: () => newFunction(),
  instance: (_: MaterialNodeTable, parent: string) => newInstance(parent),
}

/** Every template by family: tables of plain surfaces and small graph functions. */
const FAMILIES = {
  essentials: ESSENTIALS,
  metals: METALS,
  agedMetals: AGED_METALS,
  paints: PAINTS,
  plastics: PLASTICS,
  carPaints: CAR_PAINTS,
  minerals: MINERALS,
  woods: WOODS,
  organics: ORGANICS,
  nature: NATURE,
  fabrics: FABRICS,
  glasses: GLASSES,
  gems: GEMS,
  liquids: LIQUIDS,
  glowing: GLOWING,
  surfaceEffects: SURFACE_EFFECTS,
  stylized: STYLIZED,
  screenEffects: SCREEN_EFFECTS,
  lightFunctions: LIGHT_FUNCTIONS,
  volumes: VOLUMES,
}

const TEMPLATES = mergedFamilies(FAMILIES)

export type MaterialTemplate = IdIn<typeof FAMILIES>
export const MATERIAL_TEMPLATES = idsOf(TEMPLATES)
export const MaterialTemplate = z.enum(MATERIAL_TEMPLATES)

/** The templates as the library browses them; the first family is the window's own row. */
export const MATERIAL_FAMILIES = familiesFrom(FAMILIES)

/**
 * The domain a template opens in, with no graph to build: `null` for a function or an instance,
 * which have none until they are called or given a parent. Pinned against the built assets in
 * `materialLibrary.test.ts`.
 */
export function templateDomain(template: MaterialTemplate): MaterialDomain | null {
  if (template === 'function' || template === 'instance') return null
  if (template === 'postProcess' || Object.hasOwn(SCREEN_EFFECTS, template)) return 'postProcess'
  if (template === 'lightFunction' || Object.hasOwn(LIGHT_FUNCTIONS, template))
    return 'lightFunction'
  if (template === 'volume' || Object.hasOwn(VOLUMES, template)) return 'volume'
  return 'surface'
}

/** The asset a template starts from; an instance names `parent` (empty for one to pick). */
export const templateAsset = (
  template: MaterialTemplate,
  table: MaterialNodeTable,
  parent = '',
): MaterialAsset => TEMPLATES[template](table, parent)
