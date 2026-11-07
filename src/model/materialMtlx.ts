import { colourFromLinearRgb, linearRgbOf } from '@shared/domain/color'
import {
  MTLX_BASE_COLOR,
  MTLX_EMISSION,
  MTLX_EMISSION_COLOR,
  MTLX_METALNESS,
  MTLX_NORMAL,
  MTLX_ROUGHNESS,
  MTLX_SRGB,
  mtlxStudioState,
  type MtlxDocument,
  type MtlxImage,
  type MtlxValue,
} from '@shared/domain/materialX'
import { readMaterialX, writeMaterialX } from '@shared/domain/materialXFile'
import { isRecord } from '@shared/guards'
import { dirname, normalizePath } from '@/vfs/types'
import type { MaterialDesc, TextureSlot } from './level'
import { DEFAULT_SURFACE, MaterialAsset, newMaterial, type MaterialFile } from './materialAsset'

/**
 * A material file on its way to and from MaterialX — AI Desktop Studio's split, unchanged
 * (`.claude/skills/rule-formats`): the standard part is what another application reads, a
 * `standard_surface` fed by `tiledimage` nodes, written by ADS's own writer (`materialXFile.ts`);
 * the editor's document rides verbatim in the studio's attribute, beside the `material` block ADS
 * reads, so the same file opens in ADS on its colour, roughness, metal and emission.
 *
 * What MaterialX does not carry — the engine kind, the shading model, the blend mode, the node
 * graph, an instance's parent and overrides — is only in that attribute.
 */

/** The editor's key in the studio attribute, beside ADS's own `material`. */
export const MTLX_EDITOR_KEY = 'trillion3d'

/** The maps the standard part carries, each into the `standard_surface` input ADS feeds. */
const INPUT_BY_SLOT: Partial<
  Record<TextureSlot, { input: string; type: string; colour: boolean }>
> = {
  map: { input: MTLX_BASE_COLOR, type: 'color3', colour: true },
  roughnessMap: { input: MTLX_ROUGHNESS, type: 'float', colour: false },
  metalnessMap: { input: MTLX_METALNESS, type: 'float', colour: false },
  normalMap: { input: MTLX_NORMAL, type: 'vector3', colour: false },
  emissiveMap: { input: MTLX_EMISSION_COLOR, type: 'color3', colour: true },
}

/** `../Images/rock.png` for `Images/rock.png` read from `Materials/`: how ADS names a picture. */
export function linkFrom(folder: string, path: string): string {
  const from = folder ? normalizePath(folder).split('/') : []
  const to = normalizePath(path).split('/')
  let shared = 0
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared++
  return [...from.slice(shared).map(() => '..'), ...to.slice(shared)].join('/')
}

/** The project path a link written in `folder` names; `null` for one that climbs out of it. */
export function pathFrom(folder: string, link: string): string | null {
  try {
    return normalizePath(folder ? `${folder}/${link}` : link)
  } catch {
    return null
  }
}

const WHITE = '#ffffff'

function imagesOf(surface: MaterialDesc, folder: string): MtlxImage[] {
  const images: MtlxImage[] = []
  for (const [slot, target] of Object.entries(INPUT_BY_SLOT)) {
    const path = surface[slot as TextureSlot] // the table's keys are texture slots
    if (!path || !target) continue
    images.push({
      input: target.input,
      type: target.type,
      file: linkFrom(folder, path),
      ...(target.colour ? { colorspace: MTLX_SRGB } : {}),
      tiling: [1, 1],
      offset: [0, 0],
      ...(slot === 'normalMap' ? { wrap: { node: 'normalmap', scale: 1 } } : {}),
      ...(slot === 'map' && surface.color.toLowerCase() !== WHITE
        ? { multiply: linearRgbOf(surface.color) }
        : {}),
    })
  }
  return images
}

function valuesOf(surface: MaterialDesc, mapped: ReadonlySet<string>): MtlxValue[] {
  const values: MtlxValue[] = []
  const uniform = (input: string, type: string, value: number | readonly number[]) => {
    if (!mapped.has(input)) values.push({ input, type, value })
  }
  uniform(MTLX_BASE_COLOR, 'color3', linearRgbOf(surface.color))
  uniform(MTLX_ROUGHNESS, 'float', surface.roughness)
  uniform(MTLX_METALNESS, 'float', surface.metalness)
  uniform(MTLX_EMISSION_COLOR, 'color3', linearRgbOf(surface.emissive ?? '#000000'))
  values.push({ input: MTLX_EMISSION, type: 'float', value: surface.emissiveIntensity ?? 1 })
  return values
}

/** ADS's own `material` block: the five values its readers fill the rest of a material from. */
const adsMaterial = (surface: MaterialDesc) => ({
  color: surface.color,
  roughness: surface.roughness,
  metalness: surface.metalness,
  emissive: surface.emissive ?? '#000000',
  emissiveIntensity: surface.emissiveIntensity ?? 1,
})

/**
 * The MaterialX document of a material asset at `path`. An instance has no surface of its own
 * until its parent is read, nor a function until it is called: their standard part is empty,
 * which any reader takes as the defaults.
 */
