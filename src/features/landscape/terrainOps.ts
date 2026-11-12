import { DEG } from '@shared/vec3'
import { newId, uniqueName } from '@/model/factory'
import type { Level } from '@/model/level'
import type {
  GroundMaterialChannel,
  ReliefLayer,
  ReliefSculpt,
  ScatterLayer,
  TerrainEditLayer,
} from '@/model/world'
import { infosOf } from '@/model/landscape'
import { reserveSplineEdit, splineEditOf, splinesOn } from '@/model/landscapeEdits'
import { paintedTerrainUnder } from './groundMaterials'
import { paintLayersFor, softnessReader } from '@/runtime/groundLayers'
import {
  addTerrainEdit,
  addWorldLayer,
  editOf,
  layersOf,
  paintScatterMask,
  paintTerrainEditMask,
  paintedWeightsOf,
  patchScatter,
  patchTerrain,
  refuseLockedSculpt,
  replaceTerrainEditSculpt,
  scatterOf,
  sculptRefusal,
  sculptRelief,
  terrainOf,
} from '@/model/worldEdits'
import {
  emptyGroundWeights,
  groundDabRect,
  paintGroundChannelDisk,
  paintGroundDisk,
  paintWeightAt,
  type GroundPaint,
} from '@/shared/domain/groundPaint'
import { scatterMaskFromGroundPaint } from '@/shared/domain/groundPaintMask'
import { flatHeightmap, type HeightmapSamples } from '@/shared/domain/heightmap'
import {
  applyReliefSculpt,
  changedChunks,
  sameExtent,
  sampleOfWorldY,
  texelStep,
  type ReliefExtent,
} from '@/shared/domain/relief'
import { generateRelief, type ReliefNoise } from '@/shared/domain/reliefNoise'
import { sculptEditOf } from '@/shared/domain/reliefStroke'
import type { XZ } from '@/engine/brushStroke'
import { SCATTER_MASK_TEXELS } from '@/shared/domain/scatter'
import {
  DEFAULT_EDIT_NAME,
  groundMaterialChannelOffset,
  reliefLayer,
  terrainEditLayer,
} from '@/shared/domain/world'
import { clamp } from '@/shared/numeric'
import { editLevel, requireLevel } from '@/stores/level'
import { projectFs } from '@/stores/project'
import { currentTerrainView } from '@/engine/terrainViewRegistry'
import { dirname } from '@/vfs/types'
import {
  componentLayout,
  componentRefusal,
  DEFAULT_COMPONENTS,
  FLAT_ELEVATION,
  MOST_SAMPLES,
} from './landscapeComponents'
import type { FalloffShape } from './brushFalloff'
import { brushImage, type BrushMask } from './brushMask'
import {
  gizmoOn,
  heldRegion,
  regionFor,
  regionHolds,
  regionReader,
  touchRegion,
  useRegionStore,
  type PasteGizmo,
} from './region'
import { groundModeDab, type GroundDabMode } from './groundBrush'
import { createMaskField, createSculptField, type SculptField } from './sculptField'
import { splineDabs, splineOn, type SplineNode } from './sculptSpline'
import {
  mirrorMiddle,
  sculptSettingsOf,
  useSculptSettings,
  type MirrorOperation,
  type SculptSettings,
  type SculptStrokeTool,
} from './sculptSettings'
import {
  clayDab,
  detailSmoothDab,
  eraseDab,
  erosionDab,
  flattenDab,
  flattenGoalAt,
  hydroDab,
  mirrorOn,
  copyOf,
  noiseDab,
  paintMaskDab,
  pasteOn,
  raiseDab,
  rampOn,
  regionDab,
  smoothDab,
  type Dab,
} from './sculptTools'
import {
  editorTerrainFiles,
  terrainFolder,
  reserveGroundWeights,
  writeHeightmap,
} from './terrainProject'
import { making } from '@/project/documentPaths'

/**
 * What the Landscape mode does to a level, written once for the panel, the viewport's brush and
 * every agent (`actions.ts`). The math is AI Desktop Studio's (`shared/domain/relief*`,
 * `groundPaint`, `scatter*`); this file reads the open level, runs it, and commits the result as
 * one undo step per gesture.
 */

/** The terrain and its decoded heightmap, read from the project on first use. */
async function terrainSource(
  terrainId: string,
): Promise<{ terrain: ReliefLayer; samples: HeightmapSamples }> {
  const terrain = terrainOf(requireLevel(), terrainId)
  const samples = await editorTerrainFiles.loadHeightmap(terrain.heightmap.assetId)
  return { terrain, samples }
}

// --- Creating and generating ---------------------------------------------------------------

type NewTerrain = {
  name?: string
  /** Min corner; absent, the terrain is centred on the world origin. */
  origin?: { x: number; z: number }
  size?: { x: number; z: number }
  /** Samples per side, 2 to `MOST_SAMPLES`. */
  resolution?: number
  elevation?: { min: number; max: number }
  /** Quads per component side; without `components`, `resolution` must hold whole ones. */
  grain?: number
  /** Components per side, with `grain` and `quad`, set the size and the samples. */
  components?: { x: number; z: number }
  /** Metres between two samples, with `components`. */
  quad?: number
  /** Hills from noise; absent, a flat ground at the elevation's minimum. */
  noise?: ReliefNoise
  /** An imported heightmap: its samples set the resolution, `quad` (1 m by default) the size. */
  samples?: HeightmapSamples
}

