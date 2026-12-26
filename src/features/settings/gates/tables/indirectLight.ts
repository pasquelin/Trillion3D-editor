import {
  above,
  all,
  among,
  any,
  atLeast,
  atMost,
  below,
  differs,
  equals,
  lineIs,
  off,
  on,
} from '../conditions'
import { reasonIn, type Gate } from '../gate'
import { BOUNCE_ON, RAY_TRACING_ON, SCENE_TRACES_ON } from './facts'

/**
 * `bounce` (World) and `viewProbes`, Rendering › Indirect Light, and what hangs from them: the three
 * ways to gather the light, the probes' own passes, the caches, the diagnostics. Paths are under
 * `.engine/packages/`.
 */

const reason = reasonIn('indirectLight')

/** The settings only the dynamic global illumination reads: the family but six read elsewhere and the diagnostics, two more read by the translucent marking. */
const GI: readonly string[] = [
  'viewProbeQuality',
  'viewProbeUpdateSpeed',
  'viewProbeAdaptiveFraction',
  'viewProbeGatherScale',
  'viewProbeScreenTraces',
  'viewProbeImportanceSampling',
  'viewProbeSpatialFilter',
  'viewProbeSpatialFilterPasses',
  'viewProbeSpatialFilterKernel',
  'viewProbeMaxRayIntensity',
  'viewProbeTemporal',
  'viewProbeAmortizedTracing',
  'viewProbeAmortizedTracingPeriod',
  'viewProbeClearHistoryEveryFrame',
  'viewProbeExactMode',
  'viewProbeDebugForceTracesMoving',
  'viewProbeDownsampleFactor',
  'viewProbeTracingResolution',
  'viewProbeNumAdaptiveProbes',
  'viewProbeOcclusionSlices',
  'viewProbeOcclusionForegroundPower',
  'viewProbeOcclusionPyramid',
  'viewProbeIrradianceFormat',
  'viewProbeMaxFramesAccumulated',
  'viewProbeMaxRayDirections',
  'viewProbeExtraAmbientOcclusion',
  'viewProbeExtraAmbientOcclusionMaxDistance',
  'viewProbeExtraAmbientOcclusionExponent',
  'viewProbeGatherNumMips',
  'viewProbeMaterialAO',
  'viewProbeNearOcclusion',
  'viewProbeOcclusionIntensity',
  'viewProbeOcclusionTemporal',
  'viewProbeBentNormal',
  'viewProbeOcclusionVisibilityBitmask',
  'viewProbeOcclusionHorizonSearch',
  'viewProbeNearBounce',
  'viewProbeNearBounceMaxScreenFraction',
  'viewProbeNearBounceMaxRayIntensity',
  'viewProbeNearBounceHistoryDepthTestRelativeThickness',
  'viewProbeOcclusionSlopeCompareToleranceScale',
  'viewProbeOcclusionSteps',
  'viewProbeOcclusionForegroundFraction',
  'viewProbeOcclusionMaxAlbedo',
  'viewProbeOcclusionClampScale',
  'viewProbeOcclusionFoliageStrength',
  'viewProbeNearOcclusionApplyDuringIntegration',
  'viewProbeNearOcclusionDownsampleFactor',
  'viewProbeIntegrateDownsampleFactor',
  'viewProbeIntegrationTileClassification',
  'viewProbeScreenTracesMinimumOccupancy',
  'viewProbeScreenTracesHZBTraversal',
  'viewProbeFilteringWaveOps',
  'viewProbeDiffuseIntegralMethod',
  'viewProbeMinTraceDistance',
  'viewProbeInterpolationDepthWeight',
  'viewProbeInterpolationDepthWeightForFoliage',
  'viewProbeInterpolationDepthWeightFallback',
  'viewProbeHistoryDistanceThreshold',
  'viewProbeHistoryDistanceThresholdForFoliage',
  'viewProbeNormalThreshold',
  'viewProbeRelativeSpeedThreshold',
  'viewProbeFastUpdateFraction',
  'viewProbeMaxFastUpdate',
  'viewProbeImportanceIncomingLighting',
  'viewProbeRadianceHistory',
  'viewProbeMinPdfToTrace',
  'viewProbeSpatialFilterPositionWeightScale',
  'viewProbeSpatialFilterMaxHitAngle',
  'viewProbeDisocclusionMaxFrames',
  'viewProbeDisocclusionFraction',
  'viewProbeHistoryDepthTestThickness',
  'viewProbeRelativeDepthThickness',
  'viewProbeMaxIterations',
  'viewProbeCacheUpdate',
  'viewProbeCacheForceFullUpdate',
  'viewProbeCacheReprojectionRadiusScale',
  'viewProbeCacheFramesToKeepProbes',
  'viewProbeCacheTemporaryAtlasDownsampleFactor',
  'viewProbeMarkDownsampleFactor',
  'viewProbeInterpolateDownsampleFactor',
  'viewProbeTranslucencyReflectionsProbeCache',
  'viewProbeTranslucencyReflectionsClipmapFadeSize',
  'viewProbeCacheSpatialFilter',
  'viewProbeCacheSortTraceTiles',
  'viewProbeCacheFilterHitAngle',
  'viewProbeCacheTraceTiles',
  'viewProbeCacheSupersampleTileBrdfThreshold',
  'viewProbeCacheDownsampleDistance',
  'viewProbeCacheSupersampleDistance',
  'viewProbeCacheMipmaps',
  'viewProbeCacheSkyVisibility',
  'viewProbeCacheHardwareRayTracing',
  'viewProbeHardwareRayTracing',
  'viewProbeHardwareRayTracingBias',
  'viewProbeHardwareRayTracingNormalBias',
  'viewProbeNearOcclusionHardwareRayTracing',
  'viewProbeNearOcclusionHardwareRayTracingNormalBias',
  'viewProbeHardwareRayTracingHairBias',
  'viewProbeSkipFoliageHits',
  'viewProbeSkipHairHits',
  'viewProbeSkipUnlitHits',
  'viewProbeScreenTracesHairBias',
  'viewProbeThicknessScaleWithoutField',
  'viewProbeThicknessCertaintySteps',
  'viewProbeTwoSidedFoliageBackfaceDiffuse',
  'viewProbeSkylightLeakingRoughness',
  'viewProbeFullSkylightLeakingDistance',
  'viewProbeHeightFogOnGI',
  'viewProbeMaxRoughnessToEvaluateRoughSpecular',
  'viewProbeMaxRoughnessToEvaluateRoughSpecularForFoliage',
  'viewProbeFixedJitterIndex',
  'viewProbeFixedStateFrameIndex',
  'randomLightingFrozenFrame',
  'finalGatherAlgorithm',
  'diffuseGridNumClipmaps',
  'diffuseGridClipmapWorldExtent',
  'diffuseGridClipmapDistributionBase',
  'diffuseGridNumProbesToTraceBudget',
  'diffuseGridResolution',
  'diffuseGridProbeResolution',
  'diffuseGridIrradianceProbeResolution',
  'diffuseGridOcclusionProbeResolution',
  'diffuseGridNumMipmaps',
  'diffuseGridProbeAtlasResolutionInProbes',
  'diffuseGridProbeOcclusionBias',
  'diffuseGridNearOcclusionRadius',
  'diffuseGridInterpolateDownsampleFactor',
  'diffuseGridMarkProbesDownsampleFactor',
  'diffuseGridAdaptivePlacement',
  'diffuseGridAdaptivePlacementFeedbackTileSize',
  'probeCacheIrradianceProbeOffsetMode',
  'diffuseGridMaxRoughnessToEvaluateRoughSpecular',
  'resampledGatherDownsampleFactor',
  'resampledGatherFixedJitterIndex',
  'resampledGatherTemporalResampling',
  'resampledGatherValidateTemporalReservoirsEveryNFrames',
  'resampledGatherTemporalResamplingResetHistory',
  'resampledGatherSpatialResampling',
  'resampledGatherSpatialResamplingNumPasses',
  'resampledGatherSpatialResamplingNumSamples',
  'resampledGatherSpatialResamplingKernelRadius',
  'resampledGatherResamplingAngleThreshold',
  'resampledGatherResamplingDepthErrorThreshold',
  'resampledGatherSpatialResamplingOcclusionScreenTraceDistance',
  'resampledGatherMaxRayIntensity',
  'resampledGatherUpsampleMethod',
  'resampledGatherUpsampleKernelSize',
  'resampledGatherUpsampleNumSamples',
  'resampledGatherTemporal',
  'resampledGatherClearHistoryEveryFrame',
  'resampledGatherTemporalDistanceThreshold',
  'resampledGatherTemporalMaxFramesAccumulated',
  'resampledGatherBilateralFilter',
  'resampledGatherBilateralFilterSpatialKernelRadius',
  'resampledGatherBilateralFilterNumSamples',
  'resampledGatherBilateralFilterDepthWeightScale',
  'resampledGatherBilateralFilterNormalAngleThresholdScale',
  'resampledGatherBilateralFilterStrongBlurVarianceThreshold',
  'resampledGatherNearOcclusion',
  'resampledGatherNearOcclusionMaxScreenTraceFraction',
]

