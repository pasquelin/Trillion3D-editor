import { above, all, among, any, below, differs, equals, lineIs, off, on } from '../conditions'
import { reasonIn, type Gate } from '../gate'
import { BOUNCE_ON, RAY_TRACING_ON, SCENE_TRACES_ON } from './facts'

/**
 * `bounce` (World) and `screenProbes`, Rendering › Indirect Light, and what hangs from them: the three
 * ways to gather the light, the probes' own passes, the caches, the diagnostics. Paths are under
 * `.engine/packages/`.
 */

const reason = reasonIn('indirectLight')

/** The 166 settings only the dynamic global illumination reads: the family but six read elsewhere and the diagnostics, two more read by the translucent marking. */
const GI: readonly string[] = [
  'screenProbeQuality',
  'screenProbeUpdateSpeed',
  'screenProbeAdaptiveFraction',
  'screenProbeGatherScale',
  'screenProbeScreenTraces',
  'screenProbeImportanceSampling',
  'screenProbeSpatialFilter',
  'screenProbeSpatialFilterPasses',
  'screenProbeSpatialFilterKernel',
  'screenProbeMaxRayIntensity',
  'screenProbeTemporal',
  'screenProbeClearHistoryEveryFrame',
  'screenProbeReferenceMode',
  'screenProbeDebugForceTracesMoving',
  'screenProbeDownsampleFactor',
  'screenProbeTracingResolution',
  'screenProbeNumAdaptiveProbes',
  'screenProbeFullResolutionJitterWidth',
  'screenProbeOcclusionSlices',
  'screenProbeOcclusionForegroundPower',
  'screenProbeOcclusionPyramid',
  'screenProbeIrradianceFormat',
  'screenProbeMaxFramesAccumulated',
  'screenProbeMaxRayDirections',
  'screenProbeTemporalFilterProbes',
  'screenProbeTemporalFilterProbesHistoryWeight',
  'screenProbeExtraAmbientOcclusion',
  'screenProbeExtraAmbientOcclusionMaxDistance',
  'screenProbeExtraAmbientOcclusionExponent',
  'screenProbeGatherNumMips',
  'screenProbeMaterialAO',
  'screenProbeShortRangeOcclusion',
  'screenProbeOcclusionIntensity',
  'screenProbeOcclusionTemporal',
  'screenProbeBentNormal',
  'screenProbeOcclusionVisibilityBitmask',
  'screenProbeOcclusionHorizonSearch',
  'screenProbeShortRangeGI',
  'screenProbeShortRangeGIMaxScreenFraction',
  'screenProbeShortRangeGIMaxRayIntensity',
  'screenProbeShortRangeGIHistoryDepthTestRelativeThickness',
  'screenProbeOcclusionSlopeCompareToleranceScale',
  'screenProbeOcclusionSteps',
  'screenProbeOcclusionForegroundFraction',
  'screenProbeOcclusionMaxAlbedo',
  'screenProbeOcclusionClampScale',
  'screenProbeOcclusionFoliageStrength',
  'screenProbeShortRangeAOApplyDuringIntegration',
  'screenProbeShortRangeAODownsampleFactor',
  'screenProbeIntegrateDownsampleFactor',
  'screenProbeIntegrationTileClassification',
  'screenProbeScreenTracesMinimumOccupancy',
  'screenProbeScreenTracesHZBTraversal',
  'screenProbeFilteringWaveOps',
  'screenProbeDiffuseIntegralMethod',
  'screenProbeMinTraceDistance',
  'screenProbeInterpolationDepthWeight',
  'screenProbeInterpolationDepthWeightForFoliage',
  'screenProbeInterpolationDepthWeightFallback',
  'screenProbeHistoryDistanceThreshold',
  'screenProbeHistoryDistanceThresholdForFoliage',
  'screenProbeRejectBasedOnNormal',
  'screenProbeNormalThreshold',
  'screenProbeRelativeSpeedThreshold',
  'screenProbeFastUpdateFraction',
  'screenProbeMaxFastUpdate',
  'screenProbeFastUpdateClamp',
  'screenProbeImportanceIncomingLighting',
  'screenProbeProbeRadianceHistory',
  'screenProbeMinPdfToTrace',
  'screenProbeSpatialFilterPositionWeightScale',
  'screenProbeSpatialFilterMaxHitAngle',
  'screenProbeDisocclusionMaxFrames',
  'screenProbeDisocclusionFraction',
  'screenProbeHistoryDepthTestThickness',
  'screenProbeRelativeDepthThickness',
  'screenProbeMaxIterations',
  'screenProbeRadianceCacheUpdate',
  'screenProbeRadianceCacheForceFullUpdate',
  'screenProbeRadianceCacheReprojectionRadiusScale',
  'screenProbeRadianceCacheFramesToKeepProbes',
  'screenProbeRadianceCacheTemporaryAtlasDownsampleFactor',
  'screenProbeMarkDownsampleFactor',
  'screenProbeInterpolateDownsampleFactor',
  'screenProbeTranslucencyReflectionsRadianceCache',
  'screenProbeTranslucencyReflectionsClipmapFadeSize',
  'screenProbeRadianceCacheSpatialFilter',
  'screenProbeRadianceCacheSortTraceTiles',
  'screenProbeRadianceCacheFilterHitAngle',
  'screenProbeRadianceCacheTraceTiles',
  'screenProbeRadianceCacheSupersampleTileBrdfThreshold',
  'screenProbeRadianceCacheDownsampleDistance',
  'screenProbeRadianceCacheSupersampleDistance',
  'screenProbeRadianceCacheMipmaps',
  'screenProbeRadianceCacheSkyVisibility',
  'screenProbeRadianceCacheHardwareRayTracing',
  'screenProbeHardwareRayTracing',
  'screenProbeHardwareRayTracingBias',
  'screenProbeHardwareRayTracingNormalBias',
  'screenProbeShortRangeAOHardwareRayTracing',
  'screenProbeShortRangeAOHardwareRayTracingNormalBias',
  'screenProbeHardwareRayTracingHairBias',
  'screenProbeSkipFoliageHits',
  'screenProbeSkipHairHits',
  'screenProbeSkipUnlitHits',
  'screenProbeScreenTracesHairBias',
  'screenProbeThicknessScaleWithoutField',
  'screenProbeThicknessCertaintySteps',
  'screenProbeTwoSidedFoliageBackfaceDiffuse',
  'screenProbeSkylightLeakingRoughness',
  'screenProbeFullSkylightLeakingDistance',
  'screenProbeHeightFogOnGI',
  'screenProbeMaxRoughnessToEvaluateRoughSpecular',
  'screenProbeMaxRoughnessToEvaluateRoughSpecularForFoliage',
  'screenProbeFixedJitterIndex',
  'screenProbeFixedStateFrameIndex',
  'stochasticLightingFixedStateFrameIndex',
  'finalGatherMethod',
  'irradianceFieldNumClipmaps',
  'irradianceFieldClipmapWorldExtent',
  'irradianceFieldClipmapDistributionBase',
  'irradianceFieldNumProbesToTraceBudget',
  'irradianceFieldGridResolution',
  'irradianceFieldProbeResolution',
  'irradianceFieldIrradianceProbeResolution',
  'irradianceFieldOcclusionProbeResolution',
  'irradianceFieldNumMipmaps',
  'irradianceFieldProbeAtlasResolutionInProbes',
  'irradianceFieldProbeOcclusionBias',
  'irradianceFieldShortRangeAORadius',
  'irradianceFieldInterpolateDownsampleFactor',
  'irradianceFieldMarkProbesDownsampleFactor',
  'irradianceFieldAdaptivePlacement',
  'irradianceFieldAdaptivePlacementFeedbackTileSize',
  'radianceCacheIrradianceProbeOffsetMode',
  'irradianceFieldMaxRoughnessToEvaluateRoughSpecular',
  'reservoirGatherDownsampleFactor',
  'reservoirGatherFixedJitterIndex',
  'reservoirGatherTemporalResampling',
  'reservoirGatherValidateTemporalReservoirsEveryNFrames',
  'reservoirGatherTemporalResamplingResetHistory',
  'reservoirGatherSpatialResampling',
  'reservoirGatherSpatialResamplingNumPasses',
  'reservoirGatherSpatialResamplingNumSamples',
  'reservoirGatherSpatialResamplingKernelRadius',
  'reservoirGatherResamplingAngleThreshold',
  'reservoirGatherResamplingDepthErrorThreshold',
  'reservoirGatherSpatialResamplingOcclusionScreenTraceDistance',
  'reservoirGatherMaxRayIntensity',
  'reservoirGatherUpsampleMethod',
  'reservoirGatherUpsampleKernelSize',
  'reservoirGatherUpsampleNumSamples',
  'reservoirGatherTemporal',
  'reservoirGatherClearHistoryEveryFrame',
  'reservoirGatherTemporalDistanceThreshold',
  'reservoirGatherTemporalMaxFramesAccumulated',
  'reservoirGatherBilateralFilter',
  'reservoirGatherBilateralFilterSpatialKernelRadius',
  'reservoirGatherBilateralFilterNumSamples',
  'reservoirGatherBilateralFilterDepthWeightScale',
  'reservoirGatherBilateralFilterNormalAngleThresholdScale',
  'reservoirGatherBilateralFilterStrongBlurVarianceThreshold',
  'reservoirGatherShortRangeAO',
  'reservoirGatherShortRangeAOMaxScreenTraceFraction',
]