const DEFAULT_TERRAIN = {
  ...componentLayout(DEFAULT_COMPONENTS),
  generatedElevation: { min: 0, max: 16 },
}

export async function createTerrain(input: NewTerrain): Promise<ReliefLayer> {
  const id = newId('terrain')
  const grid = input.components
    ? componentLayout({
        grain: input.grain ?? DEFAULT_COMPONENTS.grain,
        components: input.components,
        quad: input.quad ?? DEFAULT_COMPONENTS.quad,
      })
    : null
  const imported = input.samples
  const spacing = input.quad ?? 1
  const size =
    grid?.size ??
    input.size ??
    (imported
      ? { x: (imported.width - 1) * spacing, z: (imported.height - 1) * spacing }
      : DEFAULT_TERRAIN.size)
  const resolution = clamp(
    Math.round(input.resolution ?? DEFAULT_TERRAIN.samples.x),
    2,
    MOST_SAMPLES,
  )
  // A grain named with the resolution is the components' size, as with `components`: whole ones.
  const width = imported?.width ?? grid?.samples.x ?? resolution
  const depth = imported?.height ?? grid?.samples.z ?? resolution
  const refusal =
    !grid && input.grain
      ? (componentRefusal(width, input.grain) ?? componentRefusal(depth, input.grain))
      : null
  if (refusal) throw new Error(refusal)
  const elevation =
    input.elevation ?? (input.noise ? DEFAULT_TERRAIN.generatedElevation : FLAT_ELEVATION)
  const samples =
    imported ??
    (input.noise ? noiseSamples(width, depth, size, input.noise) : flatHeightmap(width, depth))
  const taken = layersOf(requireLevel()).map(layer => layer.name)
  const name = input.name ?? uniqueName('Landscape', taken)
  // Laid in the project of the scene it was named in, never in another opened meanwhile.
  const folder = await terrainFolder(name, projectFs())
  const heightmap = await making(folder, () => writeHeightmap(folder, samples))
  const layer = reliefLayer(
    { assetId: heightmap },
    {
      id,
      name,
      origin: input.origin ?? { x: -size.x / 2, z: -size.z / 2 },
      size,
      elevation,
      ...(input.grain ? { grain: input.grain } : {}),
      edits: [terrainEditLayer({ id: newId('edit'), name: DEFAULT_EDIT_NAME })],
    },
  )
  editLevel(`terrain:add:${id}`, level => addWorldLayer(level, layer))
  return layer
}

/**
 * Refuses components of `grain` quads the terrain's samples are no whole number of, or that would
 * cut anew the sculpt and the painted masks its edit layers store by the components they have.
 */
export async function checkGrain(terrainId: string, grain: number): Promise<void> {
  const { terrain, samples } = await terrainSource(terrainId)
  if (grain === terrain.grain) return
  const refusal = componentRefusal(samples.width, grain) ?? componentRefusal(samples.height, grain)
  if (refusal) throw new Error(refusal)
  refuseShear(terrain, 'A new grain')
}

/**
 * Refuses `change` to another grid while an edit layer stores sculpt or a painted mask by
 * component: those chunks would land on other samples.
 */
export function refuseShear(terrain: ReliefLayer, change: string): void {
  const stored = terrain.edits.some(
    edit =>
      (edit.sculpt?.chunks.length ?? 0) > 0 ||
      (edit.mask?.kind === 'painted' && edit.mask.weights.chunks.length > 0),
  )
  if (stored)
    throw new Error(`${change} would shear the sculpted or painted edit layers; clear them first`)
}

/** A new base heightmap from noise; the edit layers stay, laid over the new ground. */
export async function generateTerrain(
  terrainId: string,
  noise: ReliefNoise,
  options: { resolution?: number; elevation?: { min: number; max: number } } = {},
): Promise<ReliefLayer> {
  const { terrain, samples: held } = await terrainSource(terrainId)
  refuseLockedSculpt(terrain)
  const resolution = options.resolution
    ? clamp(Math.round(options.resolution), 2, MOST_SAMPLES)
    : null
  const width = resolution ?? held.width
  const height = resolution ?? held.height
  if (width !== held.width || height !== held.height) refuseShear(terrain, 'A new resolution')
  const samples = noiseSamples(width, height, terrain.size, noise)
  const path = await writeHeightmap(dirname(terrain.heightmap.assetId), samples)
  const next = editLevel(`terrain:${terrainId}:generate:${path}`, level =>
    patchTerrain(level, terrainId, {
      heightmap: { assetId: path },
      ...(options.elevation ? { elevation: options.elevation } : {}),
    }),
  )
  return terrainOf(next, terrainId)
}

function noiseSamples(
  width: number,
  height: number,
  size: { x: number; z: number },
  noise: ReliefNoise,
): HeightmapSamples {
  return { width, height, values: generateRelief({ width, height }, size, noise) }
}

// --- Sculpting ------------------------------------------------------------------------------