/** Every `resampledGather*` setting. */
const RESERVOIRS: readonly string[] = [
  'resampledGatherDownsampleFactor',
  'resampledGatherFixedJitterIndex',
  'resampledGatherTemporalResampling',
  'resampledGatherValidateTemporalReservoirsEveryNFrames',
  'resampledGatherTemporalResamplingResetHistory',
  'resampledGatherSpatialResampling',
  'resampledGatherSpatialResamplingNumPasses',
  'resampledGatherSpatialResamplingNumSamples',
  'resampledGatherSpatialResamplingKernelRadius',
  'resampledGatherResamplingAngleThreshold',
  'resampledGatherResamplingDepthErrorThreshold',
  'resampledGatherSpatialResamplingOcclusionScreenTraceDistance',
  'resampledGatherMaxRayIntensity',
  'resampledGatherUpsampleMethod',
  'resampledGatherUpsampleKernelSize',
  'resampledGatherUpsampleNumSamples',
  'resampledGatherTemporal',
  'resampledGatherClearHistoryEveryFrame',
  'resampledGatherTemporalDistanceThreshold',
  'resampledGatherTemporalMaxFramesAccumulated',
  'resampledGatherBilateralFilter',
  'resampledGatherBilateralFilterSpatialKernelRadius',
  'resampledGatherBilateralFilterNumSamples',
  'resampledGatherBilateralFilterDepthWeightScale',
  'resampledGatherBilateralFilterNormalAngleThresholdScale',
  'resampledGatherBilateralFilterStrongBlurVarianceThreshold',
  'resampledGatherNearOcclusion',
  'resampledGatherNearOcclusionMaxScreenTraceFraction',
]

/** What only the view probes pass reads (`indirectSourceOf(rt) === 'probes'`). */
const PROBE_PASS: readonly string[] = [
  'viewProbeAdaptiveFraction',
  'viewProbeGatherScale',
  'viewProbeScreenTraces',
  'viewProbeImportanceSampling',
  'viewProbeSpatialFilter',
  'viewProbeSpatialFilterPasses',
  'viewProbeSpatialFilterKernel',
  'viewProbeMaxRayIntensity',
  'viewProbeTemporal',
  'viewProbeAmortizedTracing',
  'viewProbeAmortizedTracingPeriod',
  'viewProbeClearHistoryEveryFrame',
  'viewProbeDebugForceTracesMoving',
  'viewProbeDownsampleFactor',
  'viewProbeTracingResolution',
  'viewProbeNumAdaptiveProbes',
  'viewProbeIrradianceFormat',
  'viewProbeMaxFramesAccumulated',
  'viewProbeMaxRayDirections',
  'viewProbeExtraAmbientOcclusion',
  'viewProbeExtraAmbientOcclusionMaxDistance',
  'viewProbeExtraAmbientOcclusionExponent',
  'viewProbeGatherNumMips',
  'viewProbeMaterialAO',
  'viewProbeNearBounce',
  'viewProbeNearBounceMaxScreenFraction',
  'viewProbeNearBounceMaxRayIntensity',
  'viewProbeNearBounceHistoryDepthTestRelativeThickness',
  'viewProbeOcclusionClampScale',
  'viewProbeIntegrateDownsampleFactor',
  'viewProbeIntegrationTileClassification',
  'viewProbeScreenTracesMinimumOccupancy',
  'viewProbeScreenTracesHZBTraversal',
  'viewProbeFilteringWaveOps',
  'viewProbeDiffuseIntegralMethod',
  'viewProbeMinTraceDistance',
  'viewProbeInterpolationDepthWeight',
  'viewProbeInterpolationDepthWeightForFoliage',
  'viewProbeInterpolationDepthWeightFallback',
  'viewProbeHistoryDistanceThreshold',
  'viewProbeHistoryDistanceThresholdForFoliage',
  'viewProbeNormalThreshold',
  'viewProbeRelativeSpeedThreshold',
  'viewProbeFastUpdateFraction',
  'viewProbeMaxFastUpdate',
  'viewProbeImportanceIncomingLighting',
  'viewProbeRadianceHistory',
  'viewProbeMinPdfToTrace',
  'viewProbeSpatialFilterPositionWeightScale',
  'viewProbeSpatialFilterMaxHitAngle',
  'viewProbeDisocclusionMaxFrames',
  'viewProbeDisocclusionFraction',
  'viewProbeHistoryDepthTestThickness',
  'viewProbeRelativeDepthThickness',
  'viewProbeMaxIterations',
  'viewProbeCacheReprojectionRadiusScale',
  'viewProbeCacheFramesToKeepProbes',
  'viewProbeCacheMipmaps',
  'viewProbeCacheSkyVisibility',
  'viewProbeCacheSupersampleTileBrdfThreshold',
  'viewProbeHardwareRayTracingBias',
  'viewProbeHardwareRayTracingNormalBias',
  'viewProbeNearOcclusionHardwareRayTracing',
  'viewProbeNearOcclusionHardwareRayTracingNormalBias',
  'viewProbeHardwareRayTracingHairBias',
  'viewProbeSkipFoliageHits',
  'viewProbeSkipHairHits',
  'viewProbeSkipUnlitHits',
  'viewProbeScreenTracesHairBias',
  'viewProbeThicknessCertaintySteps',
  'viewProbeTwoSidedFoliageBackfaceDiffuse',
  'viewProbeHeightFogOnGI',
  'viewProbeMaxRoughnessToEvaluateRoughSpecular',
  'viewProbeMaxRoughnessToEvaluateRoughSpecularForFoliage',
  'viewProbeFixedJitterIndex',
]

