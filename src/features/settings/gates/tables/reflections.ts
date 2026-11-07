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
  not,
  off,
  on,
} from '../conditions'
import { reasonIn, type Gate } from '../gate'
import { BOUNCE_ON, RAY_TRACING_ON, SCENE_TRACES_ON } from './facts'

/**
 * `reflections`, Rendering › Indirect Light: the reflections, the screen traces, the surface cache and
 * the translucency GI. Paths are under `.engine/packages/`. The surface cache's own ray tracing
 * switches are hidden (`hidden.ts`), and what waits on a stage that traces in triangles, or on the
 * scene's contents, is not here.
 */

const reason = reasonIn('reflections')

const SCREEN_REFLECTIONS = [
  'screenReflectionLevel',
  'screenReflectionQuality',
  'screenReflectionIntensity',
  'screenReflectionMaxRoughness',
  'visualizeScreenReflections',
  'screenReflectionHalfResColor',
  'screenReflectionTemporal',
  'screenReflectionFilterSize',
  'screenReflectionCatmullRom',
  'screenReflectionDenoiser',
  'screenReflectionDenoiserSamples',
  'screenReflectionDenoiserPreConvolution',
  'screenReflectionDenoiserTemporal',
  'screenReflectionStencil',
  'screenReflectionCompute',
  'screenReflectionTiles',
  'screenReflectionTilesMaxRoughness',
  'screenReflectionTilesMinSpecular',
  'screenReflectionTilesShow',
] as const

const SCREEN_REFLECTIONS_BEHIND_LEVEL = [
  'screenReflectionQuality',
  'screenReflectionMaxRoughness',
  'visualizeScreenReflections',
  'screenReflectionHalfResColor',
  'screenReflectionTemporal',
  'screenReflectionFilterSize',
  'screenReflectionCatmullRom',
  'screenReflectionDenoiser',
  'screenReflectionDenoiserSamples',
  'screenReflectionDenoiserPreConvolution',
  'screenReflectionDenoiserTemporal',
  'screenReflectionStencil',
  'screenReflectionCompute',
  'screenReflectionTiles',
  'screenReflectionTilesMaxRoughness',
  'screenReflectionTilesMinSpecular',
  'screenReflectionTilesShow',
] as const

const REFLECTIONS_TRACED = [
  'reflectionScreenTraces',
  'reflectionScreenFieldlessOnly',
  'reflectionScreenSteps',
  'reflectionScreenMinimumOccupancy',
  'reflectionHistoryDepthTestRelativeThickness',
  'reflectionDistantScreenTraces',
  'reflectionDistantScreenSteps',
  'reflectionDistantScreenDistance',
  'reflectionDistantScreenDepthThreshold',
  'reflectionDistantScreenOffsetBias',
  'reflectionRadianceCache',
  'reflectionRadianceCacheStochasticInterpolation',
  'reflectionRadianceCacheMinRoughness',
  'reflectionRadianceCacheMaxRoughness',
  'reflectionRadianceCacheMinTraceDistance',
  'reflectionRadianceCacheMaxTraceDistance',
  'reflectionRadianceCacheRoughnessFadeLength',
  'reflectionSampleSceneColor',
  'reflectionSampleSceneColorDepthThickness',
  'reflectionSampleSceneColorNormalThreshold',
  'reflectionHiResSurface',
  'reflectionHardwareRayTracing',
  'reflectionHardwareRayTracingFirstPersonMinimumHitDistance',
  'reflectionTemporal',
  'reflectionMaxFramesAccumulated',
  'reflectionNeighborhoodClampScale',
  'reflectionMaxRayDirections',
  'reflectionHistoryDistanceThreshold',
  'reflectionDenoiserTonemapRange',
  'reflectionDownsampleCheckerboard',
  'reflectionQualityScale',
  'reflectionSmoothBias',
  'reflectionReconstruction',
  'reflectionReconstructionRadius',
  'reflectionReconstructionRoughnessScale',
  'reflectionBilateralFilter',
  'reflectionBilateralRadius',
  'reflectionBilateralSamples',
  'reflectionBilateralDisocclusionFrames',
  'reflectionBilateralDepthWeightScale',
  'reflectionGGXSamplingBias',
  'reflectionFrontLayer',
  'reflectionFrontLayerDownsample',
] as const

const TRANSLUCENCY_GI = [
  'translucencyGiTraceFromVolume',
  'translucencyGiHardwareRayTracing',
  'translucencyGiRadianceCache',
  'translucencyGiShareRadianceCacheWithOpaque',
  'translucencyGiRadianceCacheClipmapBias',
  'translucencyGiRadianceCacheClipmapWorldExtent',
  'translucencyGiRadianceCacheClipmapDistributionBase',
  'translucencyGiRadianceCacheGridResolution',
  'translucencyGiRadianceCacheProbeResolution',
  'translucencyGiRadianceCacheNumMipmaps',
  'translucencyGiRadianceCacheNumProbesToTraceBudget',
  'translucencyGiRadianceCacheProbeAtlasResolutionInProbes',
  'translucencyGiRadianceCacheReprojectionRadiusScale',
  'translucencyGiLightingDataFormat',
  'translucencyGiGridPixelSize',
  'translucencyGiGridDistributionLogZScale',
  'translucencyGiGridDistributionLogZOffset',
  'translucencyGiGridDistributionZScale',
  'translucencyGiEndDistance',
  'translucencyGiTracingResolution',
  'translucencyGiMaxRayIntensity',
  'translucencyGiGridCenterOffsetFromDepthBuffer',
  'translucencyGiOffsetThresholdToAcceptDepthBufferOffset',
  'translucencyGiSpatialFilter',
  'translucencyGiSpatialFilterSampleCount',
  'translucencyGiSpatialFilterStandardDeviation',
  'translucencyGiTemporalReprojection',
  'translucencyGiTemporalJitter',
  'translucencyGiTemporalHistoryWeight',
  'translucencyGiTemporalMaxRayDirections',
] as const