export type SculptStroke = {
  tool: SculptStrokeTool
  /** World (x, z) dab centres, already spaced (`dabsOf`). */
  dabs: readonly XZ[]
  radius: number
  /** One dab's strength (the panel's Intensity, times the pen's pressure), 0 to 1. */
  amount: number
  /** The part of the radius the brush fades over: 0 = hard edge, 1 = from the centre. */
  falloff: number
  /** Flatten: the world Y to level to; absent, the height under `from`. */
  target?: number
  /** Where the stroke began: a flatten levels to the height found there. */
  from?: XZ
  /** The sculpt tools' settings; absent, the session's (`useSculptSettings`). */
  settings?: SculptSettings
}

type StrokeResult = { terrainId: string; editId: string; dabs: number; chunks: number }

/** The edit a stroke writes into: the one named, or the first enabled unlocked one. */
export function strokeEdit(
  level: Level,
  terrainId: string,
  editId?: string | null,
): TerrainEditLayer {
  const terrain = terrainOf(level, terrainId)
  if (editId) {
    const edit = editOf(terrain, editId)
    const refusal = sculptRefusal(terrain, edit)
    if (refusal) throw new Error(refusal)
    return edit
  }
  const armed = sculptEditOf(layersOf(level), { terrainId, editId: null })
  if (!armed) {
    refuseLockedSculpt(terrain)
    throw new Error(
      `Terrain ${terrain.name} has no enabled, unlocked edit layer; add one with terrain.addEdit`,
    )
  }
  return editOf(terrain, armed.editId)
}

/**
 * The field the last strokes worked in, kept while nothing but they changed what it read: the
 * armed edit's deltas stay decoded from one stroke to the next, as long as the level still holds
 * what the last commit wrote.
 */
let held: {
  key: string
  samples: HeightmapSamples
  terrain: ReliefLayer
  stored: ReliefSculpt | undefined
  field: SculptField
} | null = null

type FieldTarget = 'sculpt' | 'mask'

const storedOf = (edit: TerrainEditLayer, target: FieldTarget) =>
  target === 'mask' ? paintedWeightsOf(edit.mask) : edit.sculpt

function fieldFor(
  terrain: ReliefLayer,
  edit: TerrainEditLayer,
  samples: HeightmapSamples,
  target: FieldTarget,
): SculptField {
  const stored = storedOf(edit, target)
  const key = `${terrain.id}:${edit.id}:${target}`
  if (
    held?.key === key &&
    held.samples === samples &&
    held.stored === stored &&
    sameGround(held.terrain, terrain, edit.id, target)
  )
    return held.field
  const field =
    target === 'mask'
      ? createMaskField({ samples, extent: terrain, grain: terrain.grain, weights: stored })
      : createSculptField({
          samples,
          extent: terrain,
          grain: terrain.grain,
          others: terrain.edits.filter(one => one.id !== edit.id),
          armed: edit,
        })
  held = { key, samples, terrain, stored, field }
  return field
}

/** Whether all a field reads, but the armed edit's own deltas, is what it was built on. */
function sameGround(
  before: ReliefLayer,
  after: ReliefLayer,
  editId: string,
  target: FieldTarget,
): boolean {
  if (before === after) return true
  if (
    before.grain !== after.grain ||
    !sameExtent(before, after) ||
    before.edits.length !== after.edits.length
  )
    return false
  return before.edits.every((edit, at) => {
    const other = after.edits[at]
    if (!other || other.id !== edit.id) return false
    if (edit.id !== editId) return edit === other
    // The armed edit's mask is what a mask stroke writes; a sculpt stroke reads it.
    return edit.alpha === other.alpha && (target === 'mask' || edit.mask === other.mask)
  })
}

/** Writes the chunks the dabs dirtied into the level, as one step of `gesture`. */
function commit(
  field: SculptField,
  terrainId: string,
  editId: string,
  target: FieldTarget,
  gesture: string,
): number {
  const chunks = field.deltas.take()
  if (chunks.length === 0) return 0
  try {
    const next = editLevel(gesture, current =>
      target === 'mask'
        ? paintTerrainEditMask(current, terrainId, editId, chunks)
        : sculptRelief(current, terrainId, editId, chunks),
    )
    const terrain = terrainOf(next, terrainId)
    if (held?.field === field) {
      held.terrain = terrain
      held.stored = storedOf(editOf(terrain, editId), target)
    }
    return chunks.length
  } catch (error) {
    // Refused: the field holds deltas the level does not, so the next stroke starts afresh.
    held = null
    throw error
  }
}

/**
 * Runs dabs on an edit layer and commits the chunks they dirtied. `gesture` merges the calls of
 * one drag into one undo step.
 */
