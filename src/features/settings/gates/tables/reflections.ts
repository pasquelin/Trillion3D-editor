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
 * `reflections`, Rendering › Indirect Light: the reflections, the screen traces, the surface atlas and
 * the translucent bounce. Paths are under `.engine/packages/`. The surface atlas's own ray tracing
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
  'reflectionProbeCache',
  'reflectionProbeCacheStochasticInterpolation',
  'reflectionProbeCacheMinRoughness',
  'reflectionProbeCacheMaxRoughness',
  'reflectionProbeCacheMinTraceDistance',
  'reflectionProbeCacheMaxTraceDistance',
  'reflectionProbeCacheRoughnessFadeLength',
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
  'reflectionCheckerHalf',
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

const TRANSLUCENT_BOUNCE = [
  'translucentBounceTraceFromVolume',
  'translucentBounceHardwareRayTracing',
  'translucentBounceProbeCache',
  'translucentBounceShareProbeCacheWithOpaque',
  'translucentBounceProbeCacheClipmapBias',
  'translucentBounceProbeCacheClipmapWorldExtent',
  'translucentBounceProbeCacheClipmapDistributionBase',
  'translucentBounceProbeCacheGridResolution',
  'translucentBounceProbeCacheProbeResolution',
  'translucentBounceProbeCacheNumMipmaps',
  'translucentBounceProbeCacheNumProbesToTraceBudget',
  'translucentBounceProbeCacheProbeAtlasResolutionInProbes',
  'translucentBounceProbeCacheReprojectionRadiusScale',
  'translucentBounceLightingDataFormat',
  'translucentBounceGridPixelSize',
  'translucentBounceGridDistributionLogZScale',
  'translucentBounceGridDistributionLogZOffset',
  'translucentBounceGridDistributionZScale',
  'translucentBounceEndDistance',
  'translucentBounceTracingResolution',
  'translucentBounceMaxRayIntensity',
  'translucentBounceGridCenterOffsetFromDepthBuffer',
  'translucentBounceOffsetThresholdToAcceptDepthBufferOffset',
  'translucentBounceSpatialFilter',
  'translucentBounceSpatialFilterSampleCount',
  'translucentBounceSpatialFilterStandardDeviation',
  'translucentBounceTemporalReprojection',
  'translucentBounceTemporalJitter',
  'translucentBounceTemporalHistoryWeight',
  'translucentBounceTemporalMaxRayDirections',
] as const