const SURFACE_CACHE = [
  'surfaceCacheAtlasSize',
  'surfaceCacheResolution',
  'surfaceCacheSceneDetail',
  'surfaceCacheCardTexelDensityScale',
  'surfaceCacheCardMinResolution',
  'surfaceCacheOrthographicCardMinResolution',
  'surfaceCacheCardMaxResolution',
  'surfaceCacheCardMaxTexelDensity',
  'surfaceCacheCardFixedDebugResolution',
  'surfaceCacheMeshCardsMinSize',
  'surfaceCacheMeshCardsCullFaces',
  'runtimeMeshCards',
  'surfaceCacheCardCaptureMargin',
  'surfaceCacheCaptureLodScaleFactor',
  'surfaceCacheNumFramesToKeepUnusedPages',
  'surfaceCacheCompress',
  'surfaceCacheCardCapturesPerFrame',
  'surfaceCacheCardCaptureFactor',
  'surfaceCacheRemovesPerFrame',
  'surfaceCacheGpuDrivenUpdate',
  'surfaceCacheViewOriginDistanceThreshold',
  'surfaceCacheUpdateViewOrigin',
  'surfaceCacheCardCaptureRefreshFraction',
  'surfaceCacheCardCaptureEnableInvalidation',
  'surfaceCacheAllowCardSharing',
  'surfaceCacheAllowCardDownsampleFromSelf',
  'surfaceCacheResampleLighting',
  'surfaceCacheDilationMode',
  'surfaceCacheDiffuseColorBoost',
  'surfaceCacheFastCameraMode',
  'surfaceCacheRecaptureEveryFrame',
  'surfaceCacheReset',
  'surfaceCacheResetEveryNthFrame',
  'surfaceCacheForceEvictHiResPages',
  'surfaceCacheFeedback',
  'surfaceCacheFeedbackTileSize',
  'surfaceCacheFeedbackMinPageHits',
  'surfaceCacheFeedbackUniqueElements',
  'surfaceCacheFeedbackResLevelBias',
  'surfaceCacheFeedbackHiResLevelBias',
  'surfaceCacheDirectLightingUpdateFactor',
  'surfaceCacheRadiosityUpdateFactor',
  'surfaceCacheLightingUpdateSpeed',
  'surfaceCacheLightingQuality',
  'surfaceCacheLightingForceFullUpdate',
  'surfaceCacheFreeze',
  'surfaceCacheFreezeUpdateFrame',
  'surfaceCacheLightingMaxDistanceFromFrustumToPrioritize',
  'surfaceCacheLightingFeedback',
  'surfaceCachePropagateGlobalLightingChange',
  'surfaceCacheDirectLighting',
  'surfaceCacheDirectLightingMaxLightsPerTile',
  'surfaceCacheDirectLightingCullToTileDepthRange',
  'surfaceCacheDirectLightingBatchShadows',
  'surfaceCacheDirectLightingGlobalSdfShadowRayBias',
  'surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs',
  'surfaceCacheDirectLightingMeshSdfShadowRayBias',
  'surfaceCacheDirectLightingCloudTransmittance',
  'surfaceCacheHardwareRayTracingMaxIterations',
  'rayTracingCulling',
  'rayTracingCullingRadius',
  'rayTracingCullingAngle',
  'rayTracingCullingUseMinDrawDistance',
  'rayTracingCullingUseDistanceToBox',
  'rayTracingExcludeSky',
  'surfaceCacheRadiosity',
  'surfaceCacheRadiosityProbeSpacing',
  'surfaceCacheRadiosityHemisphereProbeResolution',
  'surfaceCacheRadiositySpatialFilterProbes',
  'surfaceCacheRadiositySpatialFilterProbesKernelSize',
  'surfaceCacheRadiosityProbePlaneWeighting',
  'surfaceCacheRadiosityProbePlaneWeightingDepthScale',
  'surfaceCacheRadiosityMaxRayIntensity',
  'surfaceCacheRadiosityDistanceFieldSurfaceBias',
  'surfaceCacheRadiosityDistanceFieldSurfaceSlopeBias',
  'surfaceCacheHardwareRayTracingAvoidSelfIntersections',
  'surfaceCacheHardwareRayTracingSkipBackFaceHitDistance',
  'surfaceCacheHardwareRayTracingSkipTwoSidedHitDistance',
  'surfaceCacheHardwareRayTracingMeshSectionVisibilityTest',
  'surfaceCacheHardwareRayTracingMinTraceDistanceToSampleSurfaceCache',
  'surfaceCacheHardwareRayTracingSurfaceCacheSamplingDepthBias',
  'surfaceCacheRadiosityTemporal',
  'surfaceCacheRadiosityTemporalMaxFramesAccumulated',
  'surfaceCacheRadiosityTemporalFixedJitterIndex',
  'surfaceCacheCursorCardLayer',
  'surfaceCacheRadiosityVisualizeProbeRadius',
  'surfaceCacheRadiosityVisualizeProbesShowInvalid',
] as const

/** `reflectionQuality` is `off` or `medium`: the scene's march does not run. */
const NO_MARCH = among('reflectionQuality', ['off', 'medium'])

