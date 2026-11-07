import { create } from 'zustand'
import { z } from 'zod'
import { GroundMaterialChannel, type ReliefLayer } from '@/model/world'
import { DEFAULT_FALLOFF_SHAPE, FalloffShape } from './brushFalloff'
import { BrushKind } from './brushMask'

/**
 * The settings of the sculpt tools AI Desktop Studio does not have, with their defaults turned
 * from centimetres into metres. Like the brush, they belong to the session, not to the level.
 */

/**
 * The sculpt tools beyond AI Desktop Studio's own, in the order of the Sculpt mode: what a drag
 * on the terrain does when one of them is lit in the column.
 */
export const ExtraBrush = z.enum([
  'erase',
  'ramp',
  'erosion',
  'hydro',
  'noise',
  'region',
  'copy',
  'spline',
])
export type ExtraBrush = z.infer<typeof ExtraBrush>

export const FlattenMode = z.enum(['both', 'raise', 'lower', 'interval', 'terrace'])
export type FlattenMode = z.infer<typeof FlattenMode>

export const NoiseMode = z.enum(['both', 'add', 'sub'])
export type NoiseMode = z.infer<typeof NoiseMode>

export const ErosionNoiseMode = z.enum(['both', 'raise', 'lower'])
export type ErosionNoiseMode = z.infer<typeof ErosionNoiseMode>

/** Erosion's roughness says raise and lower where the noise says add and sub: the same modes. */
export const EROSION_NOISE: Record<ErosionNoiseMode, NoiseMode> = {
  both: 'both',
  raise: 'add',
  lower: 'sub',
}

export const RainMode = z.enum(['both', 'positive'])
export type RainMode = z.infer<typeof RainMode>

/** What a paste does: replaces the relief, only fills, or only cuts. */
export const PasteMode = z.enum(['both', 'raise', 'lower'])
export type PasteMode = z.infer<typeof PasteMode>

/**
 * What Peindre le sol does to the active paint layer: paint it, or Smooth, Flatten and Noise
 * with that paint layer for target.
 */
export const GroundMode = z.enum(['paint', 'smooth', 'flatten', 'noise'])
export type GroundMode = z.infer<typeof GroundMode>

export const MirrorOperation = z.enum([
  'minusXToPlusX',
  'plusXToMinusX',
  'minusZToPlusZ',
  'plusZToMinusZ',
  'rotateMinusXToPlusX',
  'rotatePlusXToMinusX',
  'rotateMinusZToPlusZ',
  'rotatePlusZToMinusZ',
])
export type MirrorOperation = z.infer<typeof MirrorOperation>

/** The middle of the terrain along the axis an operation mirrors across: its line by default. */
export function mirrorMiddle(
  terrain: Pick<ReliefLayer, 'origin' | 'size'>,
  operation: MirrorOperation,
): number {
  return operation.endsWith('X')
    ? terrain.origin.x + terrain.size.x / 2
    : terrain.origin.z + terrain.size.z / 2
}

/**
 * What a stroke of the height brushes runs, said once for the stroke and the action: `lower` is a
 * raise of the opposite sign (Sculpt with Shift), `unpaint` the mask brush with Shift, which
 * erases, `unregion` the region brush with Shift.
 */
export const SculptStrokeTool = z.enum([
  'raise',
  'lower',
  'smooth',
  'flatten',
  'paint',
  'unpaint',
  'erase',
  'noise',
  'erosion',
  'hydro',
  'region',
  'unregion',
])
export type SculptStrokeTool = z.infer<typeof SculptStrokeTool>

