import { z } from 'zod'
import { needChange, needOn, type Need } from '@/features/details/fieldNeeds'
import type {
  FoliageType,
  FoliageVolume,
  GrassBladesVariety,
  GrassModelVariety,
  GrassType,
} from '@/model/foliage'
import type { Level } from '@/model/level'
import { layersOf } from '@/model/worldEdits'
import { enabledTerrains } from '@/shared/domain/world'

/**
 * What a row of the Foliage Details waits on before it acts on anything: greyed until then, its
 * tooltip saying what to do first. Pure, so what greys a row is what a test reads. A row that
 * means nothing for this thing at all (Uniform's depth and height) is left out by the panel.
 */

/** What only this face can say: `foliage.needs.<id>`. */
export const FoliageNeed = z.enum([
  'model',
  'unlock',
  'show',
  'grown',
  'reapplyDensity',
  'allowedLayer',
  'paintLayer',
  'noType',
  'typeTicked',
  'growable',
  'volume',
  'variety',
  'showGrass',
])
export type FoliageNeed = z.infer<typeof FoliageNeed>

export type FoliageWait = Need

/**
 * Whether an enabled terrain of the level holds a weights picture: without one, `weightOn` reads
 * no layer anywhere. Which channel is painted lives in that picture's file, out of the document.
 */
export const holdsTerrainPaint = (level: Level): boolean =>
  enabledTerrains(layersOf(level)).some(terrain => Boolean(terrain.groundWeights))

const own = (need: FoliageNeed): FoliageWait => ({ own: `foliage.needs.${need}` })
const on = (key: string): FoliageWait => needOn(`foliage.${key}`)
const raise = (key: string): FoliageWait => ({
  turn: 'raise',
  names: [{ key: `foliage.${key}` }],
  past: 0,
})

/**
 * Who reads a type's row: the brush tools (`commit` skips a locked or hidden type), the drawing
 * (`drawnShare`: a hidden type draws nothing, a locked one still does), a procedural volume
 * (`resimulate` skips a locked type, grows a hidden one), or both of the first and the last.
 */
type Reader = 'brush' | 'drawing' | 'volume' | 'placement'

const TYPE_ROWS = {
  density: 'brush',
  densityAdjustmentFactor: 'brush',
  radius: 'brush',
  scaling: 'brush',
  averageNormal: 'brush',
  averageNormalSampleCount: 'brush',
  averageNormalSingleComponent: 'brush',
  collisionWithWorld: 'brush',
  collisionScale: 'brush',
  groundSlopeAngle: 'placement',
  height: 'placement',
  zOffset: 'placement',
  alignToNormal: 'placement',
  alignMaxAngle: 'placement',
  randomYaw: 'placement',
  randomPitchAngle: 'placement',
  landscapeLayers: 'placement',
  minimumLayerWeight: 'placement',
  exclusionLandscapeLayers: 'placement',
  cullDistance: 'drawing',
  cullDistanceMin: 'drawing',
  enableDensityScaling: 'drawing',
  initialSeedDensity: 'volume',
  numSteps: 'volume',
  seedsPerStep: 'volume',
  averageSpreadDistance: 'volume',
  spreadVariance: 'volume',
  collisionRadius: 'volume',
  shadeRadius: 'volume',
  canGrowInShade: 'volume',
  spawnsInShade: 'volume',
  overlapPriority: 'volume',
  maxAge: 'volume',
  maxInitialAge: 'volume',
  proceduralScale: 'volume',
  scaleCurve: 'volume',
  useFalloffCurve: 'volume',
  distributionSeed: 'volume',
  maxInitialSeedOffset: 'volume',
} satisfies Record<string, Reader>
export type TypeRow = keyof typeof TYPE_ROWS

export type TypeContext = {
  type: FoliageType
  /** A volume of this level grows the type (`resimulate` reads its own types alone). */
  grown: boolean
  /** The Reapply tool is lit with its Density box: the only reader of the density factor. */
  densityReapplied: boolean
  /** A terrain holds paint (`holdsTerrainPaint`). */
  painted: boolean
}