export async function sculptTerrain(
  terrainId: string,
  editId: string | null | undefined,
  stroke: SculptStroke,
  gesture: string,
): Promise<StrokeResult> {
  const { samples } = await terrainSource(terrainId)
  const preset = stroke.settings ?? sculptSettingsOf(useSculptSettings.getState())
  const mask = await maskOf(preset)
  const softness =
    stroke.tool === 'erosion' && preset.erosionUseLayerHardness
      ? await softnessOf(terrainId)
      : undefined
  const level = requireLevel()
  const terrain = terrainOf(level, terrainId)
  const edit = strokeEdit(level, terrainId, editId)
  const target: FieldTarget =
    stroke.tool === 'paint' || stroke.tool === 'unpaint' ? 'mask' : 'sculpt'
  if (target === 'mask' && edit.mask && edit.mask.kind !== 'painted')
    throw new Error(`Edit layer ${edit.name} has a ${edit.mask.kind} mask; set a painted one first`)
  const worldTarget = stroke.target ?? (preset.flattenUseTarget ? preset.flattenTarget : undefined)
  const settings = { ...preset, flattenUseTarget: worldTarget !== undefined }
  const field = fieldFor(terrain, edit, samples, target)
  if (stroke.tool === 'region' || stroke.tool === 'unregion')
    return paintRegion(field, terrainId, edit.id, stroke, settings.falloffShape, mask)
  field.region =
    settings.useRegion && target === 'sculpt'
      ? regionReader(terrainId, samples.width, samples.height, settings.negativeRegion)
      : null
  const start = stroke.from ?? stroke.dabs[0]
  const strokeGoal =
    stroke.tool !== 'flatten'
      ? undefined
      : worldTarget !== undefined
        ? { target: sampleOfWorldY(worldTarget, terrain.elevation) }
        : start
          ? flattenGoalAt(field, start[0], start[1])
          : { target: 0 }
  const runDab = (x: number, z: number): void => {
    const dab = dabAt(stroke, settings.falloffShape, x, z, mask, gesture)
    switch (stroke.tool) {
      case 'raise':
      case 'lower': {
        const sign = stroke.tool === 'raise' ? 1 : -1
        if (settings.clay) clayDab(field, dab, sign)
        else raiseDab(field, dab, sign)
        break
      }
      case 'smooth':
        if (settings.smoothDetail) detailSmoothDab(field, dab, settings.smoothDetailScale)
        else smoothDab(field, dab, settings.smoothKernel)
        break
      case 'flatten': {
        const perDab = settings.flattenPickPerDab && worldTarget === undefined
        flattenDab(
          field,
          dab,
          perDab ? flattenGoalAt(field, x, z) : (strokeGoal ?? { target: 0 }),
          settings,
        )
        break
      }
      case 'paint':
      case 'unpaint':
        paintMaskDab(field, dab, stroke.tool === 'unpaint')
        break
      case 'erase':
        eraseDab(field, dab)
        break
      case 'noise':
        noiseDab(field, dab, settings)
        break
      case 'erosion':
        erosionDab(field, dab, settings, softness)
        break
      case 'hydro':
        hydroDab(field, dab, settings)
        break
      case 'region':
      case 'unregion':
        break
    }
  }
  try {
    for (const [x, z] of stroke.dabs) runDab(x, z)
  } catch (error) {
    // Half a stroke lies in the field and not in the level: the next one starts afresh.
    held = null
    throw error
  }
  const chunks = commit(field, terrainId, edit.id, target, gesture)
  return { terrainId, editId: edit.id, dabs: stroke.dabs.length, chunks }
}

/**
 * The Région brush: paints the session's region on this terrain, never the level, and tints it
 * over the terrain. No undo step: the region is no part of the map.
 */
function paintRegion(
  field: SculptField,
  terrainId: string,
  editId: string,
  stroke: SculptStroke,
  shape: SculptSettings['falloffShape'],
  mask: BrushMask | undefined,
): StrokeResult {
  const region = regionFor(terrainId, field.samples.width, field.samples.height)
  for (const [x, z] of stroke.dabs)
    regionDab(field, dabAt(stroke, shape, x, z, mask), stroke.tool === 'unregion', region.weights)
  touchRegion()
  currentTerrainView()?.layers.terrain.retint(terrainId)
  return { terrainId, editId, dabs: stroke.dabs.length, chunks: 0 }
}

/** Copy region: the relief under the region of `terrainId`, kept for a paste. */
export async function copyRegion(terrainId: string) {
  const { samples } = await terrainSource(terrainId)
  const terrain = terrainOf(requireLevel(), terrainId)
  const region = heldRegion(terrainId, samples.width, samples.height)
  if (!region || !regionHolds(region))
    throw new Error(`Terrain ${terrain.name} has no region to copy: paint one with the Region tool`)
  const field = createSculptField({
    samples,
    extent: terrain,
    grain: terrain.grain,
    others: terrain.edits,
    armed: { alpha: 0 },
  })
  const clip = copyOf(field, region.weights)
  const gizmo = clip ? gizmoOn(clip) : null
  useRegionStore.setState({ clip, gizmo })
  return { terrainId, samples: clip ? { x: clip.width, z: clip.height } : null, gizmo }
}

/**
 * Paste: the copied relief laid where the gizmo stands, turned and stretched as it is,
 * into the edit layer, one undo step.
 */
export async function pasteTerrain(
  terrainId: string,
  editId: string | null | undefined,
  gizmo: PasteGizmo,
  mode: SculptSettings['pasteMode'],
) {
  const clip = useRegionStore.getState().clip
  if (!clip) throw new Error('Nothing is copied: paint a region, then copy it')
  return sculptOnce(terrainId, editId, 'paste', field => {
    field.region = null
    return { gizmo, samples: pasteOn(field, clip, gizmo, mode) }
  })
}

/**
 * A sculpt made at once rather than dab by dab (paste, ramp, mirror): the armed edit's field,
 * what `run` moves in it, then that written into the level as one undo step.
 */