/** What a gather other than the screen's own reads. */
const GATHERED: readonly string[] = [
  'viewProbeAdaptiveFraction',
  'viewProbeGatherScale',
  'viewProbeScreenTraces',
  'viewProbeImportanceSampling',
  'viewProbeSpatialFilter',
  'viewProbeSpatialFilterPasses',
  'viewProbeSpatialFilterKernel',
  'viewProbeMaxRayIntensity',
  'viewProbeTemporal',
  'viewProbeAmortizedTracing',
  'viewProbeAmortizedTracingPeriod',
  'viewProbeClearHistoryEveryFrame',
  'viewProbeDebugForceTracesMoving',
  'viewProbeDownsampleFactor',
  'viewProbeTracingResolution',
  'viewProbeNumAdaptiveProbes',
  'viewProbeIrradianceFormat',
  'viewProbeMaxFramesAccumulated',
  'viewProbeMaxRayDirections',
  'viewProbeExtraAmbientOcclusion',
  'viewProbeExtraAmbientOcclusionMaxDistance',
  'viewProbeExtraAmbientOcclusionExponent',
  'viewProbeGatherNumMips',
  'viewProbeMaterialAO',
  'viewProbeNearBounce',
  'viewProbeNearBounceMaxScreenFraction',
  'viewProbeNearBounceMaxRayIntensity',
  'viewProbeNearBounceHistoryDepthTestRelativeThickness',
  'viewProbeOcclusionClampScale',
  'viewProbeIntegrateDownsampleFactor',
  'viewProbeIntegrationTileClassification',
  'viewProbeScreenTracesMinimumOccupancy',
  'viewProbeScreenTracesHZBTraversal',
  'viewProbeFilteringWaveOps',
  'viewProbeDiffuseIntegralMethod',
  'viewProbeMinTraceDistance',
  'viewProbeInterpolationDepthWeight',
  'viewProbeInterpolationDepthWeightForFoliage',
  'viewProbeInterpolationDepthWeightFallback',
  'viewProbeHistoryDistanceThreshold',
  'viewProbeHistoryDistanceThresholdForFoliage',
  'viewProbeNormalThreshold',
  'viewProbeRelativeSpeedThreshold',
  'viewProbeFastUpdateFraction',
  'viewProbeMaxFastUpdate',
  'viewProbeImportanceIncomingLighting',
  'viewProbeRadianceHistory',
  'viewProbeMinPdfToTrace',
  'viewProbeSpatialFilterPositionWeightScale',
  'viewProbeSpatialFilterMaxHitAngle',
  'viewProbeDisocclusionMaxFrames',
  'viewProbeDisocclusionFraction',
  'viewProbeHistoryDepthTestThickness',
  'viewProbeRelativeDepthThickness',
  'viewProbeMaxIterations',
  'viewProbeCacheReprojectionRadiusScale',
  'viewProbeCacheFramesToKeepProbes',
  'viewProbeCacheSupersampleTileBrdfThreshold',
  'viewProbeCacheMipmaps',
  'viewProbeCacheSkyVisibility',
  'viewProbeHardwareRayTracingBias',
  'viewProbeHardwareRayTracingNormalBias',
  'viewProbeNearOcclusionHardwareRayTracing',
  'viewProbeNearOcclusionHardwareRayTracingNormalBias',
  'viewProbeHardwareRayTracingHairBias',
  'viewProbeSkipFoliageHits',
  'viewProbeSkipHairHits',
  'viewProbeSkipUnlitHits',
  'viewProbeScreenTracesHairBias',
  'viewProbeThicknessCertaintySteps',
  'viewProbeTwoSidedFoliageBackfaceDiffuse',
  'viewProbeHeightFogOnGI',
  'viewProbeMaxRoughnessToEvaluateRoughSpecular',
  'viewProbeMaxRoughnessToEvaluateRoughSpecularForFoliage',
  'viewProbeFixedJitterIndex',
  'probeCacheIrradianceProbeOffsetMode',
  'resampledGatherDownsampleFactor',
  'resampledGatherFixedJitterIndex',
  'resampledGatherTemporalResampling',
  'resampledGatherValidateTemporalReservoirsEveryNFrames',
  'resampledGatherTemporalResamplingResetHistory',
  'resampledGatherSpatialResampling',
  'resampledGatherSpatialResamplingNumPasses',
  'resampledGatherSpatialResamplingNumSamples',
  'resampledGatherSpatialResamplingKernelRadius',
  'resampledGatherResamplingAngleThreshold',
  'resampledGatherResamplingDepthErrorThreshold',
  'resampledGatherSpatialResamplingOcclusionScreenTraceDistance',
  'resampledGatherMaxRayIntensity',
  'resampledGatherUpsampleMethod',
  'resampledGatherUpsampleKernelSize',
  'resampledGatherUpsampleNumSamples',
  'resampledGatherTemporal',
  'resampledGatherClearHistoryEveryFrame',
  'resampledGatherTemporalDistanceThreshold',
  'resampledGatherTemporalMaxFramesAccumulated',
  'resampledGatherBilateralFilter',
  'resampledGatherBilateralFilterSpatialKernelRadius',
  'resampledGatherBilateralFilterNumSamples',
  'resampledGatherBilateralFilterDepthWeightScale',
  'resampledGatherBilateralFilterNormalAngleThresholdScale',
  'resampledGatherBilateralFilterStrongBlurVarianceThreshold',
  'resampledGatherNearOcclusion',
  'resampledGatherNearOcclusionMaxScreenTraceFraction',
]

/** The probes traced a share an image, and the images of their turn. */
const AMORTIZED: readonly string[] = [
  'viewProbeAmortizedTracing',
  'viewProbeAmortizedTracingPeriod',
]

/**
 * A pixel's history holds two images or more: the frames over the square root of the speed, used up
 * to 8, round to two (`sharesOf`, `sdk-core/src/bounce/viewProbeResolve.ts`).
 */
const HOLDS_TWO_FRAMES = any(
  above('viewProbeMaxFramesAccumulated', 4),
  ...[2, 3, 4].map(frames =>
    all(
      equals('viewProbeMaxFramesAccumulated', frames),
      atMost('viewProbeUpdateSpeed', (frames / 1.5) ** 2),
    ),
  ),
)

/** The quality from which a probe asked for `side` rays a side traces sixteen: the next power of two of nine. */
const sixteenFrom = (side: number) => atLeast('viewProbeQuality', (9 / side) ** 2)

/**
 * The probes trace the sixteen rays a side the gather is held to (`resolveViewProbes`,
 * `sdk-core/src/bounce/viewProbeResolve.ts`): the level's side, or the one written, times the
 * quality's square root.
 */
const TRACES_SIXTEEN = any(
  all(
    equals('viewProbeTracingResolution', -1),
    any(sixteenFrom(8), all(equals('viewProbes', 'cinematic'), sixteenFrom(16))),
  ),
  ...Array.from({ length: 16 }, (_, index) =>
    all(equals('viewProbeTracingResolution', index + 1), sixteenFrom(index + 1)),
  ),
)