/** What the type as a whole waits on before `reader` reads it. */
function typeGate({ type, grown }: TypeContext, reader: Reader): FoliageWait | undefined {
  // `typesFor` and `resimulate` both drop a type with no model.
  if (type.mesh === '') return own('model')
  // A shared file's settings are every scene's that holds it, locked or hidden there or not.
  if (type.asset) return undefined
  if (reader === 'drawing') return type.enabled ? undefined : own('show')
  if (type.locked) return own('unlock')
  if (reader === 'volume') return grown ? undefined : own('grown')
  if (!type.enabled && (reader === 'brush' || !grown)) return own('show')
  return undefined
}

/**
 * Whether anything reads the ground's normal: the alignment, or a slope range that refuses a tilt
 * (`tiltOf` stays within 0 to 180). `averagedHit` changes nothing else.
 */
const normalRead = ({ alignToNormal, groundSlopeAngle }: FoliageType['placement']) =>
  alignToNormal || groundSlopeAngle.min > 0 || groundSlopeAngle.max < 180

/** What one row waits on within a type that is read. */
function rowWait(
  { type, densityReapplied, painted }: TypeContext,
  row: TypeRow,
): FoliageWait | undefined {
  const { placement: l, procedural: g, instance } = type
  switch (row) {
    case 'densityAdjustmentFactor':
      return densityReapplied ? undefined : own('reapplyDensity')
    case 'alignMaxAngle':
      return l.alignToNormal ? undefined : on('alignToNormal')
    // `layerWeightFits`: the weight is read only with an allowed layer, and of a painted terrain.
    case 'minimumLayerWeight':
      if (!l.landscapeLayers.length) return own('allowedLayer')
      return painted ? undefined : own('paintLayer')
    // `layerWeightFits`: no paint weighs 0, and 0 excludes nothing.
    case 'exclusionLandscapeLayers':
      return painted ? undefined : own('paintLayer')
    case 'averageNormal':
      return normalRead(l) ? undefined : on('alignToNormal')
    case 'averageNormalSampleCount':
      if (!normalRead(l)) return on('alignToNormal')
      return l.averageNormal ? undefined : on('averageNormal')
    // `averagedHit` returns the first hit with no other point to weigh.
    case 'averageNormalSingleComponent':
      if (!normalRead(l)) return on('alignToNormal')
      if (!l.averageNormal) return on('averageNormal')
      return l.averageNormalSampleCount > 0 ? undefined : raise('averageNormalSampleCount')
    case 'collisionScale':
      return l.collisionWithWorld ? undefined : on('collisionWithWorld')
    // `shareAt` draws a whole cell while the far end is 0.
    case 'cullDistanceMin':
      return instance.cullDistance.max > 0 ? undefined : raise('cullDistanceMax')
    // `grow` skips seeding past a plant's steps, and no seed draws no spread.
    case 'seedsPerStep':
      return g.numSteps > 0 ? undefined : raise('numSteps')
    case 'averageSpreadDistance':
    case 'spreadVariance':
      if (g.numSteps <= 0) return raise('numSteps')
      return g.seedsPerStep > 0 ? undefined : raise('seedsPerStep')
    // `simulate` sends a type to the second pass only when it also grows in shade.
    case 'spawnsInShade':
      return g.canGrowInShade ? undefined : on('canGrowInShade')
    // `scaleForAge`: the curve places a size between two ends, and equal ends leave none.
    case 'scaleCurve':
      return g.proceduralScale.min !== g.proceduralScale.max
        ? undefined
        : needChange('foliage.proceduralScaleMax')
    default:
      return undefined
  }
}