async function sculptOnce<T extends object>(
  terrainId: string,
  editId: string | null | undefined,
  verb: string,
  run: (field: SculptField, terrain: ReliefLayer) => T,
): Promise<{ terrainId: string; editId: string } & T & { chunks: number }> {
  const { samples } = await terrainSource(terrainId)
  const level = requireLevel()
  const terrain = terrainOf(level, terrainId)
  const edit = strokeEdit(level, terrainId, editId)
  const field = fieldFor(terrain, edit, samples, 'sculpt')
  const done = run(field, terrain)
  const gesture = `terrain:${terrainId}:${verb}:${newId('stroke')}`
  const chunks = commit(field, terrainId, edit.id, 'sculpt', gesture)
  return { terrainId, editId: edit.id, ...done, chunks }
}

/**
 * Layer hardness: how much each sample of the terrain gives to the Erosion tool,
 * from its paint layers' weights and their Layer Infos' hardness.
 */
async function softnessOf(terrainId: string): Promise<(sx: number, sz: number) => number> {
  const terrain = terrainOf(requireLevel(), terrainId)
  const samples = await editorTerrainFiles.loadHeightmap(terrain.heightmap.assetId)
  const paint = terrain.groundWeights
    ? await editorTerrainFiles.loadGroundPaint(terrain.groundWeights.assetId)
    : null
  const infos = infosOf(requireLevel())
  const step = texelStep(terrain.size, samples)
  const softness = softnessReader(terrain, paint, infos)
  return (sx, sz) => softness(terrain.origin.x + sx * step.x, terrain.origin.z + sz * step.z)
}

/** The image of an alpha or pattern brush, read once; the circle needs none. */
async function maskOf(settings: SculptSettings): Promise<BrushMask | undefined> {
  if (settings.brushKind === 'circle') return undefined
  if (settings.brushKind === 'component') return { kind: 'component', size: settings.componentSize }
  if (!settings.brushImage)
    throw new Error(
      `The ${settings.brushKind} brush needs an image: set brushImage to a PNG of the project`,
    )
  const image = await brushImage(settings.brushImage, settings.brushChannel)
  const rotation = settings.brushRotation * DEG
  return settings.brushKind === 'alpha'
    ? { kind: 'alpha', image, autoRotate: settings.brushAutoRotate, rotation }
    : {
        kind: 'pattern',
        image,
        rotation,
        scale: settings.brushScale,
        pan: { u: settings.brushPanU, v: settings.brushPanV },
      }
}

/** Where the last dab of a stroke lay, for an alpha brush that turns with the stroke's heading. */
let lastDab: { gesture: string; x: number; z: number; angle: number } | null = null

/**
 * A dab of `stroke` at (x, z), with the brush's `mask`; a stroke's `gesture` turns an alpha brush
 * along the way the stroke heads.
 */
function dabAt(
  stroke: Pick<SculptStroke, 'radius' | 'amount' | 'falloff'>,
  shape: FalloffShape,
  x: number,
  z: number,
  mask: BrushMask | undefined,
  gesture?: string,
): Dab {
  const { radius, amount, falloff } = stroke
  const turned = mask && gesture !== undefined ? { angle: headingOf(gesture, x, z, mask) } : {}
  return { x, z, radius, amount, falloff, shape, ...(mask ? { mask, ...turned } : {}) }
}

/** The alpha brush's angle at a dab: its rotation, or the heading from the stroke's last dab. */
function headingOf(gesture: string, x: number, z: number, mask: BrushMask): number {
  if (mask.kind !== 'alpha') return 0
  if (!mask.autoRotate) return mask.rotation
  const before = lastDab?.gesture === gesture ? lastDab : null
  const moved = before && Math.hypot(x - before.x, z - before.z) > 1e-6
  const angle = before && moved ? Math.atan2(z - before.z, x - before.x) : (before?.angle ?? 0)
  lastDab = { gesture, x, z, angle }
  return angle
}

/** One end of a ramp: world (x, z), and its height, or the terrain's there when none is given. */
type RampPoint = { x: number; z: number; y?: number }

/** Ramp: a slope laid from one end to the other into the armed edit layer, one undo step. */
export async function rampTerrain(
  terrainId: string,
  editId: string | null | undefined,
  ends: { from: RampPoint; to: RampPoint },
  shape: { width: number; sideFalloff: number },
) {
  return sculptOnce(terrainId, editId, 'ramp', field => {
    const ground = (end: RampPoint) => ({
      x: end.x,
      z: end.z,
      y: end.y ?? flattenGoalAt(field, end.x, end.z).plane?.y0 ?? 0,
    })
    const from = ground(ends.from)
    const to = ground(ends.to)
    return { from, to, samples: rampOn(field, from, to, shape.width, shape.sideFalloff) }
  })
}

/**
 * « Apply splines to the terrain »: every spline saved on the terrain drawn again, in order,
 * into the edit layer reserved for them — `editId`, else the one reserved, else a new « Splines »
 * layer — whose sculpt is wiped first, so a point moved since leaves no old road behind. Their
 * paint layers are painted along them. One undo step.
 */