/** Every `reservoirGather*` setting. */
const RESERVOIRS: readonly string[] = [
  'reservoirGatherDownsampleFactor',
  'reservoirGatherFixedJitterIndex',
  'reservoirGatherTemporalResampling',
  'reservoirGatherValidateTemporalReservoirsEveryNFrames',
  'reservoirGatherTemporalResamplingResetHistory',
  'reservoirGatherSpatialResampling',
  'reservoirGatherSpatialResamplingNumPasses',
  'reservoirGatherSpatialResamplingNumSamples',
  'reservoirGatherSpatialResamplingKernelRadius',
  'reservoirGatherResamplingAngleThreshold',
  'reservoirGatherResamplingDepthErrorThreshold',
  'reservoirGatherSpatialResamplingOcclusionScreenTraceDistance',
  'reservoirGatherMaxRayIntensity',
  'reservoirGatherUpsampleMethod',
  'reservoirGatherUpsampleKernelSize',
  'reservoirGatherUpsampleNumSamples',
  'reservoirGatherTemporal',
  'reservoirGatherClearHistoryEveryFrame',
  'reservoirGatherTemporalDistanceThreshold',
  'reservoirGatherTemporalMaxFramesAccumulated',
  'reservoirGatherBilateralFilter',
  'reservoirGatherBilateralFilterSpatialKernelRadius',
  'reservoirGatherBilateralFilterNumSamples',
  'reservoirGatherBilateralFilterDepthWeightScale',
  'reservoirGatherBilateralFilterNormalAngleThresholdScale',
  'reservoirGatherBilateralFilterStrongBlurVarianceThreshold',
  'reservoirGatherShortRangeAO',
  'reservoirGatherShortRangeAOMaxScreenTraceFraction',
]

/** What only the screen probes pass reads (`indirectSourceOf(rt) === 'probes'`). */
const PROBE_PASS: readonly string[] = [
  'screenProbeAdaptiveFraction',
  'screenProbeGatherScale',
  'screenProbeScreenTraces',
  'screenProbeImportanceSampling',
  'screenProbeSpatialFilter',
  'screenProbeSpatialFilterPasses',
  'screenProbeSpatialFilterKernel',
  'screenProbeMaxRayIntensity',
  'screenProbeTemporal',
  'screenProbeClearHistoryEveryFrame',
  'screenProbeDebugForceTracesMoving',
  'screenProbeDownsampleFactor',
  'screenProbeTracingResolution',
  'screenProbeNumAdaptiveProbes',
  'screenProbeFullResolutionJitterWidth',
  'screenProbeIrradianceFormat',
  'screenProbeMaxFramesAccumulated',
  'screenProbeMaxRayDirections',
  'screenProbeTemporalFilterProbes',
  'screenProbeTemporalFilterProbesHistoryWeight',
  'screenProbeExtraAmbientOcclusion',
  'screenProbeExtraAmbientOcclusionMaxDistance',
  'screenProbeExtraAmbientOcclusionExponent',
  'screenProbeGatherNumMips',
  'screenProbeMaterialAO',
  'screenProbeShortRangeGI',
  'screenProbeShortRangeGIMaxScreenFraction',
  'screenProbeShortRangeGIMaxRayIntensity',
  'screenProbeShortRangeGIHistoryDepthTestRelativeThickness',
  'screenProbeOcclusionClampScale',
  'screenProbeIntegrateDownsampleFactor',
  'screenProbeIntegrationTileClassification',
  'screenProbeScreenTracesMinimumOccupancy',
  'screenProbeScreenTracesHZBTraversal',
  'screenProbeFilteringWaveOps',
  'screenProbeDiffuseIntegralMethod',
  'screenProbeMinTraceDistance',
  'screenProbeInterpolationDepthWeight',
  'screenProbeInterpolationDepthWeightForFoliage',
  'screenProbeInterpolationDepthWeightFallback',
  'screenProbeHistoryDistanceThreshold',
  'screenProbeHistoryDistanceThresholdForFoliage',
  'screenProbeRejectBasedOnNormal',
  'screenProbeNormalThreshold',
  'screenProbeRelativeSpeedThreshold',
  'screenProbeFastUpdateFraction',
  'screenProbeMaxFastUpdate',
  'screenProbeFastUpdateClamp',
  'screenProbeImportanceIncomingLighting',
  'screenProbeProbeRadianceHistory',
  'screenProbeMinPdfToTrace',
  'screenProbeSpatialFilterPositionWeightScale',
  'screenProbeSpatialFilterMaxHitAngle',
  'screenProbeDisocclusionMaxFrames',
  'screenProbeDisocclusionFraction',
  'screenProbeHistoryDepthTestThickness',
  'screenProbeRelativeDepthThickness',
  'screenProbeMaxIterations',
  'screenProbeRadianceCacheReprojectionRadiusScale',
  'screenProbeRadianceCacheFramesToKeepProbes',
  'screenProbeRadianceCacheMipmaps',
  'screenProbeRadianceCacheSkyVisibility',
  'screenProbeRadianceCacheSupersampleTileBrdfThreshold',
  'screenProbeHardwareRayTracingBias',
  'screenProbeHardwareRayTracingNormalBias',
  'screenProbeShortRangeAOHardwareRayTracing',
  'screenProbeShortRangeAOHardwareRayTracingNormalBias',
  'screenProbeHardwareRayTracingHairBias',
  'screenProbeSkipFoliageHits',
  'screenProbeSkipHairHits',
  'screenProbeSkipUnlitHits',
  'screenProbeScreenTracesHairBias',
  'screenProbeThicknessCertaintySteps',
  'screenProbeTwoSidedFoliageBackfaceDiffuse',
  'screenProbeHeightFogOnGI',
  'screenProbeMaxRoughnessToEvaluateRoughSpecular',
  'screenProbeMaxRoughnessToEvaluateRoughSpecularForFoliage',
  'screenProbeFixedJitterIndex',
]