/** The table's order is what a row quotes: a root comes before what hangs from it. */
export const INDIRECT_LIGHT_GATES: readonly Gate[] = [
  // `sdk-browser/src/lighting/bounce/viewProbes/cast.ts`: `rt.bounce.wanted && wantsContractLighting(rt) && drawsLit(rt.run.diagnostic) && levelDraws(rt)`.
  { fields: GI, when: BOUNCE_ON, reason: reason('bounceOn') },
  // `sdk-browser/src/frame/render/encodeLights.ts`: `const probes = bounce.wanted ? bounce.probes : undefined`; `screen/frame.ts`: `if (!viewProbesCast(rt)) {`.
  { fields: GI, when: differs('viewProbes', 'off'), reason: reason('viewProbesNotOff') },
  // Same two guards as above (`screen/cast.ts`, `encodeLights.ts`); the translucent marking is also read where `translucentLightVolumeMarkVoxels` is on.
  {
    fields: [
      'viewProbeTranslucencyReflectionsMarkDownsampleFactor',
      'viewProbeTranslucencyReflectionsHizOcclusionTest',
    ],
    when: any(on('translucentLightVolumeMarkVoxels'), all(BOUNCE_ON, differs('viewProbes', 'off'))),
    reason: reason('bounceOrMarkVoxels'),
  },

  // `sdk-core/src/bounce/viewProbeOptions.ts`: `gatedFlag('viewProbeHardwareRayTracing', true, 'rayTracingAllowed')`; `settingRules.ts`: `held[rule.gatedBy] === false`.
  {
    fields: [
      'viewProbeHardwareRayTracing',
      'viewProbeCacheHardwareRayTracing',
      'viewProbeNearOcclusionHardwareRayTracing',
      'visualizeHardwareRayTracing',
    ],
    when: RAY_TRACING_ON,
    reason: reason('rayTracingAllowedOn'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/traceSceneWgsl.ts`: `if(spFlag(SP_FLAG_SCENE_TRACES)){march=spMarch(`; `cast.ts`: `values.viewProbeSceneTraces && values.viewProbeHardwareRayTracing`.
  {
    fields: [
      'viewProbeMinTraceDistance',
      'viewProbeHardwareRayTracing',
      'viewProbeHardwareRayTracingBias',
      'viewProbeHardwareRayTracingNormalBias',
      'viewProbeHardwareRayTracingHairBias',
    ],
    when: SCENE_TRACES_ON,
    reason: reason('viewProbeSceneTracesOn'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/frame.ts`: `const rays = castsThroughTriangles(settings.values)`; `traceTracedWgsl.ts`: `var rayBias=sp.traced.x;`.
  {
    fields: [
      'viewProbeHardwareRayTracingBias',
      'viewProbeHardwareRayTracingNormalBias',
      'viewProbeHardwareRayTracingHairBias',
    ],
    when: on('viewProbeHardwareRayTracing'),
    reason: reason('viewProbeHardwareRayTracingOn'),
  },

  // `sdk-browser/src/lighting/bounce/viewProbes/cast.ts`: `if (tracing.globalIlluminationMethod === 'screen' && tracing.screenGiLevel > 0) return 'screen'`.
  {
    fields: GATHERED,
    when: any(differs('globalIlluminationMethod', 'screen'), below('screenGiLevel', 1)),
    reason: reason('globalIlluminationNotScreen'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/cast.ts`: `return method === 'reservoirs' &&`; `preLight.ts`: `if (source === 'reservoirs') return encodeResampledGather(rt, device, encoder)`.
  {
    fields: RESERVOIRS,
    when: equals('finalGatherAlgorithm', 'reservoirs'),
    reason: reason('finalGatherAlgorithmIsReservoirs'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/cast.ts`: `) => values.viewProbeSceneTraces && values.viewProbeHardwareRayTracing`: else the gather falls back on the view probes.
  {
    fields: RESERVOIRS,
    when: SCENE_TRACES_ON,
    reason: reason('viewProbeSceneTracesOn'),
  },
  // Same line of `screen/cast.ts` as above.
  {
    fields: RESERVOIRS,
    when: on('viewProbeHardwareRayTracing'),
    reason: reason('viewProbeHardwareRayTracingOn'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/cast.ts`: `if (method === 'diffuseGrid') return 'field'`; `diffuseGrid/cache.ts`: `settings.finalGather === 'diffuseGrid' && settings.enabled`.
  {
    fields: ['probeCacheIrradianceProbeOffsetMode', 'diffuseGridAdaptivePlacementFeedbackTileSize'],
    when: equals('finalGatherAlgorithm', 'diffuseGrid'),
    reason: reason('finalGatherAlgorithmIsDiffuseGrid'),
  },
  // `sdk-browser/src/lighting/bounce/diffuseGrid/gatherWgsl.ts`: `let feedback=adaptive&&all(`.
  {
    fields: ['diffuseGridAdaptivePlacementFeedbackTileSize'],
    when: on('diffuseGridAdaptivePlacement'),
    reason: reason('diffuseGridAdaptivePlacementOn'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/cast.ts`: `bounceLitImage(rt) && indirectSourceOf(rt) === 'probes'`; a reservoirs gather without its traces falls back on the probes.
  {
    fields: PROBE_PASS,
    when: any(
      equals('finalGatherAlgorithm', 'viewProbes'),
      all(
        equals('finalGatherAlgorithm', 'reservoirs'),
        any(off('viewProbeSceneTraces'), off('viewProbeHardwareRayTracing')),
      ),
    ),
    reason: reason('finalGatherViewProbes'),
  },
  // `sdk-browser/src/lighting/bounce/pool/pool.ts`: `if (surfaceMarks && surface.probes) surfaceMarks.probeMarks.dispatch(pass, surface.probes)` `else if (surfaceMarks && surface.depth) ...imageMarks`: the probes mark the cells while they run.
  {
    fields: ['viewProbeMarkDownsampleFactor', 'viewProbeInterpolateDownsampleFactor'],
    when: differs('finalGatherAlgorithm', 'viewProbes'),
    reason: reason('finalGatherNotViewProbes'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/sceneDebug/frame.ts`: `if (!counters?.reader.ready || !screen?.image) return next`: no view probes, nothing drawn.
  {
    fields: [
      'viewProbeGatherDebug',
      'viewProbeTileDebugMode',
      'viewProbeGatherDebugProbePlacement',
      'viewProbeGatherVisualizeTraces',
    ],
    when: any(
      equals('finalGatherAlgorithm', 'viewProbes'),
      all(
        equals('finalGatherAlgorithm', 'reservoirs'),
        any(off('viewProbeSceneTraces'), off('viewProbeHardwareRayTracing')),
      ),
    ),
    reason: reason('probeViewsNeedProbes'),
  },
  // `sdk-core/src/bounce/viewProbeOptions.ts`: `const values = reference ? { ...asked, ...REFERENCE_MODE_VALUES } : asked`.
  {
    fields: [
      'viewProbeImportanceSampling',
      'viewProbeSpatialFilter',
      'viewProbeCache',
      'viewProbeNearOcclusion',
      'viewProbeDiffuseIntegralMethod',
      'viewProbeDownsampleFactor',
      'viewProbeTracingResolution',
      'viewProbeGatherScale',
      'viewProbeAmortizedTracing',
      'viewProbeAmortizedTracingPeriod',
    ],
    when: off('viewProbeExactMode'),
    reason: reason('viewProbeExactModeOff'),
  },
  // `sdk-core/src/bounce/viewProbeOptions.ts`: `const bentNormal = values.viewProbeBentNormal && knobs.bentNormal && occlusion`; the `high` level forbids both.
  {
    fields: ['viewProbeBentNormal', 'viewProbeTwoSidedFoliageBackfaceDiffuse'],
    when: differs('viewProbes', 'high'),
    reason: reason('viewProbesAboveHigh'),
  },

  // `sdk-browser/src/lighting/bounce/viewProbes/modeFlags.ts`: `flagIf(image.screen && values.viewProbeScreenTraces, F.screenTraces) |`.
  {
    fields: [
      'viewProbeMaxIterations',
      'viewProbeRelativeDepthThickness',
      'viewProbeHistoryDepthTestThickness',
      'viewProbeScreenTracesMinimumOccupancy',
      'viewProbeScreenTracesHZBTraversal',
      'viewProbeSkipFoliageHits',
      'viewProbeSkipHairHits',
      'viewProbeSkipUnlitHits',
      'viewProbeScreenTracesHairBias',
      'viewProbeThicknessCertaintySteps',
    ],
    when: on('viewProbeScreenTraces'),
    reason: reason('viewProbeScreenTracesOn'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/traceWgsl.ts`: `spScreenTraceFixed(probe,pixel,spRayDirection(atlas,t,index),noise,at)`: the fixed-step trace reads none of the four.
  {
    fields: [
      'viewProbeMaxIterations',
      'viewProbeRelativeDepthThickness',
      'viewProbeScreenTracesMinimumOccupancy',
      'viewProbeThicknessCertaintySteps',
    ],
    when: on('viewProbeScreenTracesHZBTraversal'),
    reason: reason('viewProbeScreenTracesHZBTraversalOn'),
  },
  // `sdk-core/src/bounce/viewProbeOptions.ts`: `thicknessCertaintySteps: values.viewProbeSkipFoliageHits`, forced to 0.
  {
    fields: ['viewProbeThicknessCertaintySteps'],
    when: off('viewProbeSkipFoliageHits'),
    reason: reason('viewProbeSkipFoliageHitsOff'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/traceWgsl.ts`: `if((probe.foliage&&dot(probe.N,d)<0.0)||(probe.hair&&spF...`: the hair hits are skipped while the switch is on.
  {
    fields: ['viewProbeScreenTracesHairBias'],
    when: off('viewProbeSkipHairHits'),
    reason: reason('viewProbeSkipHairHitsOff'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/modeFlags.ts`: `flagIf(image.history && values.viewProbeTemporal, F.temporal) |`.
  {
    fields: [
      'viewProbeMaxFramesAccumulated',
      'viewProbeHistoryDistanceThreshold',
      'viewProbeHistoryDistanceThresholdForFoliage',
      'viewProbeNormalThreshold',
      'viewProbeFastUpdateFraction',
      'viewProbeMaxFastUpdate',
      'viewProbeOcclusionClampScale',
      ...AMORTIZED,
    ],
    when: on('viewProbeTemporal'),
    reason: reason('viewProbeTemporalOn'),
  },
  // `sdk-browser/src/modules/bounce/viewProbes/frame.ts`, `historyKept`: `!settings.values.viewProbeClearHistoryEveryFrame &&`; `params.ts`: `image.history && amortized ? tracePeriod : 0`.
  {
    fields: AMORTIZED,
    when: off('viewProbeClearHistoryEveryFrame'),
    reason: reason('viewProbeClearHistoryEveryFrameOff'),
  },
  // `sdk-core/src/bounce/viewProbeResolve.ts`: `Math.min(values.viewProbeAmortizedTracingPeriod, maxFramesAccumulated)`.
  { fields: AMORTIZED, when: HOLDS_TWO_FRAMES, reason: reason('viewProbeFramesHeldTwo') },
  // `sdk-core/src/bounce/viewProbeResolve.ts`: `...sharesOf(values, casts, speed, gatherResolution > tracingResolution)`.
  {
    fields: AMORTIZED,
    when: any(below('viewProbeGatherScale', 1.5), TRACES_SIXTEEN),
    reason: reason('viewProbeGatherScaleUnder15'),
  },
  // `sdk-core/src/bounce/viewProbeResolve.ts`: `tracePeriod: amortized`.
  {
    fields: ['viewProbeAmortizedTracingPeriod'],
    when: on('viewProbeAmortizedTracing'),
    reason: reason('viewProbeAmortizedTracingOn'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/encode.ts`: `if (settings.values.viewProbeImportanceSampling)`.
  {
    fields: [
      'viewProbeImportanceIncomingLighting',
      'viewProbeRadianceHistory',
      'viewProbeMinPdfToTrace',
    ],
    when: on('viewProbeImportanceSampling'),
    reason: reason('viewProbeImportanceSamplingOn'),
  },
  // `sdk-core/src/bounce/viewProbeOptions.ts`: `values.viewProbeImportanceSampling && values.viewProbeImportanceIncomingLighting,`.
  {
    fields: ['viewProbeRadianceHistory'],
    when: on('viewProbeImportanceIncomingLighting'),
    reason: reason('viewProbeImportanceIncomingLightingOn'),
  },
  // `sdk-core/src/bounce/viewProbeOptions.ts`: `values.viewProbeSpatialFilter && values.viewProbeSpatialFilterKernel > 0`.
  {
    fields: [
      'viewProbeSpatialFilterPasses',
      'viewProbeSpatialFilterKernel',
      'viewProbeSpatialFilterPositionWeightScale',
      'viewProbeSpatialFilterMaxHitAngle',
      'viewProbeDisocclusionMaxFrames',
      'viewProbeDisocclusionFraction',
    ],
    when: on('viewProbeSpatialFilter'),
    reason: reason('viewProbeSpatialFilterOn'),
  },
  // Same line of `viewProbeOptions.ts`: `viewProbeSpatialFilterKernel > 0`.
  {
    fields: [
      'viewProbeSpatialFilterPositionWeightScale',
      'viewProbeSpatialFilterMaxHitAngle',
      'viewProbeDisocclusionMaxFrames',
      'viewProbeDisocclusionFraction',
    ],
    when: above('viewProbeSpatialFilterKernel', 0),
    reason: reason('viewProbeSpatialFilterKernelAbove0'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/encode.ts`: `for (let k = 0; k < settings.spatialFilterPasses; k++)`.
  {
    fields: [
      'viewProbeSpatialFilterPositionWeightScale',
      'viewProbeSpatialFilterMaxHitAngle',
      'viewProbeDisocclusionMaxFrames',
      'viewProbeDisocclusionFraction',
    ],
    when: above('viewProbeSpatialFilterPasses', 0),
    reason: reason('viewProbeSpatialFilterPassesAbove0'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/modeFlags.ts`: `flagIf(values.viewProbeDisocclusionMaxFrames > 0, F.disocclusion) |`.
  {
    fields: ['viewProbeDisocclusionFraction'],
    when: above('viewProbeDisocclusionMaxFrames', 0),
    reason: reason('viewProbeDisocclusionMaxFramesAbove0'),
  },
  // `sdk-core/src/bounce/viewProbeOptions.ts`: `? clamp(values.viewProbeIntegrateDownsampleFactor, 1, 2)`, else 1.
  {
    fields: ['viewProbeIntegrateDownsampleFactor'],
    when: on('viewProbeIntegrationTileClassification'),
    reason: reason('viewProbeIntegrationTileClassificationOn'),
  },
  // `sdk-core/src/bounce/viewProbeOptions.ts`: `extraAo: casts && values.viewProbeExtraAmbientOcclusion,`.
  {
    fields: ['viewProbeExtraAmbientOcclusionMaxDistance', 'viewProbeExtraAmbientOcclusionExponent'],
    when: on('viewProbeExtraAmbientOcclusion'),
    reason: reason('viewProbeExtraAmbientOcclusionOn'),
  },

  // `sdk-core/src/bounce/viewProbeOptions.ts`: `const searchesOcclusion = (switchedOn: boolean, intensity: number) => switchedOn && intensity > 0`.
  {
    fields: [
      'viewProbeOcclusionTemporal',
      'viewProbeBentNormal',
      'viewProbeOcclusionVisibilityBitmask',
      'viewProbeOcclusionHorizonSearch',
      'viewProbeNearBounce',
      'viewProbeOcclusionSlopeCompareToleranceScale',
      'viewProbeOcclusionSteps',
      'viewProbeOcclusionForegroundFraction',
      'viewProbeOcclusionClampScale',
      'viewProbeOcclusionFoliageStrength',
      'viewProbeNearOcclusionApplyDuringIntegration',
      'viewProbeNearOcclusionDownsampleFactor',
      'viewProbeOcclusionSlices',
      'viewProbeOcclusionForegroundPower',
      'viewProbeOcclusionPyramid',
      'viewProbeNearOcclusionHardwareRayTracing',
      'viewProbeNearOcclusionHardwareRayTracingNormalBias',
      'resampledGatherNearOcclusion',
      'resampledGatherNearOcclusionMaxScreenTraceFraction',
      'diffuseGridNearOcclusionRadius',
    ],
    when: on('viewProbeNearOcclusion'),
    reason: reason('viewProbeNearOcclusionOn'),
  },
  // `sdk-core/src/contracts/ambientOcclusionOptions.ts`: `return settings.withViewProbes && !nearOcclusion ? 'probes' : 'none'`: the ambient occlusion reads the same intensity.
  {
    fields: ['viewProbeOcclusionIntensity'],
    when: any(on('viewProbeNearOcclusion'), on('ambientOcclusionWithViewProbes')),
    reason: reason('occlusionOrAmbient'),
  },
  // Same `searchesOcclusion` line: `intensity > 0`.
  {
    fields: [
      'viewProbeOcclusionTemporal',
      'viewProbeBentNormal',
      'viewProbeOcclusionVisibilityBitmask',
      'viewProbeOcclusionHorizonSearch',
      'viewProbeNearBounce',
      'viewProbeOcclusionSlopeCompareToleranceScale',
      'viewProbeOcclusionSteps',
      'viewProbeOcclusionForegroundFraction',
      'viewProbeOcclusionClampScale',
      'viewProbeOcclusionFoliageStrength',
      'viewProbeNearOcclusionApplyDuringIntegration',
      'viewProbeNearOcclusionDownsampleFactor',
      'viewProbeOcclusionSlices',
      'viewProbeOcclusionForegroundPower',
      'viewProbeOcclusionPyramid',
      'viewProbeNearOcclusionHardwareRayTracing',
      'viewProbeNearOcclusionHardwareRayTracingNormalBias',
      'resampledGatherNearOcclusion',
      'resampledGatherNearOcclusionMaxScreenTraceFraction',
      'diffuseGridNearOcclusionRadius',
    ],
    when: above('viewProbeOcclusionIntensity', 0),
    reason: reason('viewProbeOcclusionIntensityAbove0'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/occlusionWgsl.ts`: `...(shape.rays > 0 ? [SP_STOCHASTIC_AO(shape)] : [])`: off, the kernel takes the stochastic hemisphere.
  {
    fields: [
      'viewProbeOcclusionSlices',
      'viewProbeOcclusionSteps',
      'viewProbeOcclusionForegroundFraction',
      'viewProbeOcclusionForegroundPower',
      'viewProbeOcclusionPyramid',
      'viewProbeOcclusionVisibilityBitmask',
      'viewProbeNearBounce',
    ],
    when: on('viewProbeOcclusionHorizonSearch'),
    reason: reason('viewProbeOcclusionHorizonSearchOn'),
  },
  // `sdk-core/src/bounce/viewProbeOptions.ts`: `values.viewProbeOcclusionHorizonSearch ? 0 : pixelRaysOf(values)`.
  {
    fields: ['viewProbeOcclusionSlopeCompareToleranceScale'],
    when: off('viewProbeOcclusionHorizonSearch'),
    reason: reason('viewProbeOcclusionHorizonSearchOff'),
  },
  // `sdk-core/src/bounce/viewProbeOptions.ts`: `!values.viewProbeOcclusionVisibilityBitmask &&`; `occlusionWgsl.ts`: `${shape.bitmask ? SP_SLICE_BITMASK_WGSL : spSliceHorizons(shape)}`.
  {
    fields: ['viewProbeOcclusionForegroundPower', 'viewProbeNearBounce'],
    when: off('viewProbeOcclusionVisibilityBitmask'),
    reason: reason('viewProbeOcclusionVisibilityBitmaskOff'),
  },
  // `sdk-core/src/bounce/viewProbeOptions.ts`: `values.viewProbeNearBounce &&`.
  {
    fields: [
      'viewProbeNearBounceMaxScreenFraction',
      'viewProbeNearBounceMaxRayIntensity',
      'viewProbeNearBounceHistoryDepthTestRelativeThickness',
    ],
    when: on('viewProbeNearBounce'),
    reason: reason('viewProbeNearBounceOn'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/temporalWgsl.ts`: `if(occluded&&spFlag(SP_FLAG_OCCLUSION_TEMPORAL)&&sp.occlusion.w>0.0){`.
  {
    fields: ['viewProbeOcclusionClampScale'],
    when: on('viewProbeOcclusionTemporal'),
    reason: reason('viewProbeOcclusionTemporalOn'),
  },
  // `sdk-core/src/bounce/viewProbeOptions.ts`: `return values.viewProbeOcclusionTemporal ? requested : 1`, unless the occlusion is applied during the integration.
  {
    fields: ['viewProbeNearOcclusionDownsampleFactor'],
    when: any(on('viewProbeOcclusionTemporal'), on('viewProbeNearOcclusionApplyDuringIntegration')),
    reason: reason('viewProbeOcclusionTemporalOn'),
  },
  // The clamp scale is not read either while the occlusion is applied during the integration (audit, « Lissage temporel de l'occlusion »).
  {
    fields: ['viewProbeOcclusionClampScale'],
    when: off('viewProbeNearOcclusionApplyDuringIntegration'),
    reason: reason('viewProbeNearOcclusionApplyDuringIntegrationOff'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/occlusionTriangles.ts`: `if (!settings.occlusionTriangles) return undefined`.
  {
    fields: ['viewProbeNearOcclusionHardwareRayTracingNormalBias'],
    when: on('viewProbeNearOcclusionHardwareRayTracing'),
    reason: reason('viewProbeNearOcclusionHardwareRayTracingOn'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/occlusionOnly.ts`: `base.occlusion && base.values.resampledGatherNearOcclusion && reservoirReach(base, width) >= 1`.
  {
    fields: ['resampledGatherNearOcclusionMaxScreenTraceFraction'],
    when: on('resampledGatherNearOcclusion'),
    reason: reason('resampledGatherNearOcclusionOn'),
  },

  // `sdk-browser/src/lighting/bounce/cache/probeCache.ts`: `if (!now.probeCache) return release(state)`; `screen/frame.ts`: `cache: !!cacheViews && settings.probeCache,`.
  {
    fields: [
      'viewProbeCacheReprojectionRadiusScale',
      'viewProbeCacheFramesToKeepProbes',
      'viewProbeCacheMipmaps',
      'viewProbeCacheSkyVisibility',
      'viewProbeCacheSupersampleTileBrdfThreshold',
    ],
    when: on('viewProbeCache'),
    reason: reason('viewProbeCacheOn'),
  },
  // `sdk-browser/src/lighting/bounce/cache/probeCache.ts`: `if (!now.probeCache) return release(state)`, kept alive by the field (`diffuseGrid/shape.ts`: `probeCache: true,`) or the translucents' own (`translucentBounce/cacheShape.ts`).
  {
    fields: [
      'viewProbeCacheUpdate',
      'viewProbeCacheForceFullUpdate',
      'viewProbeCacheTemporaryAtlasDownsampleFactor',
      'viewProbeCacheSpatialFilter',
      'viewProbeCacheSortTraceTiles',
      'viewProbeCacheFilterHitAngle',
      'viewProbeCacheTraceTiles',
      'viewProbeCacheDownsampleDistance',
      'viewProbeCacheSupersampleDistance',
      'viewProbeCacheHardwareRayTracing',
    ],
    when: any(
      on('viewProbeCache'),
      all(
        on('translucentBounce'),
        on('translucentBounceProbeCache'),
        off('translucentBounceShareProbeCacheWithOpaque'),
      ),
      equals('finalGatherAlgorithm', 'diffuseGrid'),
    ),
    reason: reason('viewProbeCacheOn'),
  },
  // `sdk-browser/src/lighting/bounce/cache/probeCache.ts`: `if (filtered) {`; `cacheFilterWgsl.ts`: `return 1.0-saturate(angle/cache.filterAngle);`.
  {
    fields: ['viewProbeCacheFilterHitAngle'],
    when: on('viewProbeCacheSpatialFilter'),
    reason: reason('viewProbeCacheSpatialFilterOn'),
  },
  // `sdk-browser/src/lighting/bounce/cache/probeCache.ts`: `if (!pending || !kernels || !groups || settings?.cache.tiles !== 'automatic') return false`.
  {
    fields: ['viewProbeCacheSupersampleTileBrdfThreshold'],
    when: equals('viewProbeCacheTraceTiles', 'automatic'),
    reason: reason('viewProbeCacheTraceTilesIsAutomatic'),
  },
  // `sdk-core/src/bounce/viewProbeOptions.ts`: `? translucentMarkSettings(values, 1 / values.viewProbeTranslucencyReflectionsClipmapFadeSize)`.
  {
    fields: ['viewProbeTranslucencyReflectionsClipmapFadeSize'],
    when: on('viewProbeTranslucencyReflectionsProbeCache'),
    reason: reason('viewProbeTranslucencyReflectionsProbeCacheOn'),
  },
  // `sdk-browser/src/blend/radianceMark.ts`: `const settings = cache.translucentMark ?? translucentMarkSettings(values, 1)`; the voxel marking reads both as well.
  {
    fields: [
      'viewProbeTranslucencyReflectionsMarkDownsampleFactor',
      'viewProbeTranslucencyReflectionsHizOcclusionTest',
    ],
    when: any(
      on('viewProbeTranslucencyReflectionsProbeCache'),
      on('translucentLightVolumeMarkVoxels'),
    ),
    reason: reason('viewProbeTranslucencyReflectionsProbeCacheOn'),
  },
  // `sdk-browser/src/lighting/reflections/rayLightWgsl.ts`: `if(!reflectionDone(REFLECTION_HEIGHT_FOG)){return rgb;}`.
  {
    fields: ['viewProbeHeightFogOnGI'],
    when: on('reflectionHeightFog'),
    reason: reason('reflectionHeightFogOn'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/commonWgsl.ts`: `if(!skyLightApplied()||all(sp.leak.xyz<=vec3f(0.0))){return vec3f(0.0);}`.
  {
    fields: ['viewProbeSkylightLeakingRoughness', 'viewProbeFullSkylightLeakingDistance'],
    when: above('reflectionSkylightLeaking', 0),
    reason: reason('reflectionSkylightLeakingAbove0'),
  },

  // `sdk-browser/src/lighting/bounce/resampledGather/frame.ts`: `const temporal = values.resampledGatherTemporalResampling`.
  {
    fields: [
      'resampledGatherValidateTemporalReservoirsEveryNFrames',
      'resampledGatherTemporalResamplingResetHistory',
    ],
    when: on('resampledGatherTemporalResampling'),
    reason: reason('resampledGatherTemporalResamplingOn'),
  },
  // `sdk-browser/src/lighting/bounce/resampledGather/frame.ts`: `const passes = values.resampledGatherSpatialResampling`.
  {
    fields: [
      'resampledGatherSpatialResamplingNumPasses',
      'resampledGatherSpatialResamplingNumSamples',
      'resampledGatherSpatialResamplingKernelRadius',
      'resampledGatherSpatialResamplingOcclusionScreenTraceDistance',
    ],
    when: on('resampledGatherSpatialResampling'),
    reason: reason('resampledGatherSpatialResamplingOn'),
  },
  // `sdk-browser/src/lighting/bounce/resampledGather/resampleWgsl.ts`: `let samples=u32(rs.spatial.z);`, read in the spatial kernel, run once per pass.
  {
    fields: [
      'resampledGatherSpatialResamplingNumSamples',
      'resampledGatherSpatialResamplingKernelRadius',
      'resampledGatherSpatialResamplingOcclusionScreenTraceDistance',
    ],
    when: above('resampledGatherSpatialResamplingNumPasses', 0),
    reason: reason('resampledGatherSpatialResamplingNumPassesAbove0'),
  },
  // `sdk-browser/src/lighting/bounce/resampledGather/resampleWgsl.ts`: `if(h.depth>0.0&&depthError<rs.threshold.x&&dot(r.surface,h.surface)>rs.threshold.y){`, in both resamplings.
  {
    fields: [
      'resampledGatherResamplingAngleThreshold',
      'resampledGatherResamplingDepthErrorThreshold',
    ],
    when: any(on('resampledGatherTemporalResampling'), on('resampledGatherSpatialResampling')),
    reason: reason('reservoirResamplings'),
  },
  // `sdk-browser/src/lighting/bounce/resampledGather/imageWgsl.ts`: `if(method==0u){` (jitteredBilinear, spiral, passthrough): only the spiral takes a sample count.
  {
    fields: ['resampledGatherUpsampleNumSamples'],
    when: equals('resampledGatherUpsampleMethod', 'spiral'),
    reason: reason('resampledGatherUpsampleMethodIsSpiral'),
  },
  // Same `imageWgsl.ts` method switch: the passthrough takes no kernel.
  {
    fields: ['resampledGatherUpsampleKernelSize'],
    when: differs('resampledGatherUpsampleMethod', 'passthrough'),
    reason: reason('resampledGatherUpsampleMethodNotPassthrough'),
  },
  // `sdk-browser/src/lighting/bounce/resampledGather/frame.ts`: `const accumulates = values.resampledGatherTemporal`.
  {
    fields: [
      'resampledGatherClearHistoryEveryFrame',
      'resampledGatherTemporalDistanceThreshold',
      'resampledGatherTemporalMaxFramesAccumulated',
    ],
    when: on('resampledGatherTemporal'),
    reason: reason('resampledGatherTemporalOn'),
  },
  // `sdk-browser/src/lighting/bounce/resampledGather/frame.ts`: `if (r.values.resampledGatherBilateralFilter) {`.
  {
    fields: [
      'resampledGatherBilateralFilterSpatialKernelRadius',
      'resampledGatherBilateralFilterNumSamples',
      'resampledGatherBilateralFilterDepthWeightScale',
      'resampledGatherBilateralFilterNormalAngleThresholdScale',
      'resampledGatherBilateralFilterStrongBlurVarianceThreshold',
    ],
    when: on('resampledGatherBilateralFilter'),
    reason: reason('resampledGatherBilateralFilterOn'),
  },

  // `sdk-core/src/contracts/meshFieldTraceOptions.ts`: `values.meshFieldTrace &&`; `screen/meshStage.ts`: `) => sceneTraces && !traced && trace.enabled && trace.viewProbes`.
  {
    fields: [
      'meshFieldTraceAllow',
      'meshFieldDetailTraces',
      'viewProbeMeshFieldTrace',
      'reflectionMeshFieldTrace',
      'meshFieldTraceDistance',
      'meshFieldTraceEndDistance',
      'meshFieldTraceAverageCulledCount',
      'meshFieldTraceRadiusThreshold',
      'meshFieldTraceNotCoveredExpandSurfaceScale',
      'meshFieldTraceNotCoveredMinStepScale',
      'meshFieldTraceDitheredTransparencyStepThreshold',
      'meshFieldTraceCullGridPixelSize',
      'meshFieldTraceCullGridLogZScale',
      'meshFieldTraceCullGridLogZOffset',
      'meshFieldTraceCullGridZScale',
    ],
    when: on('meshFieldTrace'),
    reason: reason('meshFieldTraceOn'),
  },
  // Same `enabled` condition of `meshFieldTraceOptions.ts`: `meshFieldTraceAllow`.
  {
    fields: [
      'viewProbeMeshFieldTrace',
      'reflectionMeshFieldTrace',
      'meshFieldTraceDistance',
      'meshFieldTraceEndDistance',
      'meshFieldTraceAverageCulledCount',
      'meshFieldTraceRadiusThreshold',
      'meshFieldTraceNotCoveredExpandSurfaceScale',
      'meshFieldTraceNotCoveredMinStepScale',
      'meshFieldTraceDitheredTransparencyStepThreshold',
      'meshFieldTraceCullGridPixelSize',
      'meshFieldTraceCullGridLogZScale',
      'meshFieldTraceCullGridLogZOffset',
      'meshFieldTraceCullGridZScale',
    ],
    when: on('meshFieldTraceAllow'),
    reason: reason('meshFieldTraceAllowOn'),
  },
  // Same `enabled` condition of `meshFieldTraceOptions.ts`: `meshFieldDetailTraces`.
  {
    fields: [
      'viewProbeMeshFieldTrace',
      'reflectionMeshFieldTrace',
      'meshFieldTraceDistance',
      'meshFieldTraceEndDistance',
      'meshFieldTraceAverageCulledCount',
      'meshFieldTraceRadiusThreshold',
      'meshFieldTraceNotCoveredExpandSurfaceScale',
      'meshFieldTraceNotCoveredMinStepScale',
      'meshFieldTraceDitheredTransparencyStepThreshold',
      'meshFieldTraceCullGridPixelSize',
      'meshFieldTraceCullGridLogZScale',
      'meshFieldTraceCullGridLogZOffset',
      'meshFieldTraceCullGridZScale',
    ],
    when: on('meshFieldDetailTraces'),
    reason: reason('meshFieldDetailTracesOn'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/frame.ts`: `if (!wantsMeshStage(trace, settings.values.viewProbeSceneTraces, traced)) return undefined`; `reflections/trace/meshes.ts`: `sceneTraces && trace.enabled && trace.reflections`.
  {
    fields: ['viewProbeMeshFieldTrace', 'reflectionMeshFieldTrace'],
    when: SCENE_TRACES_ON,
    reason: reason('viewProbeSceneTracesOn'),
  },

  // `sdk-browser/src/lighting/surfaceAtlas/sceneDebug/probeTables.ts`: `traces: values.viewProbeGatherVisualizeTraces || mode === 'view-probe-traces',`.
  {
    fields: ['viewProbeGatherVisualizeTracesFreeze', 'showTracesInText'],
    when: any(
      on('viewProbeGatherVisualizeTraces'),
      lineIs('debug.diagnosticView', { equals: 'view-probe-traces' }),
    ),
    reason: reason('viewProbeGatherVisualizeTracesOn'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/sceneDebug/probeTables.ts`: `(values.visualizeMode > 0 && isSceneMode(values.visualizeMode)),`.
  {
    fields: [
      'visualizeSurfaceAtlasFeedback',
      'visualizeSceneTraceProbeCache',
      'showFineSurface',
      'showTraceDistanceMin',
      'showTraceDistanceMax',
      'visualizeHardwareRayTracing',
      'showCullingMode',
    ],
    when: any(
      above('visualizeMode', 0),
      lineIs('debug.diagnosticView', { equals: 'scene-visualization' }),
    ),
    reason: reason('visualizeModeShown'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/sceneDebug/probeTables.ts`: `tracesTonemapped: !values.showTracesInText || values.showToneMapped,`.
  {
    fields: ['showToneMapped'],
    when: any(
      above('visualizeMode', 0),
      lineIs('debug.diagnosticView', { equals: 'scene-visualization' }),
      all(on('viewProbeGatherVisualizeTraces'), on('showTracesInText')),
    ),
    reason: reason('visualizeModeShown'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/sceneDebug/sceneVisualize.ts`: `view.sceneSurfaceAtlasFeedback && VISUALIZE_LAST_USED_MODES.includes(each.mode)`.
  {
    fields: ['visualizeSurfaceAtlasFeedback'],
    when: among('visualizeMode', [18, 19]),
    reason: reason('visualizeModeLastUsed'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/sceneDebug/hardware/hardware.ts`: `culling: view.sceneCulling,`, inside `if (view.sceneHardware) {`.
  {
    fields: ['showCullingMode'],
    when: on('visualizeHardwareRayTracing'),
    reason: reason('visualizeHardwareRayTracingOn'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/sceneDebug/frame.ts`: `if (probeView.radianceProbes) {`.
  {
    fields: ['probeCacheVisualizeRadiusScale', 'probeCacheVisualizeClipmapIndex'],
    when: any(
      above('probeCacheVisualize', 0),
      lineIs('debug.diagnosticView', { equals: 'probe-cache-probes' }),
    ),
    reason: reason('probeCacheVisualizeShown'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/sceneDebug/probeTables.ts`: `traces: values.viewProbeGatherVisualizeTraces || mode === 'view-probe-traces'`, and the shader print only draws these.
  {
    fields: ['viewProbeGatherVisualizeTracesFreeze', 'showTracesInText'],
    when: any(
      on('viewProbeGatherVisualizeTraces'),
      lineIs('debug.diagnosticView', { equals: 'view-probe-traces' }),
    ),
    reason: reason('viewProbeGatherVisualizeTracesOn'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/params.ts`: `let fixed = lighting >= 0 ? lighting : stateIndex`: the stochastic index wins.
  {
    fields: ['viewProbeFixedStateFrameIndex'],
    when: below('randomLightingFrozenFrame', 0),
    reason: reason('randomLightingFrozenFrameOff'),
  },
]