export async function applySplines(terrainId: string, editId?: string | null) {
  const { samples } = await terrainSource(terrainId)
  const gesture = `terrain:${terrainId}:splines:${newId('stroke')}`
  const before = requireLevel()
  const terrain = terrainOf(before, terrainId)
  refuseLockedSculpt(terrain)
  const reserved = splineEditOf(before, terrainId)
  const kept = editId ?? (terrain.edits.some(one => one.id === reserved) ? reserved : null)
  const keptRefusal = kept ? sculptRefusal(terrain, editOf(terrain, kept)) : null
  if (keptRefusal) throw new Error(keptRefusal)
  const target = kept ?? newId('edit')
  editLevel(gesture, current => {
    const reserving = reserveSplineEdit(current, terrainId, target)
    return kept
      ? reserving
      : addTerrainEdit(
          reserving,
          terrainId,
          terrainEditLayer({ id: target, name: SPLINE_EDIT_NAME }),
        )
  })
  const level = requireLevel()
  const held = terrainOf(level, terrainId)
  const edit = editOf(held, target)
  const field = createSculptField({
    samples,
    extent: held,
    grain: held.grain,
    others: held.edits.filter(one => one.id !== target),
    armed: { alpha: edit.alpha, ...(edit.mask ? { mask: edit.mask } : {}) },
  })
  const splines = splinesOn(level, terrainId).filter(spline => spline.points.length >= 2)
  let moved = 0
  for (const spline of splines) moved += splineOn(field, spline.points, spline)
  const chunks = field.deltas.take()
  editLevel(gesture, current => replaceTerrainEditSculpt(current, terrainId, target, chunks))
  const painted = splines.flatMap(spline =>
    spline.paint ? [{ points: spline.points, paint: spline.paint }] : [],
  )
  const groundWeights = painted.length ? await paintAlong(terrainId, painted, gesture) : null
  return {
    terrainId,
    editId: target,
    splines: splines.length,
    samples: moved,
    chunks: chunks.length,
    groundWeights,
  }
}

/** The name of the edit layer `applySplines` makes when the terrain has none reserved. */
export const SPLINE_EDIT_NAME = 'Splines'

/** Paints each road's layer along it, as wide as it is at each point, inside `gesture`. */
async function paintAlong(
  terrainId: string,
  roads: readonly { points: readonly SplineNode[]; paint: GroundMaterialChannel }[],
  gesture: string,
): Promise<string | null> {
  const session = startGroundStroke(terrainId)
  const settings = sculptSettingsOf(useSculptSettings.getState())
  for (const road of roads) {
    const narrowest = Math.min(...road.points.map(point => point.width / 2 + point.sideFalloff))
    const dabs = splineDabs(road.points, Math.max(narrowest / 4, 0.25))
    await session.dab({
      channel: road.paint,
      dabs: dabs.map(dab => [dab.x, dab.z]),
      sizes: dabs.map(dab => {
        const radius = dab.half + dab.side
        return { radius, falloff: radius > 0 ? dab.side / radius : 0 }
      }),
      amount: 1,
      settings: { ...settings, groundMode: 'paint' },
    })
  }
  return session.end(gesture)
}

/** Mirror: one half of the terrain copied onto the other, one undo step. */
export async function mirrorTerrain(
  terrainId: string,
  editId: string | null | undefined,
  mirror: { operation: MirrorOperation; point: number | null; smoothing: number },
) {
  return sculptOnce(terrainId, editId, 'mirror', (field, terrain) => {
    const line = mirror.point ?? mirrorMiddle(terrain, mirror.operation)
    return { line, samples: mirrorOn(field, mirror.operation, line, mirror.smoothing) }
  })
}

// --- Ground paint ---------------------------------------------------------------------------

type DabSize = { radius: number; falloff: number }

type GroundStroke = {
  channel: GroundMaterialChannel
  /** Dab centres, already spaced (`dabsOf`). */
  dabs: readonly XZ[]
  amount: number
  /** The ground brush with Shift: the channel's weight is taken away instead of laid down. */
  erase?: boolean
  /** The ground mode and target value; absent, the session's (`useSculptSettings`). */
  settings?: SculptSettings
} & (
  | DabSize
  /** Each dab's own radius and falloff: a road as wide as it is there. */
  | { sizes: readonly DabSize[] }
)

/** What a dab of Smooth, Flatten or Noise does on the weights; null for the paint itself. */
function groundDabMode(settings: SculptSettings, level: number | null): GroundDabMode | null {
  switch (settings.groundMode) {
    case 'smooth':
      return { kind: 'smooth', kernel: settings.smoothKernel }
    case 'flatten':
      return level === null ? null : { kind: 'flatten', target: level }
    case 'noise':
      return { kind: 'noise', mode: settings.noiseMode, scale: settings.noiseScale }
    default:
      return null
  }
}

/**
 * What the ground strokes of a terrain of a level share while any is under way: the one latest
 * picture every stroke paints on and the next one starts from, so none depends on a save and two
 * at once drop nothing of each other. A stroke's end changes the document at once — the new file's
 * path reserved and its picture kept decoded under it, the file written after —, so an undo and the
 * stale check see one order. `paths` are the weights files the document may hold while the picture
 * stands for it: the current one, which the last end reserved. Any other (an undo, an agent's edit)
 * and it is stale. `open` counts the strokes that may still dab.
 */