/** `sdk-core/src/contracts/tracedTranslucencyOptions.ts`: `tracedTranslucencyOn`. */
const TRACED_TRANSLUCENCY = any(
  equals('rayTracedTranslucency', 'on'),
  all(equals('rayTracedTranslucency', 'translucencyType'), equals('translucencyType', 'rayTraced')),
)

/** `sdk-core/src/contracts/tracedTranslucencyOptions.ts`: `tracedRefractionOn`. */
const TRACED_REFRACTION = any(
  equals('rayTracedTranslucencyRefraction', 'on'),
  all(
    equals('rayTracedTranslucencyRefraction', 'translucencyRefraction'),
    on('translucencyRefraction'),
  ),
)

/** `sdk-core/src/contracts/hitLightingOptions.ts`: `forced` or the setting, both under `allowed`. */
const HIT_LIGHTING = all(
  on('hardwareRayTracingHitLightingAllowed'),
  any(
    on('reflectionHardwareRayTracingHitLighting'),
    differs('hardwareRayTracingLightingMode', 'surfaceCache'),
  ),
)

/** The table's order is what a row quotes: a root comes before what hangs from it. */
export const REFLECTIONS_GATES: readonly Gate[] = [
  // `sdk-core/src/contracts/screenSpaceTracingOptions.ts`: `if (method === 'scene' && sceneOn) return 'scene'`; the screen answers from `screen`, or from `scene` where the scene's trace is not drawn (`reflectionQuality` is `off`).
  {
    fields: SCREEN_REFLECTIONS,
    when: any(
      equals('reflectionMethod', 'screen'),
      all(equals('reflectionMethod', 'scene'), equals('reflectionQuality', 'off')),
    ),
    reason: reason('methodScreen'),
  },
  // `sdk-core/src/contracts/screenSpaceTracingOptions.ts`: `screenReflectionsOn`: `values.screenReflectionLevel > 0 &&`.
  {
    fields: [
      'screenReflectionQuality',
      'screenReflectionIntensity',
      'screenReflectionMaxRoughness',
      'visualizeScreenReflections',
      'screenReflectionHalfResColor',
      'screenReflectionTemporal',
      'screenReflectionFilterSize',
      'screenReflectionCatmullRom',
      'screenReflectionDenoiser',
      'screenReflectionDenoiserSamples',
      'screenReflectionDenoiserPreConvolution',
      'screenReflectionDenoiserTemporal',
      'screenReflectionStencil',
      'screenReflectionCompute',
      'screenReflectionTiles',
      'screenReflectionTilesMaxRoughness',
      'screenReflectionTilesMinSpecular',
      'screenReflectionTilesShow',
    ],
    when: above('screenReflectionLevel', 0),
    reason: reason('screenLevel'),
  },
  // `sdk-core/src/contracts/screenSpaceTracingOptions.ts`: `screenReflectionsOn`: `values.screenReflectionIntensity >= 1`.
  {
    fields: SCREEN_REFLECTIONS_BEHIND_LEVEL,
    when: atLeast('screenReflectionIntensity', 1),
    reason: reason('screenIntensity'),
  },
  // `sdk-browser/src/lighting/bounce/screen/cast.ts`: `if (tracing.globalIlluminationMethod === 'screen' && tracing.screenGiLevel > 0) return 'screen'`.
  {
    fields: [
      'screenGiLevel',
      'screenGiSkyDistance',
      'diffuseIndirectHalfRes',
      'screenGiDenoiser',
      'screenGiDenoiserSamples',
      'screenGiDenoiserTemporal',
    ],
    when: equals('globalIlluminationMethod', 'screen'),
    reason: reason('giScreen'),
  },
  // `sdk-browser/src/lighting/bounce/screen/cast.ts`: `tracing.screenGiLevel > 0`.
  {
    fields: [
      'screenGiSkyDistance',
      'diffuseIndirectHalfRes',
      'screenGiDenoiser',
      'screenGiDenoiserSamples',
      'screenGiDenoiserTemporal',
    ],
    when: above('screenGiLevel', 0),
    reason: reason('giLevel'),
  },
  // `sdk-browser/src/lighting/screenSpaceTracing/stage.ts`: `if (plan.denoise) {`.
  {
    fields: [
      'screenReflectionDenoiserSamples',
      'screenReflectionDenoiserPreConvolution',
      'screenReflectionDenoiserTemporal',
    ],
    when: on('screenReflectionDenoiser'),
    reason: reason('screenDenoiser'),
  },
  // `sdk-browser/src/lighting/screenSpaceTracing/frame.ts`: `if (tiled) encodeReflectionTiles(context)`.
  {
    fields: [
      'screenReflectionTilesMaxRoughness',
      'screenReflectionTilesMinSpecular',
      'screenReflectionTilesShow',
    ],
    when: on('screenReflectionTiles'),
    reason: reason('screenTiles'),
  },
  // `sdk-browser/src/lighting/screenSpaceTracing/settings.ts`: `!values.screenReflectionDenoiser && (!temporalAccumulation || values.screenReflectionTemporal)`: the denoiser replaces the filter.
  {
    fields: [
      'screenReflectionTemporal',
      'screenReflectionFilterSize',
      'screenReflectionCatmullRom',
    ],
    when: off('screenReflectionDenoiser'),
    reason: reason('screenDenoiserOff'),
  },
  // `sdk-browser/src/lighting/screenSpaceTracing/stage.ts`: `} else if (screenReflectionTemporalRequired(values, taaActive)) {`: the filter also runs where there is no temporal anti-aliasing.
  {
    fields: ['screenReflectionFilterSize', 'screenReflectionCatmullRom'],
    when: any(on('screenReflectionTemporal'), equals('temporalAntialiasing', 'off')),
    reason: reason('screenTemporal'),
  },
  // `sdk-browser/src/lighting/screenSpaceTracing/frame.ts`: `const stenciled = plan.stencil && !tiled && targets.stencilView !== undefined`.
  {
    fields: ['screenReflectionStencil', 'screenReflectionCompute'],
    when: off('screenReflectionTiles'),
    reason: reason('screenTilesOff'),
  },
  // `sdk-browser/src/lighting/screenSpaceTracing/frame.ts`: `if (plan.compute && !tiled && !plan.stencil) {`.
  {
    fields: ['screenReflectionCompute'],
    when: off('screenReflectionStencil'),
    reason: reason('screenStencilOff'),
  },
  // `sdk-core/src/contracts/screenSpaceTracingOptions.ts`: `if (visualize) return 'visualize'`.
  {
    fields: ['screenReflectionQuality'],
    when: off('visualizeScreenReflections'),
    reason: reason('visualizeOff'),
  },
  // `sdk-browser/src/lighting/reflections/frame.ts`: `settings.enabled &&` (`reflectionQuality` `off` turns the traced reflections off).
  {
    fields: REFLECTIONS_TRACED,
    when: differs('reflectionQuality', 'off'),
    reason: reason('qualityLevel'),
  },
  // `sdk-browser/src/frame/render/preLight.ts`: `else traceReflections(rt, encoder, reflections)`: the scene's trace is drawn only where the screen's is not.
  {
    fields: REFLECTIONS_TRACED,
    when: differs('reflectionMethod', 'screen'),
    reason: reason('methodScene'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `maxRoughness: enabled ? values.reflectionMaxRoughnessToTrace : 0,`.
  {
    fields: [
      'reflectionMaxRoughnessToTrace',
      'reflectionMaxRoughnessToTraceForFoliage',
      'reflectionRoughnessFadeLength',
    ],
    when: differs('reflectionQuality', 'off'),
    reason: reason('qualityLevel'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `sceneTraces: probes.values.screenProbeSceneTraces && knobs.sceneTraces,`.
  {
    fields: [
      'reflectionHiResSurface',
      'reflectionScreenFieldlessOnly',
      'reflectionHardwareRayTracing',
    ],
    when: SCENE_TRACES_ON,
    reason: reason('sceneTraces'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `marchesField: enabled && probes.values.screenProbeSceneTraces && knobs.sceneTraces,`: no march at `medium`.
  {
    fields: [
      'reflectionHiResSurface',
      'reflectionScreenFieldlessOnly',
      'reflectionHardwareRayTracing',
    ],
    when: not(NO_MARCH),
    reason: reason('qualityAboveMedium'),
  },
  // `sdk-browser/src/lighting/reflections/wgsl.ts`: `let live=reflectionDone(REFLECTION_SCREEN_TRACES)&&reflectionView.traced.x!=0u&&reflectionOriginOnScreen(P,N,bias);`.
  {
    fields: [
      'reflectionScreenFieldlessOnly',
      'reflectionScreenSteps',
      'reflectionScreenMinimumOccupancy',
      'reflectionHistoryDepthTestRelativeThickness',
      'reflectionDistantScreenTraces',
      'reflectionDistantScreenSteps',
      'reflectionDistantScreenDistance',
      'reflectionDistantScreenDepthThreshold',
      'reflectionDistantScreenOffsetBias',
    ],
    when: on('reflectionScreenTraces'),
    reason: reason('screenTraces'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `values.reflectionDistantScreenTraces &&`.
  {
    fields: [
      'reflectionDistantScreenSteps',
      'reflectionDistantScreenDistance',
      'reflectionDistantScreenDepthThreshold',
      'reflectionDistantScreenOffsetBias',
    ],
    when: on('reflectionDistantScreenTraces'),
    reason: reason('distantTraces'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `radianceCache: values.reflectionRadianceCache && probes.radianceCache && knobs.sceneTraces,`; `bounce/screenProbeOptions.ts`: `radianceCache: values.screenProbeRadianceCache && casts,`.
  {
    fields: [
      'reflectionRadianceCache',
      'reflectionRadianceCacheStochasticInterpolation',
      'reflectionRadianceCacheMinRoughness',
      'reflectionRadianceCacheMaxRoughness',
      'reflectionRadianceCacheMinTraceDistance',
      'reflectionRadianceCacheMaxTraceDistance',
      'reflectionRadianceCacheRoughnessFadeLength',
    ],
    when: on('screenProbeRadianceCache'),
    reason: reason('radianceCacheRead'),
  },
  // `sdk-browser/src/lighting/reflections/radianceCache/stage.ts`: `if (!settings.radianceCache || !settings.enabled) return undefined`.
  {
    fields: [
      'reflectionRadianceCacheStochasticInterpolation',
      'reflectionRadianceCacheMinRoughness',
      'reflectionRadianceCacheMaxRoughness',
      'reflectionRadianceCacheMinTraceDistance',
      'reflectionRadianceCacheMaxTraceDistance',
      'reflectionRadianceCacheRoughnessFadeLength',
    ],
    when: on('reflectionRadianceCache'),
    reason: reason('radianceCache'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `translucencyCache: values.reflectionTranslucencyRadianceCache && probes.radianceCache,`.
  {
    fields: ['reflectionTranslucencyRadianceCache'],
    when: on('screenProbeRadianceCache'),
    reason: reason('radianceCacheRead'),
  },
  // `sdk-browser/src/gpu/core/translucentReflection.ts`: `lightAtlasFormat('r11g11b10', device.features)`: other formats give the forward passes an empty cache.
  {
    fields: ['reflectionTranslucencyRadianceCache'],
    when: equals('lightingDataFormat', 'r11g11b10'),
    reason: reason('dataFormat'),
  },
  // `sdk-browser/src/lighting/reflections/temporalWgsl.ts`: `if(reflectionView.traced.x!=0u&&reflectionDone(REFLECTION_TEMPORAL)){`.
  {
    fields: ['reflectionNeighborhoodClampScale', 'reflectionHistoryDistanceThreshold'],
    when: on('reflectionTemporal'),
    reason: reason('temporal'),
  },
  // `sdk-browser/src/lighting/reflections/bilateralWgsl.ts`: `if(!(reflectionDone(REFLECTION_BILATERAL)&&(noisy||disocclusion>0.01)&&radius>1.0)){return texelRadiance(held.xy);}`.
  {
    fields: [
      'reflectionBilateralRadius',
      'reflectionBilateralSamples',
      'reflectionBilateralDisocclusionFrames',
      'reflectionBilateralDepthWeightScale',
    ],
    when: on('reflectionBilateralFilter'),
    reason: reason('bilateral'),
  },
  // `sdk-browser/src/lighting/reflections/resolveWgsl.ts`: `if(reflectionDone(REFLECTION_RECONSTRUCTION)&&radius>f32(max(reflectionBlock().x,reflectionBlock().y))){`.
  {
    fields: ['reflectionReconstructionRadius', 'reflectionReconstructionRoughnessScale'],
    when: on('reflectionReconstruction'),
    reason: reason('reconstruction'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `(knobs.frontLayerAllowed && (knobs.frontLayerTraced || values.reflectionFrontLayer))`: the front layer is always traced at `cinematic`.
  {
    fields: ['reflectionFrontLayerDownsample'],
    when: any(equals('reflectionQuality', 'cinematic'), on('reflectionFrontLayer')),
    reason: reason('frontLayer'),
  },
  // `sdk-browser/src/lighting/reflections/rayLightWgsl.ts`: `if(!reflectionDone(REFLECTION_HEIGHT_FOG)){return rgb;}`.
  {
    fields: ['reflectionMinDistanceForFoggingSky'],
    when: on('reflectionHeightFog'),
    reason: reason('heightFog'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `blockY: values.reflectionDownsampleCheckerboard ? 1 : block,` with `const block = clamp(knobs.downsample * (scale <= 0.25 ? 2 : 1), 1, 2)`; at `ultra` and `cinematic` the block is already 1.
  {
    fields: ['reflectionDownsampleCheckerboard'],
    when: any(
      among('reflectionQuality', ['high', 'medium']),
      atMost('reflectionQualityScale', 0.25),
    ),
    reason: reason('qualityHigh'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `strength * values.reflectionSkylightLeakingTintRed,`.
  {
    fields: [
      'reflectionSkylightLeakingTintRed',
      'reflectionSkylightLeakingTintGreen',
      'reflectionSkylightLeakingTintBlue',
      'reflectionSkylightLeakingAverageAlbedo',
    ],
    when: above('reflectionSkylightLeaking', 0),
    reason: reason('skyLeakage'),
  },
  // `sdk-core/src/contracts/settingRules.ts`: `return rule.kind === 'flag' && rule.gatedBy !== undefined && held[rule.gatedBy] === false`, with `gatedFlag('reflectionHardwareRayTracing', false, 'rayTracingEnable')`.
  {
    fields: ['reflectionHardwareRayTracing', 'translucencyGiHardwareRayTracing'],
    when: RAY_TRACING_ON,
    reason: reason('rayTracingEnable'),
  },
  // `sdk-core/src/contracts/hitLightingOptions.ts`: `const forced = allowed && values.hardwareRayTracingLightingMode !== 'surfaceCache'`, `probes: allowed && values.hardwareRayTracingLightingMode === 'hitLighting',`.
  {
    fields: ['reflectionHardwareRayTracingHitLighting', 'hardwareRayTracingLightingMode'],
    when: on('hardwareRayTracingHitLightingAllowed'),
    reason: reason('hitLightingAllowed'),
  },
  // `sdk-core/src/contracts/hitLightingOptions.ts`: `on: forced || (allowed && values.reflectionHardwareRayTracingHitLighting),`: a lighting mode other than `surfaceCache` already forces it.
  {
    fields: ['reflectionHardwareRayTracingHitLighting'],
    when: equals('hardwareRayTracingLightingMode', 'surfaceCache'),
    reason: reason('lightingModeBack'),
  },
  // `sdk-core/src/contracts/hitLightingOptions.ts`: `export const hitLightingRuns = (hit: HitLightingSettings) => hit.on && (hit.direct || hit.skylight)`.
  {
    fields: [
      'reflectionHardwareRayTracingBucketMaterials',
      'hardwareRayTracingHitLightingDirectLighting',
      'hardwareRayTracingHitLightingShadowMode',
      'hardwareRayTracingHitLightingSkylight',
      'hardwareRayTracingHitLightingReflectionCaptures',
      'hardwareRayTracingHitLightingForceOpaque',
      'hardwareRayTracingHitLightingShadowTranslucencyMode',
      'reflectionMaxBounces',
      'reflectionRayTracedTranslucentRefractions',
      'reflectionMaxRefractionBounces',
      'rayTracingLightGridResolution',
      'rayTracingLightGridMaxCount',
      'rayTracingLightGridAxis',
    ],
    when: HIT_LIGHTING,
    reason: reason('hitLighting'),
  },
  // `sdk-browser/src/lighting/reflections/hitLighting/pathWgsl.ts`: `if(hitLightHas(HIT_LIGHT_DIRECT)){`.
  {
    fields: [
      'hardwareRayTracingHitLightingShadowMode',
      'hardwareRayTracingHitLightingShadowTranslucencyMode',
    ],
    when: on('hardwareRayTracingHitLightingDirectLighting'),
    reason: reason('hitDirect'),
  },
  // `sdk-core/src/contracts/hitLightingOptions.ts`: `skylight: skylight === 'on',`.
  {
    fields: ['hardwareRayTracingHitLightingReflectionCaptures'],
    when: equals('hardwareRayTracingHitLightingSkylight', 'on'),
    reason: reason('hitSkylight'),
  },
  // `sdk-core/src/contracts/hitLightingOptions.ts`: `const refractions = values.reflectionRayTracedTranslucentRefractions ? values.reflectionMaxRefractionBounces`.
  {
    fields: ['reflectionMaxRefractionBounces'],
    when: on('reflectionRayTracedTranslucentRefractions'),
    reason: reason('hitRefractions'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `hardwareTraces: values.reflectionHardwareRayTracing || hit.on,`, and the traced translucency reads the same bias (`translucency/traceWgsl.ts`: `RTT_START_BIAS=reflectionView.hardware.x;`).
  {
    fields: ['reflectionHardwareRayTracingBias', 'reflectionHardwareRayTracingNormalBias'],
    when: any(on('reflectionHardwareRayTracing'), HIT_LIGHTING, TRACED_TRANSLUCENCY),
    reason: reason('hardwareRayTracing'),
  },
  // `sdk-browser/src/lighting/reflections/translucency/stage.ts`: `return tracedTranslucencyOn(traced) ? traced : undefined`.
  {
    fields: [
      'rayTracedTranslucencyForceOpaque',
      'rayTracedTranslucencyRefraction',
      'translucencyRefraction',
      'rayTracedTranslucencySampleTranslucentReflectionInReflections',
      'rayTracedTranslucencyPathThroughputThreshold',
      'rayTracedTranslucencyDownsampleFactor',
      'rayTracedTranslucencyMaxPrimaryHitEvents',
      'translucencyMaxPrimaryHitEvents',
      'rayTracedTranslucencyMaxSecondaryHitEvents',
      'translucencyMaxSecondaryHitEvents',
      'rayTracedTranslucencyMaxRayIntensity',
    ],
    when: TRACED_TRANSLUCENCY,
    reason: reason('rayTracedTranslucency'),
  },
  // `sdk-core/src/contracts/tracedTranslucencyOptions.ts`: `v.rayTracedTranslucency === 'translucencyType'`: `on` and `off` decide, the scene's method is not read.
  {
    fields: ['translucencyType'],
    when: equals('rayTracedTranslucency', 'translucencyType'),
    reason: reason('translucencyTypeBack'),
  },
  // `sdk-core/src/contracts/tracedTranslucencyOptions.ts`: `v.rayTracedTranslucencyRefraction === 'translucencyRefraction'`.
  {
    fields: ['translucencyRefraction'],
    when: equals('rayTracedTranslucencyRefraction', 'translucencyRefraction'),
    reason: reason('refractionTypeBack'),
  },
  // `sdk-core/src/contracts/tracedTranslucencyOptions.ts`: `v.rayTracedTranslucencyMaxPrimaryHitEvents < 0` (else the scene's count is not read).
  {
    fields: ['translucencyMaxPrimaryHitEvents'],
    when: below('rayTracedTranslucencyMaxPrimaryHitEvents', 0),
    reason: reason('primaryBack'),
  },
  // `sdk-core/src/contracts/tracedTranslucencyOptions.ts`: `v.rayTracedTranslucencyMaxSecondaryHitEvents < 0` (else the scene's count is not read).
  {
    fields: ['translucencyMaxSecondaryHitEvents'],
    when: below('rayTracedTranslucencyMaxSecondaryHitEvents', 0),
    reason: reason('secondaryBack'),
  },
  // `sdk-core/src/contracts/tracedTranslucencyOptions.ts`: `tracedRefractionOn(v) ? 1 : v.rayTracedTranslucencyDownsampleFactor`: with the refraction traced the factor is 1.
  {
    fields: ['rayTracedTranslucencyDownsampleFactor'],
    when: not(TRACED_REFRACTION),
    reason: reason('refractionOff'),
  },
  // `sdk-browser/src/lighting/surfaceCache/frame.ts`: `if (!state.demanded && !shown) {` frees the cache; `encodeLights.ts`: `const probes = bounce.wanted ? bounce.probes : undefined`, and the scene's reflections demand it too (`reflections/frame.ts`: `if (settings.marchesField) demandSurfaceCache(rt)`).
  {
    fields: SURFACE_CACHE,
    when: any(BOUNCE_ON, all(not(NO_MARCH), SCENE_TRACES_ON)),
    reason: reason('bounce'),
  },
  // `sdk-browser/src/lighting/surfaceCache/lighting/surfaceLighting.ts`: `if (traced || !settings.surfaceCacheDirectLighting) {`.
  {
    fields: [
      'surfaceCacheDirectLightingMaxLightsPerTile',
      'surfaceCacheDirectLightingCullToTileDepthRange',
      'surfaceCacheDirectLightingBatchShadows',
      'surfaceCacheDirectLightingGlobalSdfShadowRayBias',
      'surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs',
      'surfaceCacheDirectLightingMeshSdfShadowRayBias',
      'surfaceCacheDirectLightingCloudTransmittance',
    ],
    when: on('surfaceCacheDirectLighting'),
    reason: reason('directLighting'),
  },
  // `sdk-browser/src/lighting/surfaceCache/lighting/surfaceLighting.ts`: `if (shape.radiosity) radiosityPasses(encoding)`.
  {
    fields: [
      'surfaceCacheRadiosityProbeSpacing',
      'surfaceCacheRadiosityHemisphereProbeResolution',
      'surfaceCacheRadiositySpatialFilterProbes',
      'surfaceCacheRadiositySpatialFilterProbesKernelSize',
      'surfaceCacheRadiosityProbePlaneWeighting',
      'surfaceCacheRadiosityProbePlaneWeightingDepthScale',
      'surfaceCacheRadiosityMaxRayIntensity',
      'surfaceCacheRadiosityDistanceFieldSurfaceBias',
      'surfaceCacheRadiosityDistanceFieldSurfaceSlopeBias',
      'surfaceCacheRadiosityTemporal',
      'surfaceCacheRadiosityTemporalMaxFramesAccumulated',
      'surfaceCacheRadiosityTemporalFixedJitterIndex',
      'surfaceCacheRadiosityUpdateFactor',
      'surfaceCacheLightingQuality',
      'surfaceCacheRadiosityVisualizeProbes',
      'surfaceCacheRadiosityVisualizeProbeRadius',
      'surfaceCacheRadiosityVisualizeProbesShowInvalid',
    ],
    when: on('surfaceCacheRadiosity'),
    reason: reason('radiosity'),
  },
  // `sdk-browser/src/lighting/surfaceCache/lighting/surfaceLighting.ts`: `settings.surfaceCacheRadiositySpatialFilterProbes &&`.
  {
    fields: ['surfaceCacheRadiositySpatialFilterProbesKernelSize'],
    when: on('surfaceCacheRadiositySpatialFilterProbes'),
    reason: reason('probesFilter'),
  },
  // `sdk-browser/src/lighting/surfaceCache/lighting/radiosityIntegrateWgsl.ts`: `if(lgFlag(FLAG_PLANE_WEIGHTING)){w=min(w,planeWeight(texel.position,texel.normal,at.position));}`.
  {
    fields: ['surfaceCacheRadiosityProbePlaneWeightingDepthScale'],
    when: on('surfaceCacheRadiosityProbePlaneWeighting'),
    reason: reason('planeWeighting'),
  },
  // `sdk-browser/src/lighting/surfaceCache/lighting/radiosityIntegrateWgsl.ts`: `if(lgFlag(FLAG_TEMPORAL)){blended=min(f32(textureLoad(framesAtlas,tileAtlas).x)+1.0,f32(lp.maxFrames));}`.
  {
    fields: ['surfaceCacheRadiosityTemporalMaxFramesAccumulated'],
    when: on('surfaceCacheRadiosityTemporal'),
    reason: reason('radiosityTemporal'),
  },
  // `sdk-core/src/lighting/surfaceCache/feedback.ts`: `settings.surfaceCacheFeedback && !surfaceCacheFrozen(settings)`.
  {
    fields: [
      'surfaceCacheFeedbackTileSize',
      'surfaceCacheFeedbackMinPageHits',
      'surfaceCacheFeedbackUniqueElements',
      'surfaceCacheFeedbackResLevelBias',
      'surfaceCacheFeedbackHiResLevelBias',
      'surfaceCacheLightingFeedback',
    ],
    when: on('surfaceCacheFeedback'),
    reason: reason('feedback'),
  },
  // `sdk-browser/src/lighting/rays/sceneTrace/sceneCullWgsl.ts`: `if(mode==SC_MODE_DISABLED){return false;}`; `surfaceCache/frame.ts`: `state.settings.rayTracingCulling > 0 ? state.settings.rayTracingCullingRadius : 0`.
  {
    fields: [
      'rayTracingCullingRadius',
      'rayTracingCullingAngle',
      'rayTracingCullingUseMinDrawDistance',
      'rayTracingCullingUseDistanceToBox',
    ],
    when: above('rayTracingCulling', 0),
    reason: reason('cullingMode'),
  },
  // `sdk-browser/src/lighting/rays/sceneTrace/avoidWgsl.ts`: `if(avoid>=ST_AVOID_SKIP){flags|=ST_SKIP_NEAR;}`.
  {
    fields: [
      'surfaceCacheHardwareRayTracingSkipBackFaceHitDistance',
      'surfaceCacheHardwareRayTracingSkipTwoSidedHitDistance',
    ],
    when: above('surfaceCacheHardwareRayTracingAvoidSelfIntersections', 0),
    reason: reason('avoidSelf'),
  },
  // `sdk-core/src/lighting/surfaceCache/requests.ts`: `if (surfaceCacheFrozen(settings)) return 0`; `lightingMath.ts`: `surfaceCacheFrozen(settings) ? 0 : tiles`.
  {
    fields: [
      'surfaceCacheCardCapturesPerFrame',
      'surfaceCacheFeedback',
      'surfaceCacheFreezeUpdateFrame',
      'surfaceCacheDirectLightingUpdateFactor',
      'surfaceCacheRadiosityUpdateFactor',
      'surfaceCacheLightingUpdateSpeed',
      'surfaceCacheLightingForceFullUpdate',
    ],
    when: off('surfaceCacheFreeze'),
    reason: reason('freezeOff'),
  },
  // `sdk-browser/src/lighting/surfaceCache/lighting/surfaceLighting.ts`: `settings.surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs &&`; `meshShadow.ts` writes `options.surfaceCacheDirectLightingMeshSdfShadowRayBias` only there.
  {
    fields: ['surfaceCacheDirectLightingMeshSdfShadowRayBias'],
    when: on('surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs'),
    reason: reason('meshSdfShadows'),
  },
  // `sdk-browser/src/lighting/surfaceCache/sceneDebug/cursorCard.ts`: `const cursorOn = view.cursorCard`.
  {
    fields: ['surfaceCacheCursorCardLayer'],
    when: on('surfaceCacheCursorCard'),
    reason: reason('cursorCard'),
  },
  // `sdk-browser/src/lighting/surfaceCache/sceneDebug/frame.ts`: `if (cacheShown && cacheView.radiosityProbes) {`.
  {
    fields: [
      'surfaceCacheRadiosityVisualizeProbeRadius',
      'surfaceCacheRadiosityVisualizeProbesShowInvalid',
    ],
    when: on('surfaceCacheRadiosityVisualizeProbes'),
    reason: reason('probesView'),
  },
  // `sdk-browser/src/lighting/translucencyGi/settings.ts`: `settings.translucencyGi && litImageShown(rt) && bounceLitImage(rt) && hasReaders(rt)`.
  {
    fields: TRANSLUCENCY_GI,
    when: on('translucencyGi'),
    reason: reason('translucencyGi'),
  },
  // `sdk-browser/src/lighting/bounce/screen/cast.ts`: `rt.bounce.wanted && wantsContractLighting(rt) && drawsLit(rt.run.diagnostic) && levelDraws(rt)`; the translucency GI is built from the probes.
  {
    fields: TRANSLUCENCY_GI,
    when: BOUNCE_ON,
    reason: reason('bounce'),
  },
  // `sdk-browser/src/lighting/translucencyGi/settings.ts`: `if (!v.translucencyGiRadianceCache) return undefined`.
  {
    fields: [
      'translucencyGiShareRadianceCacheWithOpaque',
      'translucencyGiRadianceCacheClipmapBias',
      'translucencyGiRadianceCacheClipmapWorldExtent',
      'translucencyGiRadianceCacheClipmapDistributionBase',
      'translucencyGiRadianceCacheGridResolution',
      'translucencyGiRadianceCacheProbeResolution',
      'translucencyGiRadianceCacheNumMipmaps',
      'translucencyGiRadianceCacheNumProbesToTraceBudget',
      'translucencyGiRadianceCacheProbeAtlasResolutionInProbes',
      'translucencyGiRadianceCacheReprojectionRadiusScale',
    ],
    when: on('translucencyGiRadianceCache'),
    reason: reason('giRadianceCache'),
  },
  // `sdk-browser/src/lighting/translucencyGi/frame.ts`: `READ.bias = cached && shared ? v.translucencyGiRadianceCacheClipmapBias : 0`.
  {
    fields: ['translucencyGiRadianceCacheClipmapBias'],
    when: on('translucencyGiShareRadianceCacheWithOpaque'),
    reason: reason('giShare'),
  },
  // `sdk-browser/src/lighting/translucencyGi/cache.ts`: `v.translucencyGiRadianceCache && !v.translucencyGiShareRadianceCacheWithOpaque && wanted(rt, v)`: a shared cache is the opaque one's.
  {
    fields: [
      'translucencyGiRadianceCacheClipmapWorldExtent',
      'translucencyGiRadianceCacheClipmapDistributionBase',
      'translucencyGiRadianceCacheGridResolution',
      'translucencyGiRadianceCacheProbeResolution',
      'translucencyGiRadianceCacheNumMipmaps',
      'translucencyGiRadianceCacheNumProbesToTraceBudget',
      'translucencyGiRadianceCacheProbeAtlasResolutionInProbes',
      'translucencyGiRadianceCacheReprojectionRadiusScale',
    ],
    when: off('translucencyGiShareRadianceCacheWithOpaque'),
    reason: reason('giShareOff'),
  },
  // `sdk-browser/src/lighting/translucencyGi/gpu.ts`: `const filtered = v.translucencyGiSpatialFilter`.
  {
    fields: [
      'translucencyGiSpatialFilterSampleCount',
      'translucencyGiSpatialFilterStandardDeviation',
    ],
    when: on('translucencyGiSpatialFilter'),
    reason: reason('giSpatial'),
  },
  // `sdk-browser/src/lighting/translucencyGi/frame.ts`: `return held.known && !cut && v.translucencyGiTemporalReprojection && sameHistory`.
  {
    fields: ['translucencyGiTemporalHistoryWeight'],
    when: on('translucencyGiTemporalReprojection'),
    reason: reason('giReprojection'),
  },
  // `sdk-browser/src/lighting/translucencyGi/layout.ts`: `out[at + 3] = on ? frame % Math.max(1, values.translucencyGiTemporalMaxRayDirections) : -1`.
  {
    fields: ['translucencyGiTemporalMaxRayDirections'],
    when: on('translucencyGiTemporalJitter'),
    reason: reason('giJitter'),
  },
  // `sdk-browser/src/lighting/translucencyGi/traceWgsl.ts`: `if(gi.depth.x>=0.0){`: a negative offset cuts the shift.
  {
    fields: ['translucencyGiOffsetThresholdToAcceptDepthBufferOffset'],
    when: atLeast('translucencyGiGridCenterOffsetFromDepthBuffer', 0),
    reason: reason('giOffset'),
  },
]