export const SculptSettings = z.object({
  brushKind: BrushKind.describe(
    'The brush’s shape: circle, alpha (brushImage laid over the brush, turned with the stroke or by brushRotation), pattern (brushImage tiled across the terrain under the circle), component (whole components under the cursor, componentSize a side)',
  ),
  brushImage: z
    .string()
    .nullable()
    .describe(
      'Alpha and pattern brushes: a PNG of the project whose brushChannel weighs the brush',
    ),
  brushChannel: GroundMaterialChannel.describe(
    'Alpha and pattern brushes: the channel read, r, g, b or a',
  ),
  brushRotation: z
    .number()
    .min(-360)
    .max(360)
    .describe('Alpha and pattern brushes: degrees the image is turned by'),
  brushAutoRotate: z
    .boolean()
    .describe('Alpha brush: the image turns with the stroke’s heading instead of brushRotation'),
  brushScale: z
    .number()
    .min(0.005)
    .max(5)
    .describe('Pattern brush: terrain samples per texel of the image'),
  brushPanU: z.number().min(0).max(1).describe('Pattern brush: the image shifted across, 0 to 1'),
  brushPanV: z.number().min(0).max(1).describe('Pattern brush: the image shifted along, 0 to 1'),
  componentSize: z
    .number()
    .int()
    .min(1)
    .max(64)
    .describe('Component brush: components a side the brush covers'),
  applyWithoutMoving: z
    .boolean()
    .describe(
      'Brushes keep working while the pointer is held still: three times the strength a second',
    ),
  falloffShape: FalloffShape.describe(
    'How the brush fades from its full-strength core to its rim: linear (AI Desktop Studio’s), smooth, spherical (soft centre, sharp rim) or tip (sharp centre, soft rim)',
  ),
  clay: z
    .boolean()
    .describe(
      'Sculpt: raises towards the plane the brush covers instead of straight up, building flat-topped plateaus',
    ),
  smoothKernel: z
    .number()
    .int()
    .min(1)
    .max(31)
    .describe('Smooth: samples averaged on each side of a point; 1 is the 3 × 3 mean'),
  flattenMode: FlattenMode.describe(
    'Flatten: both, raise (only fills below the target), lower (only cuts above), interval (snaps to the nearest multiple of terraceInterval), terrace (cuts steps every terraceInterval)',
  ),
  flattenUseTarget: z
    .boolean()
    .describe('Flatten: levels to flattenTarget instead of the height under the first dab'),
  flattenTarget: z.number().describe('Flatten: the world height to level to, metres'),
  flattenPickPerDab: z
    .boolean()
    .describe('Flatten: picks the height again under every dab instead of once per stroke'),
  flattenSlope: z
    .boolean()
    .describe('Flatten: levels to the slope under the first dab rather than to a horizontal plane'),
  terraceInterval: z.number().min(0.01).describe('Flatten interval and terrace: metres per step'),
  terraceSmooth: z
    .number()
    .min(0.0001)
    .max(1)
    .describe('Flatten terrace: how rounded the edge of each step is'),
  noiseMode: NoiseMode.describe('Noise: both raises and lowers, add only raises, sub only lowers'),
  noiseScale: z
    .number()
    .min(1)
    .max(512)
    .describe('Noise: size of the bumps, in samples between two crests'),
  erosionThreshold: z
    .number()
    .int()
    .min(0)
    .max(256)
    .describe(
      'Erosion: the slope soil holds before it slides, 128 = one sample spacing of height per spacing (45°)',
    ),
  erosionIterations: z.number().int().min(1).max(300).describe('Erosion: passes per dab'),
  erosionNoiseMode: ErosionNoiseMode.describe(
    'Erosion: whether the roughness added raises, lowers or both',
  ),
  erosionNoiseScale: z.number().min(1).max(512).describe('Erosion: size of the roughness, samples'),
  hydroRain: z
    .number()
    .int()
    .min(1)
    .max(512)
    .describe('Hydro erosion: water dropped per dab, 128 = one sample spacing deep'),
  hydroSediment: z
    .number()
    .min(0.1)
    .max(1)
    .describe('Hydro erosion: how much soil the water carries before it settles'),
  hydroIterations: z.number().int().min(1).max(300).describe('Hydro erosion: steps of the flow'),
  hydroRainMode: RainMode.describe(
    'Hydro erosion: both rains in patches drawn from noise, positive rains everywhere',
  ),
  hydroRainScale: z
    .number()
    .min(1)
    .max(512)
    .describe('Hydro erosion: size of the rain patches, samples'),
  rampWidth: z.number().min(0.1).describe('Ramp: width in metres'),
  rampSideFalloff: z
    .number()
    .min(0)
    .max(1)
    .describe('Ramp: part of the half-width over which the sides blend into the ground'),
  smoothDetail: z
    .boolean()
    .describe(
      'Smooth: a detail-preserving smooth (a low-pass filter over the brush) instead of the mean',
    ),
  smoothDetailScale: z
    .number()
    .min(0)
    .max(0.99)
    .describe('Smooth with smoothDetail: higher removes more detail, lower keeps more'),
  hydroDetail: z
    .boolean()
    .describe('Hydro erosion: the gullies are low-pass filtered after each dab, on by default'),
  hydroDetailScale: z
    .number()
    .min(0)
    .max(0.99)
    .describe('Hydro erosion with hydroDetail: how much detail the filter removes'),
  erosionUseLayerHardness: z
    .boolean()
    .describe(
      'Erosion: each paint layer resists by its Layer Info hardness where it is painted (terrain.setLayerInfo)',
    ),
  flattenShowPreview: z
    .boolean()
    .describe(
      'Flatten with flattenUseTarget: a grid at the target height follows the brush in the viewport',
    ),
  mirrorOperation: MirrorOperation.describe(
    'Mirror: which half is copied onto the other, flipped (minus/plus X or Z) or turned half a turn (rotate…)',
  ),
  mirrorPoint: z
    .number()
    .nullable()
    .describe('Mirror: world X (or Z) of the mirror line; null is the middle of the terrain'),
  mirrorSmoothing: z
    .number()
    .int()
    .min(0)
    .max(64)
    .describe('Mirror: samples on each side of the line blended together'),
  useRegion: z
    .boolean()
    .describe('Every brush is multiplied by the region painted with the Region tool'),
  negativeRegion: z.boolean().describe('The region protects what it covers instead of exposing it'),
  pasteMode: PasteMode.describe(
    'Copy / paste: a paste replaces the relief (both), only fills (raise) or only cuts (lower)',
  ),
  groundMode: GroundMode.describe(
    'Paint ground: paint the active paint layer, or smooth, flatten (to the weight under the first dab) or add noise to its weights',
  ),
  weightTargetUse: z
    .boolean()
    .describe('Paint ground: paints towards weightTarget instead of full weight'),
  weightTarget: z
    .number()
    .min(0)
    .max(1)
    .describe('Paint ground: the weight painted towards, 0 to 1'),
})
export type SculptSettings = z.infer<typeof SculptSettings>