type GroundSlot = { paint: GroundPaint | null; paths: Set<string | null>; open: number }
const groundSlots = new Map<string, GroundSlot>()

/** What the document holds of the terrain's weights now: its path, or null. */
const weightsPathOf = (level: Level, terrainId: string): string | null =>
  terrainOf(level, terrainId).groundWeights?.assetId ?? null

/** The slot of a terrain of the open level; the slots of other levels belong to closed ones. */
function slotOf(level: Level, terrainId: string): { key: string; slot: GroundSlot } {
  for (const key of [...groundSlots.keys()])
    if (!key.startsWith(`${level.id}:`)) groundSlots.delete(key)
  const key = `${level.id}:${terrainId}`
  let slot = groundSlots.get(key)
  if (!slot) {
    slot = { paint: null, paths: new Set([weightsPathOf(level, terrainId)]), open: 0 }
    groundSlots.set(key, slot)
  }
  return { key, slot }
}

/**
 * A ground-paint stroke: dabs written into the terrain's latest picture, held in memory and shown
 * live, the picture saved once when it ends (one file, one undo step), as the studio's paint
 * session does.
 */
export function startGroundStroke(terrainId: string) {
  /** Open until it ends or is dropped; then it dabs no more, however many dabs are queued. */
  let state: 'open' | 'ended' | 'abandoned' = 'open'
  /** The terrain's slot, once a dab passed the lock: from then on this stroke counts as open. */
  let held: { key: string; slot: GroundSlot } | null = null
  let dabbed = false
  /** What a Flatten of the weights levels to: the weight under the stroke's first dab. */
  let level: number | null = null

  /** Ends the stroke as `next`; with no stroke left, the viewport shows the document alone. */
  const close = (next: 'ended' | 'abandoned'): boolean => {
    if (state !== 'open') return false
    state = next
    if (!held) return true
    const { key, slot } = held
    slot.open--
    if (slot.open === 0) {
      if (groundSlots.get(key) === slot) groundSlots.delete(key)
      currentTerrainView()?.layers.terrain.releaseGround(terrainId)
    }
    return true
  }

  /** The picture to paint on, read from the document when none is under way. */
  const picture = async (): Promise<{ paint: GroundPaint; loaded: boolean }> => {
    const now = requireLevel()
    if (!held) {
      // A locked terrain refuses every dab, not only the first: counted once the lock allowed it.
      refuseLockedSculpt(terrainOf(now, terrainId))
      held = slotOf(now, terrainId)
      held.slot.open++
    }
    const { slot } = held
    // The document moved by another hand since the picture was painted: it is no longer ours.
    // The dabs of the strokes still open on it go with it; the ended ones are in the document.
    if (slot.paint && !slot.paths.has(weightsPathOf(now, terrainId))) slot.paint = null
    let loaded = false
    if (!slot.paint) {
      loaded = true
      slot.paths = new Set([weightsPathOf(now, terrainId)])
      const terrain = terrainOf(now, terrainId)
      try {
        slot.paint ??= terrain.groundWeights
          ? await editorTerrainFiles.loadGroundPaint(terrain.groundWeights.assetId)
          : emptyGroundWeights(SCATTER_MASK_TEXELS, SCATTER_MASK_TEXELS)
      } catch (error) {
        // Nothing to paint on: the stroke is over, and must not hold the terrain open.
        close('abandoned')
        throw error
      }
    }
    return { paint: slot.paint, loaded }
  }

  return {
    async dab(stroke: GroundStroke): Promise<number> {
      if (state !== 'open') return 0
      const base = await picture()
      if (state !== 'open' || !held) return 0
      let current = base.paint
      const terrain = terrainOf(requireLevel(), terrainId)
      const { dabs } = stroke
      const settings = stroke.settings ?? sculptSettingsOf(useSculptSettings.getState())
      const extent: ReliefExtent = terrain
      const offset = groundMaterialChannelOffset(stroke.channel)
      // A Flatten levels the weights to the one under the stroke's first dab, 0 to 255.
      const [first] = dabs
      if (settings.groundMode === 'flatten' && first)
        level ??= Math.round(
          paintWeightAt(current, extent, stroke.channel, first[0], first[1]) * 255,
        )
      const mode = groundDabMode(settings, level)
      // The pixels the dabs reach, found once each and joined without another rect.
      let minX = Infinity
      let maxX = -Infinity
      let minZ = Infinity
      let maxZ = -Infinity
      for (const [index, [x, z]] of dabs.entries()) {
        const size = 'sizes' in stroke ? stroke.sizes[index] : stroke
        const disk = {
          x,
          z,
          radius: size?.radius ?? 0,
          amount: stroke.amount,
          falloff: size?.falloff ?? 0,
        }
        const reach = groundDabRect(current, extent, disk)
        if (!reach) continue
        minX = Math.min(minX, reach.minX)
        maxX = Math.max(maxX, reach.maxX)
        minZ = Math.min(minZ, reach.minZ)
        maxZ = Math.max(maxZ, reach.maxZ)
        if (mode) current = groundModeDab(current, extent, disk, stroke.channel, mode, reach)
        else if (stroke.erase || settings.weightTargetUse) {
          const color: [number, number, number, number] = [0, 0, 0, 0]
          color[offset] = stroke.erase ? 0 : Math.round(settings.weightTarget * 255)
          current = paintGroundDisk(current, extent, { ...disk, color }, offset, reach)
        } else current = paintGroundChannelDisk(current, extent, disk, stroke.channel, reach)
      }
      held.slot.paint = current
      const touched = minX <= maxX
      if (touched) dabbed = true
      // The viewport writes the pixels the dabs reach, not the whole picture; none reached, and
      // the picture is as it was: nothing is compared. A picture read afresh differs from the one
      // drawn anywhere: all of it is compared.
      if (touched || base.loaded)
        currentTerrainView()?.layers.terrain.paintGround(
          terrainId,
          current,
          base.loaded || !touched ? undefined : { minX, maxX, minZ, maxZ },
        )
      return dabs.length
    },
    /**
     * Points the terrain at the picture, in `gesture`'s undo step if given, at once; its file is
     * written after. A file that cannot be written puts the document back where it was.
     */
    async end(gesture?: string): Promise<string | null> {
      const painted = held?.slot.paint
      if (!held || !dabbed || !painted) {
        close('ended')
        return null
      }
      const { slot } = held
      if (state !== 'open') return null
      const terrain = terrainOf(requireLevel(), terrainId)
      const before = weightsPathOf(requireLevel(), terrainId)
      const reserved = reserveGroundWeights(dirname(terrain.heightmap.assetId), painted)
      slot.paths = new Set([reserved.path])
      editLevel(gesture ?? `terrain:${terrainId}:groundWeights:${reserved.path}`, level =>
        patchTerrain(level, terrainId, { groundWeights: { assetId: reserved.path } }),
      )
      close('ended')
      try {
        await reserved.written
      } catch (error) {
        // The document may not point at a file that is not there.
        if (weightsPathOf(requireLevel(), terrainId) === reserved.path) {
          editLevel(`terrain:${terrainId}:groundWeights:${reserved.path}:unwritten`, level =>
            patchTerrain(level, terrainId, { groundWeights: before ? { assetId: before } : null }),
          )
          slot.paint = null
          slot.paths = new Set([before])
          currentTerrainView()?.layers.terrain.releaseGround(terrainId)
        }
        throw error
      }
      return reserved.path
    },
    /** The stroke is dropped without its end (the viewport goes): it dabs no more. */
    abandon(): void {
      close('abandoned')
    },
  }
}