/** What a foliage type's row waits on; undefined while it acts. */
export function typeRowWaitsOn(context: TypeContext, row: TypeRow): FoliageWait | undefined {
  const reader = TYPE_ROWS[row]
  const gate = typeGate(context, reader)
  if (gate) return gate
  // `seedsOf` sows no seed of the type, so nothing of it grows at all.
  if (
    reader === 'volume' &&
    row !== 'initialSeedDensity' &&
    context.type.procedural.initialSeedDensity <= 0
  )
    return raise('initialSeedDensity')
  return rowWait(context, row)
}

/**
 * A volume's seed and surfaces: `resimulate` refuses a volume with no type to grow, a type locked
 * or with no model being none, and with no surface `ground.trace` lands nothing, whatever the seed.
 */
export function volumeRowWaitsOn(
  volume: FoliageVolume,
  types: readonly FoliageType[],
  row: 'seed' | 'surface',
): FoliageWait | undefined {
  if (!types.length) return own('noType')
  const ticked = types.filter(type => volume.types.includes(type.id))
  if (!ticked.length) return own('typeTicked')
  if (ticked.every(type => type.locked || type.mesh === '')) return own('growable')
  if (row === 'seed' && !volume.surfaces.landscape && !volume.surfaces.staticMesh)
    return {
      turn: 'on',
      names: [{ key: 'foliage.allowLandscape' }, { key: 'foliage.allowStaticMesh' }],
    }
  return undefined
}

/** A blocking volume's choice and falloff: only a procedural volume's simulation reads them. */
export const blockingRowWaitsOn = (volumes: readonly FoliageVolume[]): FoliageWait | undefined =>
  volumes.length ? undefined : own('volume')

/**
 * A grass type's layer and quality: `grassField.ts` grows an enabled type with a variety alone, and
 * `grownCell` keeps no point where no layer weighs anything. `painted`: `holdsTerrainPaint`.
 */
export function grassRowWaitsOn(grass: GrassType, painted: boolean): FoliageWait | undefined {
  if (!grass.enabled) return own('showGrass')
  if (!grass.varieties.length) return own('variety')
  return painted ? undefined : own('paintLayer')
}

export type VarietyRow =
  | 'grassDensity'
  | 'cullDistance'
  | 'cullDistanceMin'
  | 'scaling'
  | 'randomRotation'
  | 'alignToSurface'
  | 'useGrid'
  | 'placementJitter'
  | 'allowedDensityRange'
  | 'castShadow'

/** A variety's row: `grownCell` grows nothing at density 0, and reads the jitter on a grid only. */
export function varietyRowWaitsOn(
  grass: GrassType,
  painted: boolean,
  variety: GrassModelVariety,
  row: VarietyRow,
): FoliageWait | undefined {
  if (!grass.enabled) return own('showGrass')
  if (!painted) return own('paintLayer')
  if (row === 'grassDensity') return undefined
  if (variety.density <= 0) return raise('grassDensity')
  if (row === 'placementJitter') return variety.useGrid ? undefined : on('useGrid')
  if (row === 'cullDistanceMin')
    return variety.cullDistance.max > 0 ? undefined : raise('cullDistanceMax')
  return undefined
}

/**
 * A variety of blades' row: the engine grows none at density 0 nor past an end cull distance of 0
 * (`terrain.grass`), and casts no shadow past the shadow distance unless the blades cast one.
 */
export function bladesRowWaitsOn(
  grass: GrassType,
  painted: boolean,
  variety: GrassBladesVariety,
  row: 'density' | 'cullDistance' | 'shadowDistance' | 'other',
): FoliageWait | undefined {
  if (!grass.enabled) return own('showGrass')
  if (!painted) return own('paintLayer')
  if (row === 'density') return undefined
  if (variety.density <= 0) return raise('blades.density')
  if (row === 'cullDistance') return undefined
  if (variety.endCullDistance <= 0) return raise('blades.cullDistanceMax')
  if (row === 'shadowDistance' && !variety.castShadow) return on('blades.castShadow')
  return undefined
}