export const DEFAULT_SCULPT_SETTINGS: SculptSettings = {
  brushKind: 'circle',
  brushImage: null,
  brushChannel: 'r',
  brushRotation: 0,
  brushAutoRotate: true,
  brushScale: 0.5,
  brushPanU: 0.5,
  brushPanV: 0.5,
  componentSize: 1,
  // Off: the studio's brushes lay dabs only as they move.
  applyWithoutMoving: false,
  falloffShape: DEFAULT_FALLOFF_SHAPE,
  clay: false,
  // The studio's smooth, a 3 × 3 mean, rather than the usual kernel of 4.
  smoothKernel: 1,
  flattenMode: 'both',
  flattenUseTarget: false,
  flattenTarget: 0,
  flattenPickPerDab: false,
  flattenSlope: false,
  // 1 cm would be a step nothing shows; one metre here.
  terraceInterval: 1,
  terraceSmooth: 0.0001,
  noiseMode: 'both',
  noiseScale: 128,
  erosionThreshold: 64,
  erosionIterations: 28,
  erosionNoiseMode: 'lower',
  erosionNoiseScale: 60,
  hydroRain: 128,
  hydroSediment: 0.3,
  hydroIterations: 75,
  hydroRainMode: 'both',
  hydroRainScale: 60,
  // The usual 2000 cm.
  rampWidth: 20,
  rampSideFalloff: 0.4,
  smoothDetail: false,
  smoothDetailScale: 0.3,
  hydroDetail: true,
  hydroDetailScale: 0.01,
  erosionUseLayerHardness: false,
  flattenShowPreview: true,
  mirrorOperation: 'minusXToPlusX',
  mirrorPoint: null,
  mirrorSmoothing: 0,
  useRegion: true,
  negativeRegion: true,
  pasteMode: 'both',
  groundMode: 'paint',
  weightTargetUse: false,
  weightTarget: 1,
}

/** A ramp's end as the Ramp tool lays it: world x, z and the height there, metres. */
export const RampEnd = z.object({ x: z.number(), z: z.number(), y: z.number() })
export type RampEnd = z.infer<typeof RampEnd>

type SculptSettingsState = SculptSettings & {
  /** The Ramp tool's ends, laid by two presses on the terrain. */
  rampEnds: readonly RampEnd[]
  /**
   * Flatten's eyedropper: the next press on the terrain picks the target height instead of
   * flattening.
   */
  eyedropper: boolean
}

export const useSculptSettings = create<SculptSettingsState>(() => ({
  ...DEFAULT_SCULPT_SETTINGS,
  rampEnds: [],
  eyedropper: false,
}))

/** The settings alone, as an agent reads them back: zod drops the ramp's ends and the eyedropper. */
export function sculptSettingsOf(state: SculptSettingsState): SculptSettings {
  return SculptSettings.parse(state)
}