export async function paintGround(terrainId: string, stroke: GroundStroke) {
  const session = startGroundStroke(terrainId)
  const dabs = await session.dab(stroke)
  const path = await session.end()
  return { terrainId, dabs, groundWeights: path }
}

// --- Scatter --------------------------------------------------------------------------------

/** A mask stroke on a scatter layer's own 256² grid (`scatterMaskStroke` in the studio). */
export function paintScatterMaskStroke(
  scatterId: string,
  stroke: { dabs: readonly XZ[]; radius: number; amount: number; falloff: number },
  gesture: string,
): { scatterId: string; dabs: number; chunks: number } {
  const layer = scatterOf(requireLevel(), scatterId)
  if (layer.locked) throw new Error(`Scatter layer ${layer.name} is locked`)
  if (layer.mask && layer.mask.kind !== 'painted')
    throw new Error(`Scatter layer ${layer.name} has a ${layer.mask.kind} mask; clear it first`)
  const samples = {
    width: SCATTER_MASK_TEXELS,
    height: SCATTER_MASK_TEXELS,
    values: new Float32Array(0),
  }
  const extent = { origin: layer.origin, size: layer.size, elevation: { min: 0, max: 1 } }
  const start = paintedWeightsOf(layer.mask)
  const { dabs } = stroke
  let weights = start
  for (const [x, z] of dabs) {
    weights = applyReliefSculpt(
      samples,
      extent,
      weights,
      {
        kind: 'paintMask',
        disk: { x, z, radius: stroke.radius },
        amount: stroke.amount,
        falloff: stroke.falloff,
      },
      layer.grain,
    )
  }
  const chunks = weights ? changedChunks(start, weights) : []
  if (chunks.length > 0) editLevel(gesture, level => paintScatterMask(level, scatterId, chunks))
  return { scatterId, dabs: dabs.length, chunks: chunks.length }
}

/** The scatter's mask, derived from the ground weights of the terrain under it (one channel). */
export async function deriveScatterMask(
  scatterId: string,
  channel: GroundMaterialChannel,
): Promise<ScatterLayer> {
  const level = requireLevel()
  const scatter = scatterOf(level, scatterId)
  const terrain = paintedTerrainUnder(layersOf(level), scatter)
  if (!terrain?.groundWeights)
    throw new Error('No enabled terrain with painted ground weights lies under this scatter layer')
  const paint = await editorTerrainFiles.loadGroundPaint(terrain.groundWeights.assetId)
  const weights = scatterMaskFromGroundPaint(
    paint,
    terrain,
    scatter,
    scatter.grain,
    channel,
    paintLayersFor(terrain, infosOf(requireLevel())),
  )
  const next = editLevel(`terrain:${scatterId}:mask:derive`, current =>
    patchScatter(current, scatterId, { mask: { kind: 'painted', weights } }),
  )
  return scatterOf(next, scatterId)
}
