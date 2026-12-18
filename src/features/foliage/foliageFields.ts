import { z } from 'zod'

/**
 * The fields of the Foliage Details, by the key their label (`foliage.<key>`) and their tooltip
 * (`foliage.<key>Hint`) are found under: a list, so the composed keys stay checked
 * (`dynamic-keys.i18n.test.ts`).
 */
export const FoliageField = z.enum([
  'name',
  'mesh',
  'sharedAsset',
  'density',
  'densityAdjustmentFactor',
  'radius',
  'scaling',
  'alignToNormal',
  'alignMaxAngle',
  'randomYaw',
  'randomPitchAngle',
  'groundSlopeAngle',
  'landscapeLayers',
  'minimumLayerWeight',
  'exclusionLandscapeLayers',
  'collisionWithWorld',
  'collisionScale',
  'averageNormal',
  'averageNormalSingleComponent',
  'averageNormalSampleCount',
  'enableDensityScaling',
  'collisionRadius',
  'shadeRadius',
  'numSteps',
  'initialSeedDensity',
  'averageSpreadDistance',
  'spreadVariance',
  'seedsPerStep',
  'distributionSeed',
  'maxInitialSeedOffset',
  'canGrowInShade',
  'spawnsInShade',
  'maxInitialAge',
  'maxAge',
  'overlapPriority',
  'scaleCurve',
  'useFalloffCurve',
  'falloffCurve',
  'volumeName',
  'blockedVolume',
  'originX',
  'originZ',
  'sizeX',
  'sizeZ',
  'seed',
  'volumeTypesLabel',
  'allowLandscape',
  'allowStaticMesh',
])
export type FoliageField = z.infer<typeof FoliageField>

/**
 * The ranges drawn as two number rows: each end has its own label, `foliage.<key>Min` and
 * `foliage.<key>Max`, since « Hide from » is no « Max cull distance » and word order differs by
 * language; both ends share `foliage.<key>Hint`.
 */
export const FoliageRange = z.enum([
  'scale',
  'scaleX',
  'scaleY',
  'scaleZ',
  'zOffset',
  'height',
  'cullDistance',
  'proceduralScale',
])
export type FoliageRange = z.infer<typeof FoliageRange>

/**
 * The fields of a variety of blades drawn one row each, by the key their label
 * (`foliage.blades.<key>`) and their tooltip (`foliage.blades.<key>Hint`) are found under: the
 * engine's own fields (`GrassBladesVariety`), its height variation as two rows.
 */
export const BladesField = z.enum([
  'density',
  'tipTaper',
  'bend',
  'lean',
  'twist',
  'stiffness',
  'trampleHold',
  'trampleDuration',
  'trampleDepth',
  'clumping',
  'heightVariationScale',
  'heightVariationAmount',
  'heightLayer',
  'rootColor',
  'tipColor',
  'dryColor',
  'dryness',
  'drynessVariation',
  'colorVariation',
  'groundTint',
  'roughness',
  'transmission',
  'opacity',
  'castShadow',
  'shadowDistance',
  'clearUnderObjects',
  'groundCover',
  'nearCover',
  'tuftCards',
  'enableDensityScaling',
])
export type BladesField = z.infer<typeof BladesField>

/** A variety of blades' ranges, two rows each: `foliage.blades.<key>Min`, `…Max` and `…Hint`. */
export const BladesRange = z.enum(['height', 'width', 'cullDistance', 'allowedDensityRange'])
export type BladesRange = z.infer<typeof BladesRange>