/** What a gather other than the screen's own reads. */
const GATHERED: readonly string[] = [
  'screenProbeAdaptiveFraction',
  'screenProbeGatherScale',
  'screenProbeScreenTraces',
  'screenProbeImportanceSampling',
  'screenProbeSpatialFilter',
  'screenProbeSpatialFilterPasses',
  'screenProbeSpatialFilterKernel',
  'screenProbeMaxRayIntensity',
  'screenProbeTemporal',
  'screenProbeClearHistoryEveryFrame',
  'screenProbeDebugForceTracesMoving',
  'screenProbeDownsampleFactor',
  'screenProbeTracingResolution',
  'screenProbeNumAdaptiveProbes',
  'screenProbeFullResolutionJitterWidth',
  'screenProbeIrradianceFormat',
  'screenProbeMaxFramesAccumulated',
  'screenProbeMaxRayDirections',
  'screenProbeTemporalFilterProbes',
  'screenProbeTemporalFilterProbesHistoryWeight',
  'screenProbeExtraAmbientOcclusion',
  'screenProbeExtraAmbientOcclusionMaxDistance',
  'screenProbeExtraAmbientOcclusionExponent',
  'screenProbeGatherNumMips',
  'screenProbeMaterialAO',
  'screenProbeShortRangeGI',
  'screenProbeShortRangeGIMaxScreenFraction',
  'screenProbeShortRangeGIMaxRayIntensity',
  'screenProbeShortRangeGIHistoryDepthTestRelativeThickness',
  'screenProbeOcclusionClampScale',
  'screenProbeIntegrateDownsampleFactor',
  'screenProbeIntegrationTileClassification',
  'screenProbeScreenTracesMinimumOccupancy',
  'screenProbeScreenTracesHZBTraversal',
  'screenProbeFilteringWaveOps',
  'screenProbeDiffuseIntegralMethod',
  'screenProbeMinTraceDistance',
  'screenProbeInterpolationDepthWeight',
  'screenProbeInterpolationDepthWeightForFoliage',
  'screenProbeInterpolationDepthWeightFallback',
  'screenProbeHistoryDistanceThreshold',
  'screenProbeHistoryDistanceThresholdForFoliage',
  'screenProbeRejectBasedOnNormal',
  'screenProbeNormalThreshold',
  'screenProbeRelativeSpeedThreshold',
  'screenProbeFastUpdateFraction',
  'screenProbeMaxFastUpdate',
  'screenProbeFastUpdateClamp',
  'screenProbeImportanceIncomingLighting',
  'screenProbeProbeRadianceHistory',
  'screenProbeMinPdfToTrace',
  'screenProbeSpatialFilterPositionWeightScale',
  'screenProbeSpatialFilterMaxHitAngle',
  'screenProbeDisocclusionMaxFrames',
  'screenProbeDisocclusionFraction',
  'screenProbeHistoryDepthTestThickness',
  'screenProbeRelativeDepthThickness',
  'screenProbeMaxIterations',
  'screenProbeRadianceCacheReprojectionRadiusScale',
  'screenProbeRadianceCacheFramesToKeepProbes',
  'screenProbeRadianceCacheSupersampleTileBrdfThreshold',
  'screenProbeRadianceCacheMipmaps',
  'screenProbeRadianceCacheSkyVisibility',
  'screenProbeHardwareRayTracingBias',
  'screenProbeHardwareRayTracingNormalBias',
  'screenProbeShortRangeAOHardwareRayTracing',
  'screenProbeShortRangeAOHardwareRayTracingNormalBias',
  'screenProbeHardwareRayTracingHairBias',
  'screenProbeSkipFoliageHits',
  'screenProbeSkipHairHits',
  'screenProbeSkipUnlitHits',
  'screenProbeScreenTracesHairBias',
  'screenProbeThicknessCertaintySteps',
  'screenProbeTwoSidedFoliageBackfaceDiffuse',
  'screenProbeHeightFogOnGI',
  'screenProbeMaxRoughnessToEvaluateRoughSpecular',
  'screenProbeMaxRoughnessToEvaluateRoughSpecularForFoliage',
  'screenProbeFixedJitterIndex',
  'radianceCacheIrradianceProbeOffsetMode',
  'reservoirGatherDownsampleFactor',
  'reservoirGatherFixedJitterIndex',
  'reservoirGatherTemporalResampling',
  'reservoirGatherValidateTemporalReservoirsEveryNFrames',
  'reservoirGatherTemporalResamplingResetHistory',
  'reservoirGatherSpatialResampling',
  'reservoirGatherSpatialResamplingNumPasses',
  'reservoirGatherSpatialResamplingNumSamples',
  'reservoirGatherSpatialResamplingKernelRadius',
  'reservoirGatherResamplingAngleThreshold',
  'reservoirGatherResamplingDepthErrorThreshold',
  'reservoirGatherSpatialResamplingOcclusionScreenTraceDistance',
  'reservoirGatherMaxRayIntensity',
  'reservoirGatherUpsampleMethod',
  'reservoirGatherUpsampleKernelSize',
  'reservoirGatherUpsampleNumSamples',
  'reservoirGatherTemporal',
  'reservoirGatherClearHistoryEveryFrame',
  'reservoirGatherTemporalDistanceThreshold',
  'reservoirGatherTemporalMaxFramesAccumulated',
  'reservoirGatherBilateralFilter',
  'reservoirGatherBilateralFilterSpatialKernelRadius',
  'reservoirGatherBilateralFilterNumSamples',
  'reservoirGatherBilateralFilterDepthWeightScale',
  'reservoirGatherBilateralFilterNormalAngleThresholdScale',
  'reservoirGatherBilateralFilterStrongBlurVarianceThreshold',
  'reservoirGatherShortRangeAO',
  'reservoirGatherShortRangeAOMaxScreenTraceFraction',
]