const SURFACE_ATLAS = [
  'surfaceAtlasSize',
  'surfaceAtlasResolution',
  'surfaceAtlasSceneDetail',
  'surfaceAtlasImprintTexelDensityScale',
  'surfaceAtlasImprintMinResolution',
  'surfaceAtlasOrthographicImprintMinResolution',
  'surfaceAtlasImprintMaxResolution',
  'surfaceAtlasImprintMaxTexelDensity',
  'surfaceAtlasImprintFixedDebugResolution',
  'surfaceAtlasMeshImprintsMinSize',
  'surfaceAtlasMeshImprintsCullFaces',
  'runtimeMeshImprints',
  'surfaceAtlasImprintCaptureMargin',
  'surfaceAtlasCaptureLodScaleFactor',
  'surfaceAtlasNumFramesToKeepUnusedPages',
  'surfaceAtlasCompress',
  'surfaceAtlasImprintCapturesPerFrame',
  'surfaceAtlasImprintCaptureFactor',
  'surfaceAtlasRemovesPerFrame',
  'surfaceAtlasGpuDrivenUpdate',
  'surfaceAtlasViewOriginDistanceThreshold',
  'surfaceAtlasUpdateViewOrigin',
  'surfaceAtlasImprintCaptureRefreshFraction',
  'surfaceAtlasImprintCaptureEnableInvalidation',
  'surfaceAtlasAllowImprintSharing',
  'surfaceAtlasAllowImprintDownsampleFromSelf',
  'surfaceAtlasResampleLighting',
  'surfaceAtlasDilationMode',
  'surfaceAtlasDiffuseColorBoost',
  'surfaceAtlasFastCameraMode',
  'surfaceAtlasRecaptureEveryFrame',
  'surfaceAtlasReset',
  'surfaceAtlasResetEveryNthFrame',
  'surfaceAtlasForceEvictHiResPages',
  'surfaceAtlasFeedback',
  'surfaceAtlasFeedbackTileSize',
  'surfaceAtlasFeedbackMinPageHits',
  'surfaceAtlasFeedbackUniqueElements',
  'surfaceAtlasFeedbackResLevelBias',
  'surfaceAtlasFeedbackHiResLevelBias',
  'surfaceAtlasDirectLightingUpdateFactor',
  'surfaceAtlasRadiosityUpdateFactor',
  'surfaceAtlasLightingUpdateSpeed',
  'surfaceAtlasLightingQuality',
  'surfaceAtlasLightingForceFullUpdate',
  'surfaceAtlasFreeze',
  'surfaceAtlasFreezeUpdateFrame',
  'surfaceAtlasLightingMaxDistanceFromFrustumToPrioritize',
  'surfaceAtlasLightingFeedback',
  'surfaceAtlasPropagateGlobalLightingChange',
  'surfaceAtlasDirectLighting',
  'surfaceAtlasDirectLightingMaxLightsPerTile',
  'surfaceAtlasDirectLightingCullToTileDepthRange',
  'surfaceAtlasDirectLightingBatchShadows',
  'surfaceAtlasDirectLightingGlobalSdfShadowRayBias',
  'surfaceAtlasDirectLightingOffscreenShadowingTraceMeshSdfs',
  'surfaceAtlasDirectLightingMeshSdfShadowRayBias',
  'surfaceAtlasDirectLightingCloudTransmittance',
  'surfaceAtlasHardwareRayTracingMaxIterations',
  'atlasTraceCulling',
  'atlasTraceCullingRadius',
  'atlasTraceCullingAngle',
  'atlasTraceCullingNearDrawDistance',
  'atlasTraceCullingBoxDistance',
  'atlasTraceSkipSky',
  'surfaceAtlasRadiosity',
  'surfaceAtlasRadiosityProbeSpacing',
  'surfaceAtlasRadiosityHemisphereProbeResolution',
  'surfaceAtlasRadiositySpatialFilterProbes',
  'surfaceAtlasRadiositySpatialFilterProbesKernelSize',
  'surfaceAtlasRadiosityProbePlaneWeighting',
  'surfaceAtlasRadiosityProbePlaneWeightingDepthScale',
  'surfaceAtlasRadiosityMaxRayIntensity',
  'surfaceAtlasRadiosityDistanceFieldSurfaceBias',
  'surfaceAtlasRadiosityDistanceFieldSurfaceSlopeBias',
  'surfaceAtlasHardwareRayTracingAvoidSelfIntersections',
  'surfaceAtlasHardwareRayTracingSkipBackFaceHitDistance',
  'surfaceAtlasHardwareRayTracingSkipTwoSidedHitDistance',
  'surfaceAtlasHardwareRayTracingMeshSectionVisibilityTest',
  'surfaceAtlasHardwareRayTracingMinTraceDistanceToSampleSurfaceAtlas',
  'surfaceAtlasHardwareRayTracingSurfaceAtlasSamplingDepthBias',
  'surfaceAtlasRadiosityTemporal',
  'surfaceAtlasRadiosityTemporalMaxFramesAccumulated',
  'surfaceAtlasRadiosityTemporalFixedJitterIndex',
  'surfaceAtlasCursorImprintLayer',
  'surfaceAtlasRadiosityVisualizeProbeRadius',
  'surfaceAtlasRadiosityVisualizeProbesShowInvalid',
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
    equals('rayTracedTranslucencyRefraction', 'translucentRefractionTrace'),
    on('translucentRefractionTrace'),
  ),
)

/** `sdk-core/src/contracts/hitShadingOptions.ts`: `forced` or the setting, both under `allowed`. */
const HIT_SHADING = all(
  on('hardwareRayTracingHitShadingAllowed'),
  any(
    on('reflectionHardwareRayTracingHitShading'),
    differs('hardwareTraceShadingMode', 'surfaceAtlas'),
  ),
)