function mtlxOfAsset(asset: MaterialAsset, path: string): MtlxDocument {
  const folder = dirname(path)
  if (asset.type !== 'material')
    return { images: [], values: [], studio: { [MTLX_EDITOR_KEY]: asset } }
  const images = imagesOf(asset.surface, folder)
  const mapped = new Set(images.map(image => image.input))
  return {
    images,
    values: valuesOf(asset.surface, mapped),
    studio: { material: adsMaterial(asset.surface), [MTLX_EDITOR_KEY]: asset },
  }
}

const SLOT_BY_INPUT = new Map(
  Object.entries(INPUT_BY_SLOT).flatMap(([slot, target]) => (target ? [[target.input, slot]] : [])),
)

const numberIn = (value: MtlxValue | undefined): number | undefined =>
  typeof value?.value === 'number' ? value.value : undefined

const colourIn = (value: MtlxValue | undefined): string | undefined =>
  Array.isArray(value?.value) ? colourFromLinearRgb(value.value) : undefined

const colourAt = (held: Record<string, unknown>, key: string): string | undefined => {
  const value = held[key]
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : undefined
}

const unitAt = (held: Record<string, unknown>, key: string): number | undefined => {
  const value = held[key]
  return typeof value === 'number' && value >= 0 && value <= 1 ? value : undefined
}

/**
 * A material written by AI Desktop Studio or by another application, made into the editor's own:
 * ADS's `material` block where there is one, the standard part's values where not, and every map
 * the standard part points at, found from the file's own folder.
 */
function foreignMaterial(document: MtlxDocument, path: string): MaterialFile {
  const folder = dirname(path)
  const ads = mtlxStudioState(document)
  const held = isRecord(ads.material) ? ads.material : {}
  const valueOf = (input: string) => document.values.find(value => value.input === input)
  const base = document.images.find(image => image.input === MTLX_BASE_COLOR)
  const surface: Record<string, unknown> = {
    ...DEFAULT_SURFACE,
    color:
      colourAt(held, 'color') ??
      (base?.multiply ? colourFromLinearRgb(base.multiply) : undefined) ??
      colourIn(valueOf(MTLX_BASE_COLOR)) ??
      (base ? WHITE : DEFAULT_SURFACE.color),
    roughness: unitAt(held, 'roughness') ?? numberIn(valueOf(MTLX_ROUGHNESS)) ?? 0.5,
    metalness: unitAt(held, 'metalness') ?? numberIn(valueOf(MTLX_METALNESS)) ?? 0,
  }
  const emissive = colourAt(held, 'emissive') ?? colourIn(valueOf(MTLX_EMISSION_COLOR))
  if (emissive) surface.emissive = emissive
  const intensity = numberIn(valueOf(MTLX_EMISSION))
  if (intensity !== undefined && intensity >= 0) surface.emissiveIntensity = intensity
  for (const image of document.images) {
    const slot = SLOT_BY_INPUT.get(image.input)
    const at = pathFrom(folder, image.file)
    if (slot && at) surface[slot] = at
  }
  // Every key is one of `MaterialDesc`'s, checked by the parse that follows.
  return newMaterial(surface as MaterialDesc)
}

/** The asset a MaterialX document at `path` holds: the editor's own, or one rebuilt from it. */
function assetOfMtlx(document: MtlxDocument, path: string): MaterialAsset {
  const held = mtlxStudioState(document)[MTLX_EDITOR_KEY]
  if (held !== undefined) return MaterialAsset.parse(held)
  return MaterialAsset.parse(foreignMaterial(document, path))
}

/** The text of a material asset's file. */
export const materialText = (asset: MaterialAsset, path: string): string =>
  writeMaterialX(mtlxOfAsset(asset, path))

/** A `.mtlx` file's text read as a material asset, and what it holds the editor cannot write. */
export function readMaterialText(
  text: string,
  path: string,
): { asset: MaterialAsset; extra: readonly string[] } {
  const document = readMaterialX(text)
  const held = mtlxStudioState(document)[MTLX_EDITOR_KEY]
  // A file of the editor's own carries ADS's surface inputs alone: nothing of it is lost.
  const extra = held === undefined ? (document.extra ?? []) : []
  return { asset: assetOfMtlx(document, path), extra }
}

/**
 * The editor's own state a `.mtlx` file carries, as stored — what its paths are read from, with
 * no parse into an asset nor a text written back; undefined for a file from elsewhere. Throws
 * what does not read.
 */
export const materialEditorState = (text: string): unknown =>
  mtlxStudioState(readMaterialX(text))[MTLX_EDITOR_KEY]

/**
 * A file of the editor's own after a move: its state rewritten by `rewrite` (the stored paths
 * followed), its standard part written again from the folder it now stands in, so the links
 * another reader follows lead to the pictures still. `null` for a file from elsewhere, or one that
 * does not read: moved byte for byte, as everything the editor did not write.
 */
export function followMaterialText(
  text: string,
  path: string,
  rewrite: (value: unknown) => unknown,
): string | null {
  let held: unknown
  try {
    held = materialEditorState(text)
  } catch {
    return null
  }
  if (held === undefined) return null
  const next = MaterialAsset.safeParse(rewrite(held))
  return next.success ? materialText(next.data, path) : null
}