/** The table's order is what a row quotes: a root comes before what hangs from it. */
export const INDIRECT_LIGHT_GATES: readonly Gate[] = [
  // `sdk-browser/src/lighting/bounce/screen/cast.ts`: `rt.bounce.wanted && wantsContractLighting(rt) && drawsLit(rt.run.diagnostic) && levelDraws(rt)`.
  { fields: GI, when: BOUNCE_ON, reason: reason('bounceOn') },
  // `sdk-browser/src/frame/render/encodeLights.ts`: `const probes = bounce.wanted ? bounce.probes : undefined`; `screen/frame.ts`: `if (!screenProbesCast(rt)) {`.
  { fields: GI, when: differs('screenProbes', 'off'), reason: reason('screenProbesNotOff') },
  // Same two guards as above (`screen/cast.ts`, `encodeLights.ts`); the translucent marking is also read where `translucencyVolumeMarkVoxels` is on.
  {
    fields: [
      'screenProbeTranslucencyReflectionsMarkDownsampleFactor',
      'screenProbeTranslucencyReflectionsHizOcclusionTest',
    ],
    when: any(on('translucencyVolumeMarkVoxels'), all(BOUNCE_ON, differs('screenProbes', 'off'))),
    reason: reason('bounceOrMarkVoxels'),
  },

  // `sdk-core/src/bounce/screenProbeOptions.ts`: `gatedFlag('screenProbeHardwareRayTracing', true, 'rayTracingEnable')`; `settingRules.ts`: `held[rule.gatedBy] === false`.
  {
    fields: [
      'screenProbeHardwareRayTracing',
      'screenProbeRadianceCacheHardwareRayTracing',
      'screenProbeShortRangeAOHardwareRayTracing',
      'visualizeHardwareRayTracing',
    ],
    when: RAY_TRACING_ON,
    reason: reason('rayTracingEnableOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/traceSceneWgsl.ts`: `if(spFlag(SP_FLAG_SCENE_TRACES)){march=spMarch(`; `cast.ts`: `values.screenProbeSceneTraces && values.screenProbeHardwareRayTracing`.
  {
    fields: [
      'screenProbeMinTraceDistance',
      'screenProbeHardwareRayTracing',
      'screenProbeHardwareRayTracingBias',
      'screenProbeHardwareRayTracingNormalBias',
      'screenProbeHardwareRayTracingHairBias',
    ],
    when: SCENE_TRACES_ON,
    reason: reason('screenProbeSceneTracesOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/frame.ts`: `const rays = castsThroughTriangles(settings.values)`; `traceTracedWgsl.ts`: `var rayBias=sp.traced.x;`.
  {
    fields: [
      'screenProbeHardwareRayTracingBias',
      'screenProbeHardwareRayTracingNormalBias',
      'screenProbeHardwareRayTracingHairBias',
    ],
    when: on('screenProbeHardwareRayTracing'),
    reason: reason('screenProbeHardwareRayTracingOn'),
  },

  // `sdk-browser/src/lighting/bounce/screen/cast.ts`: `if (tracing.globalIlluminationMethod === 'screen' && tracing.screenGiLevel > 0) return 'screen'`.
  {
    fields: GATHERED,
    when: any(differs('globalIlluminationMethod', 'screen'), below('screenGiLevel', 1)),
    reason: reason('globalIlluminationNotScreen'),
  },
  // `sdk-browser/src/lighting/bounce/screen/cast.ts`: `return method === 'reservoirs' &&`; `preLight.ts`: `if (source === 'reservoirs') return encodeReservoirGather(rt, device, encoder)`.
  {
    fields: RESERVOIRS,
    when: equals('finalGatherMethod', 'reservoirs'),
    reason: reason('finalGatherMethodIsReservoirs'),
  },
  // `sdk-browser/src/lighting/bounce/screen/cast.ts`: `) => values.screenProbeSceneTraces && values.screenProbeHardwareRayTracing`: else the gather falls back on the screen probes.
  {
    fields: RESERVOIRS,
    when: SCENE_TRACES_ON,
    reason: reason('screenProbeSceneTracesOn'),
  },
  // Same line of `screen/cast.ts` as above.
  {
    fields: RESERVOIRS,
    when: on('screenProbeHardwareRayTracing'),
    reason: reason('screenProbeHardwareRayTracingOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/cast.ts`: `if (method === 'irradianceField') return 'field'`; `irradianceField/cache.ts`: `settings.finalGather === 'irradianceField' && settings.enabled`.
  {
    fields: [
      'radianceCacheIrradianceProbeOffsetMode',
      'irradianceFieldAdaptivePlacementFeedbackTileSize',
    ],
    when: equals('finalGatherMethod', 'irradianceField'),
    reason: reason('finalGatherMethodIsIrradianceField'),
  },
  // `sdk-browser/src/lighting/bounce/irradianceField/gatherWgsl.ts`: `let feedback=adaptive&&all(`.
  {
    fields: ['irradianceFieldAdaptivePlacementFeedbackTileSize'],
    when: on('irradianceFieldAdaptivePlacement'),
    reason: reason('irradianceFieldAdaptivePlacementOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/cast.ts`: `bounceLitImage(rt) && indirectSourceOf(rt) === 'probes'`; a reservoirs gather without its traces falls back on the probes.
  {
    fields: PROBE_PASS,
    when: any(
      equals('finalGatherMethod', 'screenProbes'),
      all(
        equals('finalGatherMethod', 'reservoirs'),
        any(off('screenProbeSceneTraces'), off('screenProbeHardwareRayTracing')),
      ),
    ),
    reason: reason('finalGatherScreenProbes'),
  },
  // `sdk-browser/src/lighting/bounce/pool/pool.ts`: `if (surfaceMarks && surface.probes) surfaceMarks.probeMarks.dispatch(pass, surface.probes)` `else if (surfaceMarks && surface.depth) ...imageMarks`: the probes mark the cells while they run.
  {
    fields: ['screenProbeMarkDownsampleFactor', 'screenProbeInterpolateDownsampleFactor'],
    when: differs('finalGatherMethod', 'screenProbes'),
    reason: reason('finalGatherNotScreenProbes'),
  },
  // `sdk-browser/src/lighting/surfaceCache/sceneDebug/frame.ts`: `if (!counters?.reader.ready || !screen?.image) return next`: no screen probes, nothing drawn.
  {
    fields: [
      'screenProbeGatherDebug',
      'screenProbeTileDebugMode',
      'screenProbeGatherDebugProbePlacement',
      'screenProbeGatherVisualizeTraces',
    ],
    when: any(
      equals('finalGatherMethod', 'screenProbes'),
      all(
        equals('finalGatherMethod', 'reservoirs'),
        any(off('screenProbeSceneTraces'), off('screenProbeHardwareRayTracing')),
      ),
    ),
    reason: reason('probeViewsNeedProbes'),
  },
  // `sdk-core/src/bounce/screenProbeOptions.ts`: `const values = reference ? { ...asked, ...REFERENCE_MODE_VALUES } : asked`.
  {
    fields: [
      'screenProbeImportanceSampling',
      'screenProbeSpatialFilter',
      'screenProbeTemporalFilterProbes',
      'screenProbeRadianceCache',
      'screenProbeShortRangeOcclusion',
      'screenProbeDiffuseIntegralMethod',
      'screenProbeDownsampleFactor',
      'screenProbeTracingResolution',
      'screenProbeGatherScale',
    ],
    when: off('screenProbeReferenceMode'),
    reason: reason('screenProbeReferenceModeOff'),
  },
  // `sdk-core/src/bounce/screenProbeOptions.ts`: `const bentNormal = values.screenProbeBentNormal && knobs.bentNormal && occlusion`; the `high` level forbids both.
  {
    fields: ['screenProbeBentNormal', 'screenProbeTwoSidedFoliageBackfaceDiffuse'],
    when: differs('screenProbes', 'high'),
    reason: reason('screenProbesAboveHigh'),
  },

  // `sdk-browser/src/lighting/bounce/screen/modeFlags.ts`: `flagIf(image.screen && values.screenProbeScreenTraces, F.screenTraces) |`.
  {
    fields: [
      'screenProbeMaxIterations',
      'screenProbeRelativeDepthThickness',
      'screenProbeHistoryDepthTestThickness',
      'screenProbeScreenTracesMinimumOccupancy',
      'screenProbeScreenTracesHZBTraversal',
      'screenProbeSkipFoliageHits',
      'screenProbeSkipHairHits',
      'screenProbeSkipUnlitHits',
      'screenProbeScreenTracesHairBias',
      'screenProbeThicknessCertaintySteps',
    ],
    when: on('screenProbeScreenTraces'),
    reason: reason('screenProbeScreenTracesOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/traceWgsl.ts`: `spScreenTraceFixed(probe,pixel,spRayDirection(atlas,t,index),noise,at)`: the fixed-step trace reads none of the four.
  {
    fields: [
      'screenProbeMaxIterations',
      'screenProbeRelativeDepthThickness',
      'screenProbeScreenTracesMinimumOccupancy',
      'screenProbeThicknessCertaintySteps',
    ],
    when: on('screenProbeScreenTracesHZBTraversal'),
    reason: reason('screenProbeScreenTracesHZBTraversalOn'),
  },
  // `sdk-core/src/bounce/screenProbeOptions.ts`: `thicknessCertaintySteps: values.screenProbeSkipFoliageHits`, forced to 0.
  {
    fields: ['screenProbeThicknessCertaintySteps'],
    when: off('screenProbeSkipFoliageHits'),
    reason: reason('screenProbeSkipFoliageHitsOff'),
  },
  // `sdk-browser/src/lighting/bounce/screen/traceWgsl.ts`: `if((probe.foliage&&dot(probe.N,d)<0.0)||(probe.hair&&spF...`: the hair hits are skipped while the switch is on.
  {
    fields: ['screenProbeScreenTracesHairBias'],
    when: off('screenProbeSkipHairHits'),
    reason: reason('screenProbeSkipHairHitsOff'),
  },
  // `sdk-browser/src/lighting/bounce/screen/modeFlags.ts`: `flagIf(image.history && values.screenProbeTemporal, F.temporal) |`.
  {
    fields: [
      'screenProbeMaxFramesAccumulated',
      'screenProbeHistoryDistanceThreshold',
      'screenProbeHistoryDistanceThresholdForFoliage',
      'screenProbeRejectBasedOnNormal',
      'screenProbeNormalThreshold',
      'screenProbeFastUpdateFraction',
      'screenProbeMaxFastUpdate',
      'screenProbeFastUpdateClamp',
      'screenProbeOcclusionClampScale',
    ],
    when: on('screenProbeTemporal'),
    reason: reason('screenProbeTemporalOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/historyWgsl.ts`: `if((!spFlag(SP_FLAG_REJECT_NORMAL)||dot(spShadingNormal(kept.x),N)>=sp.scene.z)`.
  {
    fields: ['screenProbeNormalThreshold'],
    when: on('screenProbeRejectBasedOnNormal'),
    reason: reason('screenProbeRejectBasedOnNormalOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/encode.ts`: `if (settings.values.screenProbeImportanceSampling)`.
  {
    fields: [
      'screenProbeImportanceIncomingLighting',
      'screenProbeProbeRadianceHistory',
      'screenProbeMinPdfToTrace',
    ],
    when: on('screenProbeImportanceSampling'),
    reason: reason('screenProbeImportanceSamplingOn'),
  },
  // `sdk-core/src/bounce/screenProbeOptions.ts`: `values.screenProbeImportanceSampling && values.screenProbeImportanceIncomingLighting,`.
  {
    fields: ['screenProbeProbeRadianceHistory'],
    when: on('screenProbeImportanceIncomingLighting'),
    reason: reason('screenProbeImportanceIncomingLightingOn'),
  },
  // `sdk-core/src/bounce/screenProbeOptions.ts`: `values.screenProbeSpatialFilter && values.screenProbeSpatialFilterKernel > 0`.
  {
    fields: [
      'screenProbeSpatialFilterPasses',
      'screenProbeSpatialFilterKernel',
      'screenProbeSpatialFilterPositionWeightScale',
      'screenProbeSpatialFilterMaxHitAngle',
      'screenProbeDisocclusionMaxFrames',
      'screenProbeDisocclusionFraction',
    ],
    when: on('screenProbeSpatialFilter'),
    reason: reason('screenProbeSpatialFilterOn'),
  },
  // Same line of `screenProbeOptions.ts`: `screenProbeSpatialFilterKernel > 0`.
  {
    fields: [
      'screenProbeSpatialFilterPositionWeightScale',
      'screenProbeSpatialFilterMaxHitAngle',
      'screenProbeDisocclusionMaxFrames',
      'screenProbeDisocclusionFraction',
    ],
    when: above('screenProbeSpatialFilterKernel', 0),
    reason: reason('screenProbeSpatialFilterKernelAbove0'),
  },
  // `sdk-browser/src/lighting/bounce/screen/encode.ts`: `for (let k = 0; k < settings.spatialFilterPasses; k++)`.
  {
    fields: [
      'screenProbeSpatialFilterPositionWeightScale',
      'screenProbeSpatialFilterMaxHitAngle',
      'screenProbeDisocclusionMaxFrames',
      'screenProbeDisocclusionFraction',
    ],
    when: above('screenProbeSpatialFilterPasses', 0),
    reason: reason('screenProbeSpatialFilterPassesAbove0'),
  },
  // `sdk-browser/src/lighting/bounce/screen/modeFlags.ts`: `flagIf(values.screenProbeDisocclusionMaxFrames > 0, F.disocclusion) |`.
  {
    fields: ['screenProbeDisocclusionFraction'],
    when: above('screenProbeDisocclusionMaxFrames', 0),
    reason: reason('screenProbeDisocclusionMaxFramesAbove0'),
  },
  // `sdk-core/src/bounce/screenProbeOptions.ts`: `? clamp(values.screenProbeIntegrateDownsampleFactor, 1, 2)`, else 1.
  {
    fields: ['screenProbeIntegrateDownsampleFactor'],
    when: on('screenProbeIntegrationTileClassification'),
    reason: reason('screenProbeIntegrationTileClassificationOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/kernels.ts`: `...(filterProbes && {`: the `probeFilter` kernel, the only reader of `sp.screen.y`.
  {
    fields: ['screenProbeTemporalFilterProbesHistoryWeight'],
    when: on('screenProbeTemporalFilterProbes'),
    reason: reason('screenProbeTemporalFilterProbesOn'),
  },
  // `sdk-core/src/bounce/screenProbeOptions.ts`: `extraAo: casts && values.screenProbeExtraAmbientOcclusion,`.
  {
    fields: [
      'screenProbeExtraAmbientOcclusionMaxDistance',
      'screenProbeExtraAmbientOcclusionExponent',
    ],
    when: on('screenProbeExtraAmbientOcclusion'),
    reason: reason('screenProbeExtraAmbientOcclusionOn'),
  },

  // `sdk-core/src/bounce/screenProbeOptions.ts`: `const searchesOcclusion = (switchedOn: boolean, intensity: number) => switchedOn && intensity > 0`.
  {
    fields: [
      'screenProbeOcclusionTemporal',
      'screenProbeBentNormal',
      'screenProbeOcclusionVisibilityBitmask',
      'screenProbeOcclusionHorizonSearch',
      'screenProbeShortRangeGI',
      'screenProbeOcclusionSlopeCompareToleranceScale',
      'screenProbeOcclusionSteps',
      'screenProbeOcclusionForegroundFraction',
      'screenProbeOcclusionClampScale',
      'screenProbeOcclusionFoliageStrength',
      'screenProbeShortRangeAOApplyDuringIntegration',
      'screenProbeShortRangeAODownsampleFactor',
      'screenProbeOcclusionSlices',
      'screenProbeOcclusionForegroundPower',
      'screenProbeOcclusionPyramid',
      'screenProbeShortRangeAOHardwareRayTracing',
      'screenProbeShortRangeAOHardwareRayTracingNormalBias',
      'reservoirGatherShortRangeAO',
      'reservoirGatherShortRangeAOMaxScreenTraceFraction',
      'irradianceFieldShortRangeAORadius',
    ],
    when: on('screenProbeShortRangeOcclusion'),
    reason: reason('screenProbeShortRangeOcclusionOn'),
  },
  // `sdk-core/src/contracts/ambientOcclusionOptions.ts`: `return settings.withScreenProbes && !shortRange ? 'probes' : 'none'`: the ambient occlusion reads the same intensity.
  {
    fields: ['screenProbeOcclusionIntensity'],
    when: any(on('screenProbeShortRangeOcclusion'), on('ambientOcclusionWithScreenProbes')),
    reason: reason('occlusionOrAmbient'),
  },
  // Same `searchesOcclusion` line: `intensity > 0`.
  {
    fields: [
      'screenProbeOcclusionTemporal',
      'screenProbeBentNormal',
      'screenProbeOcclusionVisibilityBitmask',
      'screenProbeOcclusionHorizonSearch',
      'screenProbeShortRangeGI',
      'screenProbeOcclusionSlopeCompareToleranceScale',
      'screenProbeOcclusionSteps',
      'screenProbeOcclusionForegroundFraction',
      'screenProbeOcclusionClampScale',
      'screenProbeOcclusionFoliageStrength',
      'screenProbeShortRangeAOApplyDuringIntegration',
      'screenProbeShortRangeAODownsampleFactor',
      'screenProbeOcclusionSlices',
      'screenProbeOcclusionForegroundPower',
      'screenProbeOcclusionPyramid',
      'screenProbeShortRangeAOHardwareRayTracing',
      'screenProbeShortRangeAOHardwareRayTracingNormalBias',
      'reservoirGatherShortRangeAO',
      'reservoirGatherShortRangeAOMaxScreenTraceFraction',
      'irradianceFieldShortRangeAORadius',
    ],
    when: above('screenProbeOcclusionIntensity', 0),
    reason: reason('screenProbeOcclusionIntensityAbove0'),
  },
  // `sdk-browser/src/lighting/bounce/screen/occlusionWgsl.ts`: `...(shape.rays > 0 ? [SP_STOCHASTIC_AO(shape)] : [])`: off, the kernel takes the stochastic hemisphere.
  {
    fields: [
      'screenProbeOcclusionSlices',
      'screenProbeOcclusionSteps',
      'screenProbeOcclusionForegroundFraction',
      'screenProbeOcclusionForegroundPower',
      'screenProbeOcclusionPyramid',
      'screenProbeOcclusionVisibilityBitmask',
      'screenProbeShortRangeGI',
    ],
    when: on('screenProbeOcclusionHorizonSearch'),
    reason: reason('screenProbeOcclusionHorizonSearchOn'),
  },
  // `sdk-core/src/bounce/screenProbeOptions.ts`: `values.screenProbeOcclusionHorizonSearch ? 0 : pixelRaysOf(values)`.
  {
    fields: ['screenProbeOcclusionSlopeCompareToleranceScale'],
    when: off('screenProbeOcclusionHorizonSearch'),
    reason: reason('screenProbeOcclusionHorizonSearchOff'),
  },
  // `sdk-core/src/bounce/screenProbeOptions.ts`: `!values.screenProbeOcclusionVisibilityBitmask &&`; `occlusionWgsl.ts`: `${shape.bitmask ? SP_SLICE_BITMASK_WGSL : spSliceHorizons(shape)}`.
  {
    fields: ['screenProbeOcclusionForegroundPower', 'screenProbeShortRangeGI'],
    when: off('screenProbeOcclusionVisibilityBitmask'),
    reason: reason('screenProbeOcclusionVisibilityBitmaskOff'),
  },
  // `sdk-core/src/bounce/screenProbeOptions.ts`: `values.screenProbeShortRangeGI &&`.
  {
    fields: [
      'screenProbeShortRangeGIMaxScreenFraction',
      'screenProbeShortRangeGIMaxRayIntensity',
      'screenProbeShortRangeGIHistoryDepthTestRelativeThickness',
    ],
    when: on('screenProbeShortRangeGI'),
    reason: reason('screenProbeShortRangeGIOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/temporalWgsl.ts`: `if(occluded&&spFlag(SP_FLAG_OCCLUSION_TEMPORAL)&&sp.occlusion.w>0.0){`.
  {
    fields: ['screenProbeOcclusionClampScale'],
    when: on('screenProbeOcclusionTemporal'),
    reason: reason('screenProbeOcclusionTemporalOn'),
  },
  // `sdk-core/src/bounce/screenProbeOptions.ts`: `return values.screenProbeOcclusionTemporal ? requested : 1`, unless the occlusion is applied during the integration.
  {
    fields: ['screenProbeShortRangeAODownsampleFactor'],
    when: any(
      on('screenProbeOcclusionTemporal'),
      on('screenProbeShortRangeAOApplyDuringIntegration'),
    ),
    reason: reason('screenProbeOcclusionTemporalOn'),
  },
  // The clamp scale is not read either while the occlusion is applied during the integration (audit, « Lissage temporel de l'occlusion »).
  {
    fields: ['screenProbeOcclusionClampScale'],
    when: off('screenProbeShortRangeAOApplyDuringIntegration'),
    reason: reason('screenProbeShortRangeAOApplyDuringIntegrationOff'),
  },
  // `sdk-browser/src/lighting/bounce/screen/occlusionTriangles.ts`: `if (!settings.occlusionTriangles) return undefined`.
  {
    fields: ['screenProbeShortRangeAOHardwareRayTracingNormalBias'],
    when: on('screenProbeShortRangeAOHardwareRayTracing'),
    reason: reason('screenProbeShortRangeAOHardwareRayTracingOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/occlusionOnly.ts`: `base.occlusion && base.values.reservoirGatherShortRangeAO && reservoirReach(base, width) >= 1`.
  {
    fields: ['reservoirGatherShortRangeAOMaxScreenTraceFraction'],
    when: on('reservoirGatherShortRangeAO'),
    reason: reason('reservoirGatherShortRangeAOOn'),
  },

  // `sdk-browser/src/lighting/bounce/cache/radianceCache.ts`: `if (!now.radianceCache) return release(state)`; `screen/frame.ts`: `cache: !!cacheViews && settings.radianceCache,`.
  {
    fields: [
      'screenProbeRadianceCacheReprojectionRadiusScale',
      'screenProbeRadianceCacheFramesToKeepProbes',
      'screenProbeRadianceCacheMipmaps',
      'screenProbeRadianceCacheSkyVisibility',
      'screenProbeRadianceCacheSupersampleTileBrdfThreshold',
    ],
    when: on('screenProbeRadianceCache'),
    reason: reason('screenProbeRadianceCacheOn'),
  },
  // `sdk-browser/src/lighting/bounce/cache/radianceCache.ts`: `if (!now.radianceCache) return release(state)`, kept alive by the field (`irradianceField/shape.ts`: `radianceCache: true,`) or the translucents' own (`translucencyGi/cacheShape.ts`).
  {
    fields: [
      'screenProbeRadianceCacheUpdate',
      'screenProbeRadianceCacheForceFullUpdate',
      'screenProbeRadianceCacheTemporaryAtlasDownsampleFactor',
      'screenProbeRadianceCacheSpatialFilter',
      'screenProbeRadianceCacheSortTraceTiles',
      'screenProbeRadianceCacheFilterHitAngle',
      'screenProbeRadianceCacheTraceTiles',
      'screenProbeRadianceCacheDownsampleDistance',
      'screenProbeRadianceCacheSupersampleDistance',
      'screenProbeRadianceCacheHardwareRayTracing',
    ],
    when: any(
      on('screenProbeRadianceCache'),
      all(
        on('translucencyGi'),
        on('translucencyGiRadianceCache'),
        off('translucencyGiShareRadianceCacheWithOpaque'),
      ),
      equals('finalGatherMethod', 'irradianceField'),
    ),
    reason: reason('screenProbeRadianceCacheOn'),
  },
  // `sdk-browser/src/lighting/bounce/cache/radianceCache.ts`: `if (filtered) {`; `cacheFilterWgsl.ts`: `return 1.0-saturate(angle/cache.filterAngle);`.
  {
    fields: ['screenProbeRadianceCacheFilterHitAngle'],
    when: on('screenProbeRadianceCacheSpatialFilter'),
    reason: reason('screenProbeRadianceCacheSpatialFilterOn'),
  },
  // `sdk-browser/src/lighting/bounce/cache/radianceCache.ts`: `if (!pending || !kernels || !groups || settings?.cache.tiles !== 'automatic') return false`.
  {
    fields: ['screenProbeRadianceCacheSupersampleTileBrdfThreshold'],
    when: equals('screenProbeRadianceCacheTraceTiles', 'automatic'),
    reason: reason('screenProbeRadianceCacheTraceTilesIsAutomatic'),
  },
  // `sdk-core/src/bounce/screenProbeOptions.ts`: `? translucentMarkSettings(values, 1 / values.screenProbeTranslucencyReflectionsClipmapFadeSize)`.
  {
    fields: ['screenProbeTranslucencyReflectionsClipmapFadeSize'],
    when: on('screenProbeTranslucencyReflectionsRadianceCache'),
    reason: reason('screenProbeTranslucencyReflectionsRadianceCacheOn'),
  },
  // `sdk-browser/src/blend/radianceMark.ts`: `const settings = cache.translucentMark ?? translucentMarkSettings(values, 1)`; the voxel marking reads both as well.
  {
    fields: [
      'screenProbeTranslucencyReflectionsMarkDownsampleFactor',
      'screenProbeTranslucencyReflectionsHizOcclusionTest',
    ],
    when: any(
      on('screenProbeTranslucencyReflectionsRadianceCache'),
      on('translucencyVolumeMarkVoxels'),
    ),
    reason: reason('screenProbeTranslucencyReflectionsRadianceCacheOn'),
  },
  // `sdk-browser/src/lighting/reflections/rayLightWgsl.ts`: `if(!reflectionDone(REFLECTION_HEIGHT_FOG)){return rgb;}`.
  {
    fields: ['screenProbeHeightFogOnGI'],
    when: on('reflectionHeightFog'),
    reason: reason('reflectionHeightFogOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/commonWgsl.ts`: `if(!skyLightApplied()||all(sp.leak.xyz<=vec3f(0.0))){return vec3f(0.0);}`.
  {
    fields: ['screenProbeSkylightLeakingRoughness', 'screenProbeFullSkylightLeakingDistance'],
    when: above('reflectionSkylightLeaking', 0),
    reason: reason('reflectionSkylightLeakingAbove0'),
  },

  // `sdk-browser/src/lighting/bounce/reservoirGather/frame.ts`: `const temporal = values.reservoirGatherTemporalResampling`.
  {
    fields: [
      'reservoirGatherValidateTemporalReservoirsEveryNFrames',
      'reservoirGatherTemporalResamplingResetHistory',
    ],
    when: on('reservoirGatherTemporalResampling'),
    reason: reason('reservoirGatherTemporalResamplingOn'),
  },
  // `sdk-browser/src/lighting/bounce/reservoirGather/frame.ts`: `const passes = values.reservoirGatherSpatialResampling`.
  {
    fields: [
      'reservoirGatherSpatialResamplingNumPasses',
      'reservoirGatherSpatialResamplingNumSamples',
      'reservoirGatherSpatialResamplingKernelRadius',
      'reservoirGatherSpatialResamplingOcclusionScreenTraceDistance',
    ],
    when: on('reservoirGatherSpatialResampling'),
    reason: reason('reservoirGatherSpatialResamplingOn'),
  },
  // `sdk-browser/src/lighting/bounce/reservoirGather/resampleWgsl.ts`: `let samples=u32(rs.spatial.z);`, read in the spatial kernel, run once per pass.
  {
    fields: [
      'reservoirGatherSpatialResamplingNumSamples',
      'reservoirGatherSpatialResamplingKernelRadius',
      'reservoirGatherSpatialResamplingOcclusionScreenTraceDistance',
    ],
    when: above('reservoirGatherSpatialResamplingNumPasses', 0),
    reason: reason('reservoirGatherSpatialResamplingNumPassesAbove0'),
  },
  // `sdk-browser/src/lighting/bounce/reservoirGather/resampleWgsl.ts`: `if(h.depth>0.0&&depthError<rs.threshold.x&&dot(r.surface,h.surface)>rs.threshold.y){`, in both resamplings.
  {
    fields: [
      'reservoirGatherResamplingAngleThreshold',
      'reservoirGatherResamplingDepthErrorThreshold',
    ],
    when: any(on('reservoirGatherTemporalResampling'), on('reservoirGatherSpatialResampling')),
    reason: reason('reservoirResamplings'),
  },
  // `sdk-browser/src/lighting/bounce/reservoirGather/imageWgsl.ts`: `if(method==0u){` (jitteredBilinear, spiral, passthrough): only the spiral takes a sample count.
  {
    fields: ['reservoirGatherUpsampleNumSamples'],
    when: equals('reservoirGatherUpsampleMethod', 'spiral'),
    reason: reason('reservoirGatherUpsampleMethodIsSpiral'),
  },
  // Same `imageWgsl.ts` method switch: the passthrough takes no kernel.
  {
    fields: ['reservoirGatherUpsampleKernelSize'],
    when: differs('reservoirGatherUpsampleMethod', 'passthrough'),
    reason: reason('reservoirGatherUpsampleMethodNotPassthrough'),
  },
  // `sdk-browser/src/lighting/bounce/reservoirGather/frame.ts`: `const accumulates = values.reservoirGatherTemporal`.
  {
    fields: [
      'reservoirGatherClearHistoryEveryFrame',
      'reservoirGatherTemporalDistanceThreshold',
      'reservoirGatherTemporalMaxFramesAccumulated',
    ],
    when: on('reservoirGatherTemporal'),
    reason: reason('reservoirGatherTemporalOn'),
  },
  // `sdk-browser/src/lighting/bounce/reservoirGather/frame.ts`: `if (r.values.reservoirGatherBilateralFilter) {`.
  {
    fields: [
      'reservoirGatherBilateralFilterSpatialKernelRadius',
      'reservoirGatherBilateralFilterNumSamples',
      'reservoirGatherBilateralFilterDepthWeightScale',
      'reservoirGatherBilateralFilterNormalAngleThresholdScale',
      'reservoirGatherBilateralFilterStrongBlurVarianceThreshold',
    ],
    when: on('reservoirGatherBilateralFilter'),
    reason: reason('reservoirGatherBilateralFilterOn'),
  },

  // `sdk-core/src/contracts/meshDistanceFieldTraceOptions.ts`: `values.meshDistanceFieldTrace &&`; `screen/meshStage.ts`: `) => sceneTraces && !traced && trace.enabled && trace.screenProbes`.
  {
    fields: [
      'meshDistanceFieldTraceAllow',
      'meshDistanceFieldDetailTraces',
      'screenProbeMeshDistanceFieldTrace',
      'reflectionMeshDistanceFieldTrace',
      'meshDistanceFieldTraceDistance',
      'meshDistanceFieldTraceEndDistance',
      'meshDistanceFieldTraceAverageCulledCount',
      'meshDistanceFieldTraceRadiusThreshold',
      'meshDistanceFieldTraceNotCoveredExpandSurfaceScale',
      'meshDistanceFieldTraceNotCoveredMinStepScale',
      'meshDistanceFieldTraceDitheredTransparencyStepThreshold',
      'meshDistanceFieldTraceCullGridPixelSize',
      'meshDistanceFieldTraceCullGridLogZScale',
      'meshDistanceFieldTraceCullGridLogZOffset',
      'meshDistanceFieldTraceCullGridZScale',
    ],
    when: on('meshDistanceFieldTrace'),
    reason: reason('meshDistanceFieldTraceOn'),
  },
  // Same `enabled` condition of `meshDistanceFieldTraceOptions.ts`: `meshDistanceFieldTraceAllow`.
  {
    fields: [
      'screenProbeMeshDistanceFieldTrace',
      'reflectionMeshDistanceFieldTrace',
      'meshDistanceFieldTraceDistance',
      'meshDistanceFieldTraceEndDistance',
      'meshDistanceFieldTraceAverageCulledCount',
      'meshDistanceFieldTraceRadiusThreshold',
      'meshDistanceFieldTraceNotCoveredExpandSurfaceScale',
      'meshDistanceFieldTraceNotCoveredMinStepScale',
      'meshDistanceFieldTraceDitheredTransparencyStepThreshold',
      'meshDistanceFieldTraceCullGridPixelSize',
      'meshDistanceFieldTraceCullGridLogZScale',
      'meshDistanceFieldTraceCullGridLogZOffset',
      'meshDistanceFieldTraceCullGridZScale',
    ],
    when: on('meshDistanceFieldTraceAllow'),
    reason: reason('meshDistanceFieldTraceAllowOn'),
  },
  // Same `enabled` condition of `meshDistanceFieldTraceOptions.ts`: `meshDistanceFieldDetailTraces`.
  {
    fields: [
      'screenProbeMeshDistanceFieldTrace',
      'reflectionMeshDistanceFieldTrace',
      'meshDistanceFieldTraceDistance',
      'meshDistanceFieldTraceEndDistance',
      'meshDistanceFieldTraceAverageCulledCount',
      'meshDistanceFieldTraceRadiusThreshold',
      'meshDistanceFieldTraceNotCoveredExpandSurfaceScale',
      'meshDistanceFieldTraceNotCoveredMinStepScale',
      'meshDistanceFieldTraceDitheredTransparencyStepThreshold',
      'meshDistanceFieldTraceCullGridPixelSize',
      'meshDistanceFieldTraceCullGridLogZScale',
      'meshDistanceFieldTraceCullGridLogZOffset',
      'meshDistanceFieldTraceCullGridZScale',
    ],
    when: on('meshDistanceFieldDetailTraces'),
    reason: reason('meshDistanceFieldDetailTracesOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/frame.ts`: `if (!wantsMeshStage(trace, settings.values.screenProbeSceneTraces, traced)) return undefined`; `reflections/trace/meshes.ts`: `sceneTraces && trace.enabled && trace.reflections`.
  {
    fields: ['screenProbeMeshDistanceFieldTrace', 'reflectionMeshDistanceFieldTrace'],
    when: SCENE_TRACES_ON,
    reason: reason('screenProbeSceneTracesOn'),
  },

  // `sdk-browser/src/lighting/surfaceCache/sceneDebug/probeTables.ts`: `traces: values.screenProbeGatherVisualizeTraces || mode === 'screen-probe-traces',`.
  {
    fields: ['screenProbeGatherVisualizeTracesFreeze', 'visualizeUseShaderPrintForTraces'],
    when: any(
      on('screenProbeGatherVisualizeTraces'),
      lineIs('debug.diagnosticView', { equals: 'screen-probe-traces' }),
    ),
    reason: reason('screenProbeGatherVisualizeTracesOn'),
  },
  // `sdk-browser/src/lighting/surfaceCache/sceneDebug/probeTables.ts`: `(values.visualizeMode > 0 && isSceneMode(values.visualizeMode)),`.
  {
    fields: [
      'visualizeSurfaceCacheFeedback',
      'visualizeSceneTraceRadianceCache',
      'visualizeHiResSurface',
      'visualizeMinTraceDistance',
      'visualizeMaxTraceDistance',
      'visualizeHardwareRayTracing',
      'visualizeCullingMode',
    ],
    when: any(
      above('visualizeMode', 0),
      lineIs('debug.diagnosticView', { equals: 'scene-visualization' }),
    ),
    reason: reason('visualizeModeShown'),
  },
  // `sdk-browser/src/lighting/surfaceCache/sceneDebug/probeTables.ts`: `tracesTonemapped: !values.visualizeUseShaderPrintForTraces || values.visualizeToneMap,`.
  {
    fields: ['visualizeToneMap'],
    when: any(
      above('visualizeMode', 0),
      lineIs('debug.diagnosticView', { equals: 'scene-visualization' }),
      all(on('screenProbeGatherVisualizeTraces'), on('visualizeUseShaderPrintForTraces')),
    ),
    reason: reason('visualizeModeShown'),
  },
  // `sdk-browser/src/lighting/surfaceCache/sceneDebug/sceneVisualize.ts`: `view.sceneSurfaceCacheFeedback && VISUALIZE_LAST_USED_MODES.includes(each.mode)`.
  {
    fields: ['visualizeSurfaceCacheFeedback'],
    when: among('visualizeMode', [18, 19]),
    reason: reason('visualizeModeLastUsed'),
  },
  // `sdk-browser/src/lighting/surfaceCache/sceneDebug/hardware/hardware.ts`: `culling: view.sceneCulling,`, inside `if (view.sceneHardware) {`.
  {
    fields: ['visualizeCullingMode'],
    when: on('visualizeHardwareRayTracing'),
    reason: reason('visualizeHardwareRayTracingOn'),
  },
  // `sdk-browser/src/lighting/surfaceCache/sceneDebug/frame.ts`: `if (probeView.radianceProbes) {`.
  {
    fields: ['radianceCacheVisualizeRadiusScale', 'radianceCacheVisualizeClipmapIndex'],
    when: any(
      above('radianceCacheVisualize', 0),
      lineIs('debug.diagnosticView', { equals: 'radiance-cache-probes' }),
    ),
    reason: reason('radianceCacheVisualizeShown'),
  },
  // `sdk-browser/src/lighting/surfaceCache/sceneDebug/probeTables.ts`: `traces: values.screenProbeGatherVisualizeTraces || mode === 'screen-probe-traces'`, and the shader print only draws these.
  {
    fields: ['screenProbeGatherVisualizeTracesFreeze', 'visualizeUseShaderPrintForTraces'],
    when: any(
      on('screenProbeGatherVisualizeTraces'),
      lineIs('debug.diagnosticView', { equals: 'screen-probe-traces' }),
    ),
    reason: reason('screenProbeGatherVisualizeTracesOn'),
  },
  // `sdk-browser/src/lighting/bounce/screen/params.ts`: `let fixed = lighting >= 0 ? lighting : stateIndex`: the stochastic index wins.
  {
    fields: ['screenProbeFixedStateFrameIndex'],
    when: below('stochasticLightingFixedStateFrameIndex', 0),
    reason: reason('stochasticLightingFixedStateFrameIndexOff'),
  },
]