/** The table's order is what a row quotes: a root comes before what hangs from it. */
export const REFLECTIONS_GATES: readonly Gate[] = [
  // `sdk-core/src/contracts/screenSpaceTracingOptions.ts`: `if (method === 'scene' && sceneOn) return 'scene'`; the screen answers from `screen`, or from `scene` where the scene's trace is not drawn (`reflectionQuality` is `off`).
  {
    fields: SCREEN_REFLECTIONS,
    when: any(
      equals('reflectionTraceKind', 'screen'),
      all(equals('reflectionTraceKind', 'scene'), equals('reflectionQuality', 'off')),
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
  // `sdk-browser/src/lighting/bounce/viewProbes/cast.ts`: `if (tracing.globalIlluminationMethod === 'screen' && tracing.screenGiLevel > 0) return 'screen'`.
  {
    fields: [
      'screenGiLevel',
      'screenGiSkyDistance',
      'diffuseBounceHalfResolution',
      'screenGiDenoiser',
      'screenGiDenoiserSamples',
      'screenGiDenoiserTemporal',
    ],
    when: equals('globalIlluminationMethod', 'screen'),
    reason: reason('giScreen'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/cast.ts`: `tracing.screenGiLevel > 0`.
  {
    fields: [
      'screenGiSkyDistance',
      'diffuseBounceHalfResolution',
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
    when: differs('reflectionTraceKind', 'screen'),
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
  // `sdk-core/src/contracts/reflectionOptions.ts`: `sceneTraces: probes.values.viewProbeSceneTraces && knobs.sceneTraces,`.
  {
    fields: [
      'reflectionHiResSurface',
      'reflectionScreenFieldlessOnly',
      'reflectionHardwareRayTracing',
    ],
    when: SCENE_TRACES_ON,
    reason: reason('sceneTraces'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `marchesField: enabled && probes.values.viewProbeSceneTraces && knobs.sceneTraces,`: no march at `medium`.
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
  // `sdk-core/src/contracts/reflectionOptions.ts`: `probeCache: values.reflectionProbeCache && probes.probeCache && knobs.sceneTraces,`; `bounce/viewProbeOptions.ts`: `probeCache: values.viewProbeCache && casts,`.
  {
    fields: [
      'reflectionProbeCache',
      'reflectionProbeCacheStochasticInterpolation',
      'reflectionProbeCacheMinRoughness',
      'reflectionProbeCacheMaxRoughness',
      'reflectionProbeCacheMinTraceDistance',
      'reflectionProbeCacheMaxTraceDistance',
      'reflectionProbeCacheRoughnessFadeLength',
    ],
    when: on('viewProbeCache'),
    reason: reason('probeCacheRead'),
  },
  // `sdk-browser/src/lighting/reflections/probeCache/stage.ts`: `if (!settings.probeCache || !settings.enabled) return undefined`.
  {
    fields: [
      'reflectionProbeCacheStochasticInterpolation',
      'reflectionProbeCacheMinRoughness',
      'reflectionProbeCacheMaxRoughness',
      'reflectionProbeCacheMinTraceDistance',
      'reflectionProbeCacheMaxTraceDistance',
      'reflectionProbeCacheRoughnessFadeLength',
    ],
    when: on('reflectionProbeCache'),
    reason: reason('probeCache'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `translucencyCache: values.reflectionTranslucencyProbeCache && probes.probeCache,`.
  {
    fields: ['reflectionTranslucencyProbeCache'],
    when: on('viewProbeCache'),
    reason: reason('probeCacheRead'),
  },
  // `sdk-browser/src/gpu/core/translucentReflection.ts`: `lightAtlasFormat('r11g11b10', device.features)`: other formats give the forward passes an empty cache.
  {
    fields: ['reflectionTranslucencyProbeCache'],
    when: equals('lightDataPacking', 'r11g11b10'),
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
  // `sdk-core/src/contracts/reflectionOptions.ts`: `blockY: values.reflectionCheckerHalf ? 1 : block,` with `const block = clamp(knobs.downsample * (scale <= 0.25 ? 2 : 1), 1, 2)`; at `ultra` and `cinematic` the block is already 1.
  {
    fields: ['reflectionCheckerHalf'],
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
  // `sdk-core/src/contracts/settingRules.ts`: `return rule.kind === 'flag' && rule.gatedBy !== undefined && held[rule.gatedBy] === false`, with `gatedFlag('reflectionHardwareRayTracing', false, 'rayTracingAllowed')`.
  {
    fields: ['reflectionHardwareRayTracing', 'translucentBounceHardwareRayTracing'],
    when: RAY_TRACING_ON,
    reason: reason('rayTracingAllowed'),
  },
  // `sdk-core/src/contracts/hitShadingOptions.ts`: `const forced = allowed && values.hardwareTraceShadingMode !== 'surfaceAtlas'`, `probes: allowed && values.hardwareTraceShadingMode === 'hitShading',`.
  {
    fields: ['reflectionHardwareRayTracingHitShading', 'hardwareTraceShadingMode'],
    when: on('hardwareRayTracingHitShadingAllowed'),
    reason: reason('hitShadingAllowed'),
  },
  // `sdk-core/src/contracts/hitShadingOptions.ts`: `on: forced || (allowed && values.reflectionHardwareRayTracingHitShading),`: a lighting mode other than `surfaceAtlas` already forces it.
  {
    fields: ['reflectionHardwareRayTracingHitShading'],
    when: equals('hardwareTraceShadingMode', 'surfaceAtlas'),
    reason: reason('lightingModeBack'),
  },
  // `sdk-core/src/contracts/hitShadingOptions.ts`: `export const hitShadingRuns = (hit: HitShadingSettings) => hit.on && (hit.direct || hit.skylight)`.
  {
    fields: [
      'reflectionHardwareRayTracingBucketMaterials',
      'hardwareRayTracingHitShadingDirectLighting',
      'hardwareRayTracingHitShadingShadowMode',
      'hardwareRayTracingHitShadingSkylight',
      'hardwareRayTracingHitShadingCubeCaptures',
      'hardwareRayTracingHitShadingForceOpaque',
      'hardwareRayTracingHitShadingShadowTranslucencyMode',
      'reflectionMaxBounces',
      'reflectionRayTracedTranslucentRefractions',
      'reflectionMaxRefractionBounces',
      'hitLightCellCount',
      'hitLightCellMaxLights',
      'hitLightCellAxis',
    ],
    when: HIT_SHADING,
    reason: reason('hitShading'),
  },
  // `sdk-browser/src/lighting/reflections/hitShading/pathWgsl.ts`: `if(hitLightHas(HIT_LIGHT_DIRECT)){`.
  {
    fields: [
      'hardwareRayTracingHitShadingShadowMode',
      'hardwareRayTracingHitShadingShadowTranslucencyMode',
    ],
    when: on('hardwareRayTracingHitShadingDirectLighting'),
    reason: reason('hitDirect'),
  },
  // `sdk-core/src/contracts/hitShadingOptions.ts`: `skylight: skylight === 'on',`.
  {
    fields: ['hardwareRayTracingHitShadingCubeCaptures'],
    when: equals('hardwareRayTracingHitShadingSkylight', 'on'),
    reason: reason('hitSkylight'),
  },
  // `sdk-core/src/contracts/hitShadingOptions.ts`: `const refractions = values.reflectionRayTracedTranslucentRefractions ? values.reflectionMaxRefractionBounces`.
  {
    fields: ['reflectionMaxRefractionBounces'],
    when: on('reflectionRayTracedTranslucentRefractions'),
    reason: reason('hitRefractions'),
  },
  // `sdk-core/src/contracts/reflectionOptions.ts`: `hardwareTraces: values.reflectionHardwareRayTracing || hit.on,`, and the traced translucency reads the same bias (`translucency/traceWgsl.ts`: `RTT_START_BIAS=reflectionView.hardware.x;`).
  {
    fields: ['reflectionHardwareRayTracingBias', 'reflectionHardwareRayTracingNormalBias'],
    when: any(on('reflectionHardwareRayTracing'), HIT_SHADING, TRACED_TRANSLUCENCY),
    reason: reason('hardwareRayTracing'),
  },
  // `sdk-browser/src/lighting/reflections/translucency/stage.ts`: `return tracedTranslucencyOn(traced) ? traced : undefined`.
  {
    fields: [
      'tracedTranslucencyAsOpaque',
      'rayTracedTranslucencyRefraction',
      'translucentRefractionTrace',
      'tracedTranslucencyNestedReflections',
      'tracedTranslucencyThroughputCutoff',
      'tracedTranslucencyDownsample',
      'tracedTranslucencyPrimaryHitLimit',
      'translucencyMaxPrimaryHitEvents',
      'tracedTranslucencySecondaryHitLimit',
      'translucencyMaxSecondaryHitEvents',
      'tracedTranslucencyRayClamp',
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
  // `sdk-core/src/contracts/tracedTranslucencyOptions.ts`: `v.rayTracedTranslucencyRefraction === 'translucentRefractionTrace'`.
  {
    fields: ['translucentRefractionTrace'],
    when: equals('rayTracedTranslucencyRefraction', 'translucentRefractionTrace'),
    reason: reason('refractionTypeBack'),
  },
  // `sdk-core/src/contracts/tracedTranslucencyOptions.ts`: `v.tracedTranslucencyPrimaryHitLimit < 0` (else the scene's count is not read).
  {
    fields: ['translucencyMaxPrimaryHitEvents'],
    when: below('tracedTranslucencyPrimaryHitLimit', 0),
    reason: reason('primaryBack'),
  },
  // `sdk-core/src/contracts/tracedTranslucencyOptions.ts`: `v.tracedTranslucencySecondaryHitLimit < 0` (else the scene's count is not read).
  {
    fields: ['translucencyMaxSecondaryHitEvents'],
    when: below('tracedTranslucencySecondaryHitLimit', 0),
    reason: reason('secondaryBack'),
  },
  // `sdk-core/src/contracts/tracedTranslucencyOptions.ts`: `tracedRefractionOn(v) ? 1 : v.tracedTranslucencyDownsample`: with the refraction traced the factor is 1.
  {
    fields: ['tracedTranslucencyDownsample'],
    when: not(TRACED_REFRACTION),
    reason: reason('refractionOff'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/frame.ts`: `if (!state.demanded && !shown) {` frees the cache; `encodeLights.ts`: `const probes = bounce.wanted ? bounce.probes : undefined`, and the scene's reflections demand it too (`reflections/frame.ts`: `if (settings.marchesField) demandSurfaceAtlas(rt)`).
  {
    fields: SURFACE_ATLAS,
    when: any(BOUNCE_ON, all(not(NO_MARCH), SCENE_TRACES_ON)),
    reason: reason('bounce'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/lighting/surfaceLighting.ts`: `if (traced || !settings.surfaceAtlasDirectLighting) {`.
  {
    fields: [
      'surfaceAtlasDirectLightingMaxLightsPerTile',
      'surfaceAtlasDirectLightingCullToTileDepthRange',
      'surfaceAtlasDirectLightingBatchShadows',
      'surfaceAtlasDirectLightingGlobalSdfShadowRayBias',
      'surfaceAtlasDirectLightingOffscreenShadowingTraceMeshSdfs',
      'surfaceAtlasDirectLightingMeshSdfShadowRayBias',
      'surfaceAtlasDirectLightingCloudTransmittance',
    ],
    when: on('surfaceAtlasDirectLighting'),
    reason: reason('directLighting'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/lighting/surfaceLighting.ts`: `if (shape.radiosity) radiosityPasses(encoding)`.
  {
    fields: [
      'surfaceAtlasRadiosityProbeSpacing',
      'surfaceAtlasRadiosityHemisphereProbeResolution',
      'surfaceAtlasRadiositySpatialFilterProbes',
      'surfaceAtlasRadiositySpatialFilterProbesKernelSize',
      'surfaceAtlasRadiosityProbePlaneWeighting',
      'surfaceAtlasRadiosityProbePlaneWeightingDepthScale',
      'surfaceAtlasRadiosityMaxRayIntensity',
      'surfaceAtlasRadiosityDistanceFieldSurfaceBias',
      'surfaceAtlasRadiosityDistanceFieldSurfaceSlopeBias',
      'surfaceAtlasRadiosityTemporal',
      'surfaceAtlasRadiosityTemporalMaxFramesAccumulated',
      'surfaceAtlasRadiosityTemporalFixedJitterIndex',
      'surfaceAtlasRadiosityUpdateFactor',
      'surfaceAtlasLightingQuality',
      'surfaceAtlasRadiosityVisualizeProbes',
      'surfaceAtlasRadiosityVisualizeProbeRadius',
      'surfaceAtlasRadiosityVisualizeProbesShowInvalid',
    ],
    when: on('surfaceAtlasRadiosity'),
    reason: reason('radiosity'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/lighting/surfaceLighting.ts`: `settings.surfaceAtlasRadiositySpatialFilterProbes &&`.
  {
    fields: ['surfaceAtlasRadiositySpatialFilterProbesKernelSize'],
    when: on('surfaceAtlasRadiositySpatialFilterProbes'),
    reason: reason('probesFilter'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/lighting/radiosityIntegrateWgsl.ts`: `if(lgFlag(FLAG_PLANE_WEIGHTING)){w=min(w,planeWeight(texel.position,texel.normal,at.position));}`.
  {
    fields: ['surfaceAtlasRadiosityProbePlaneWeightingDepthScale'],
    when: on('surfaceAtlasRadiosityProbePlaneWeighting'),
    reason: reason('planeWeighting'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/lighting/radiosityIntegrateWgsl.ts`: `if(lgFlag(FLAG_TEMPORAL)){blended=min(f32(textureLoad(framesAtlas,tileAtlas).x)+1.0,f32(lp.maxFrames));}`.
  {
    fields: ['surfaceAtlasRadiosityTemporalMaxFramesAccumulated'],
    when: on('surfaceAtlasRadiosityTemporal'),
    reason: reason('radiosityTemporal'),
  },
  // `sdk-core/src/lighting/surfaceAtlas/feedback.ts`: `settings.surfaceAtlasFeedback && !surfaceAtlasFrozen(settings)`.
  {
    fields: [
      'surfaceAtlasFeedbackTileSize',
      'surfaceAtlasFeedbackMinPageHits',
      'surfaceAtlasFeedbackUniqueElements',
      'surfaceAtlasFeedbackResLevelBias',
      'surfaceAtlasFeedbackHiResLevelBias',
      'surfaceAtlasLightingFeedback',
    ],
    when: on('surfaceAtlasFeedback'),
    reason: reason('feedback'),
  },
  // `sdk-browser/src/lighting/rays/sceneTrace/sceneCullWgsl.ts`: `if(mode==SC_MODE_DISABLED){return false;}`; `surfaceAtlas/frame.ts`: `state.settings.atlasTraceCulling > 0 ? state.settings.atlasTraceCullingRadius : 0`.
  {
    fields: [
      'atlasTraceCullingRadius',
      'atlasTraceCullingAngle',
      'atlasTraceCullingNearDrawDistance',
      'atlasTraceCullingBoxDistance',
    ],
    when: above('atlasTraceCulling', 0),
    reason: reason('cullingMode'),
  },
  // `sdk-browser/src/lighting/rays/sceneTrace/avoidWgsl.ts`: `if(avoid>=ST_AVOID_SKIP){flags|=ST_SKIP_NEAR;}`.
  {
    fields: [
      'surfaceAtlasHardwareRayTracingSkipBackFaceHitDistance',
      'surfaceAtlasHardwareRayTracingSkipTwoSidedHitDistance',
    ],
    when: above('surfaceAtlasHardwareRayTracingAvoidSelfIntersections', 0),
    reason: reason('avoidSelf'),
  },
  // `sdk-core/src/lighting/surfaceAtlas/requests.ts`: `if (surfaceAtlasFrozen(settings)) return 0`; `lightingMath.ts`: `surfaceAtlasFrozen(settings) ? 0 : tiles`.
  {
    fields: [
      'surfaceAtlasImprintCapturesPerFrame',
      'surfaceAtlasFeedback',
      'surfaceAtlasFreezeUpdateFrame',
      'surfaceAtlasDirectLightingUpdateFactor',
      'surfaceAtlasRadiosityUpdateFactor',
      'surfaceAtlasLightingUpdateSpeed',
      'surfaceAtlasLightingForceFullUpdate',
    ],
    when: off('surfaceAtlasFreeze'),
    reason: reason('freezeOff'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/lighting/surfaceLighting.ts`: `settings.surfaceAtlasDirectLightingOffscreenShadowingTraceMeshSdfs &&`; `meshShadow.ts` writes `options.surfaceAtlasDirectLightingMeshSdfShadowRayBias` only there.
  {
    fields: ['surfaceAtlasDirectLightingMeshSdfShadowRayBias'],
    when: on('surfaceAtlasDirectLightingOffscreenShadowingTraceMeshSdfs'),
    reason: reason('meshSdfShadows'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/sceneDebug/cursorImprint.ts`: `const cursorOn = view.cursorImprint`.
  {
    fields: ['surfaceAtlasCursorImprintLayer'],
    when: on('surfaceAtlasCursorImprint'),
    reason: reason('cursorImprint'),
  },
  // `sdk-browser/src/lighting/surfaceAtlas/sceneDebug/frame.ts`: `if (cacheShown && cacheView.radiosityProbes) {`.
  {
    fields: [
      'surfaceAtlasRadiosityVisualizeProbeRadius',
      'surfaceAtlasRadiosityVisualizeProbesShowInvalid',
    ],
    when: on('surfaceAtlasRadiosityVisualizeProbes'),
    reason: reason('probesView'),
  },
  // `sdk-browser/src/lighting/translucentBounce/settings.ts`: `settings.translucentBounce && litImageShown(rt) && bounceLitImage(rt) && hasReaders(rt)`.
  {
    fields: TRANSLUCENT_BOUNCE,
    when: on('translucentBounce'),
    reason: reason('translucentBounce'),
  },
  // `sdk-browser/src/lighting/bounce/viewProbes/cast.ts`: `rt.bounce.wanted && wantsContractLighting(rt) && drawsLit(rt.run.diagnostic) && levelDraws(rt)`; the translucent bounce is built from the probes.
  {
    fields: TRANSLUCENT_BOUNCE,
    when: BOUNCE_ON,
    reason: reason('bounce'),
  },
  // `sdk-browser/src/lighting/translucentBounce/settings.ts`: `if (!v.translucentBounceProbeCache) return undefined`.
  {
    fields: [
      'translucentBounceShareProbeCacheWithOpaque',
      'translucentBounceProbeCacheClipmapBias',
      'translucentBounceProbeCacheClipmapWorldExtent',
      'translucentBounceProbeCacheClipmapDistributionBase',
      'translucentBounceProbeCacheGridResolution',
      'translucentBounceProbeCacheProbeResolution',
      'translucentBounceProbeCacheNumMipmaps',
      'translucentBounceProbeCacheNumProbesToTraceBudget',
      'translucentBounceProbeCacheProbeAtlasResolutionInProbes',
      'translucentBounceProbeCacheReprojectionRadiusScale',
    ],
    when: on('translucentBounceProbeCache'),
    reason: reason('giProbeCache'),
  },
  // `sdk-browser/src/lighting/translucentBounce/frame.ts`: `READ.bias = cached && shared ? v.translucentBounceProbeCacheClipmapBias : 0`.
  {
    fields: ['translucentBounceProbeCacheClipmapBias'],
    when: on('translucentBounceShareProbeCacheWithOpaque'),
    reason: reason('giShare'),
  },
  // `sdk-browser/src/lighting/translucentBounce/cache.ts`: `v.translucentBounceProbeCache && !v.translucentBounceShareProbeCacheWithOpaque && wanted(rt, v)`: a shared cache is the opaque one's.
  {
    fields: [
      'translucentBounceProbeCacheClipmapWorldExtent',
      'translucentBounceProbeCacheClipmapDistributionBase',
      'translucentBounceProbeCacheGridResolution',
      'translucentBounceProbeCacheProbeResolution',
      'translucentBounceProbeCacheNumMipmaps',
      'translucentBounceProbeCacheNumProbesToTraceBudget',
      'translucentBounceProbeCacheProbeAtlasResolutionInProbes',
      'translucentBounceProbeCacheReprojectionRadiusScale',
    ],
    when: off('translucentBounceShareProbeCacheWithOpaque'),
    reason: reason('giShareOff'),
  },
  // `sdk-browser/src/lighting/translucentBounce/gpu.ts`: `const filtered = v.translucentBounceSpatialFilter`.
  {
    fields: [
      'translucentBounceSpatialFilterSampleCount',
      'translucentBounceSpatialFilterStandardDeviation',
    ],
    when: on('translucentBounceSpatialFilter'),
    reason: reason('giSpatial'),
  },
  // `sdk-browser/src/lighting/translucentBounce/frame.ts`: `return held.known && !cut && v.translucentBounceTemporalReprojection && sameHistory`.
  {
    fields: ['translucentBounceTemporalHistoryWeight'],
    when: on('translucentBounceTemporalReprojection'),
    reason: reason('giReprojection'),
  },
  // `sdk-browser/src/lighting/translucentBounce/layout.ts`: `out[at + 3] = on ? frame % Math.max(1, values.translucentBounceTemporalMaxRayDirections) : -1`.
  {
    fields: ['translucentBounceTemporalMaxRayDirections'],
    when: on('translucentBounceTemporalJitter'),
    reason: reason('giJitter'),
  },
  // `sdk-browser/src/lighting/translucentBounce/traceWgsl.ts`: `if(gi.depth.x>=0.0){`: a negative offset cuts the shift.
  {
    fields: ['translucentBounceOffsetThresholdToAcceptDepthBufferOffset'],
    when: atLeast('translucentBounceGridCenterOffsetFromDepthBuffer', 0),
    reason: reason('giOffset'),
  },
]
