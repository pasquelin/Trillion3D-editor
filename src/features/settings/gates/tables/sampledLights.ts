import { above, all, any, differs, equals, not, off, on } from '../conditions'
import { reasonIn, type Gate } from '../gate'
import { BOUNCE_ON, RAY_TRACING_ON, SCENE_TRACES_ON } from './facts'

/**
 * `sampledLights`, Rendering › Shadows, and what hangs from it: the path tracer, the hardware ray tracing switches, the world field, the field sky occlusion and the baked light volume. Paths are under `.engine/packages/`.
 */

const reason = reasonIn('sampledLights')

/** Every setting of the sampled lighting, two of other families included. Not the debug cursor, which the subsurface scattering reads too. */
const SAMPLED_LIGHTS = [
  'sampledLightsHairStrands',
  'sampledLightsHairVoxelTraces',
  'sampledLightsDirectional',
  'sampledLightsShadowMethod',
  'sampledLightsDownsample',
  'sampledLightsHairDownsample',
  'sampledLightsSamplesPerPixel',
  'sampledLightsHairSamplesPerPixel',
  'sampledLightsMinSampleWeight',
  'sampledLightsAttenuationFalloff',
  'sampledLightsGuideByHistory',
  'sampledLightsGuideByHistoryFilter',
  'sampledLightsHiddenWeight',
  'sampledLightsHiddenWeightOnHistoryMiss',
  'sampledLightsDirectionalFraction',
  'sampledLightsDirectionalMinClampWeight',
  'sampledLightsMergeRays',
  'sampledLightsPagedShadowMarkPages',
  'sampledLightsShadingConfidence',
  'sampledLightsMaxShadingWeight',
  'sampledLightsMaxShadingWeightHidden',
  'sampledLightsScreenTraces',
  'sampledLightsScreenTraceIterations',
  'sampledLightsScreenTraceDistance',
  'sampledLightsScreenTraceThickness',
  'sampledLightsScreenTraceNormalBias',
  'sampledLightsScreenTraceHair',
  'sampledLightsScreenTraceHairBias',
  'sampledLightsHairUnshadowedDistance',
  'sampledLightsFirstPersonMinimumHit',
  'sampledLightsTransmission',
  'sampledLightsTransmissionSampleWeight',
  'sampledLightsFastClear',
  'sampledLightsFrontLayerFastClear',
  'sampledLightsFrontLayer',
  'sampledLightsFrontLayerSpecularOnly',
  'sampledLightsFrontLayerSoftShadows',
  'sampledLightsFrontLayerScreenTraces',
  'sampledLightsFrontLayerTemporal',
  'sampledLightsFrontLayerSpatial',
  'sampledLightsTemporal',
  'sampledLightsTemporalHistoryDistance',
  'sampledLightsTemporalMinFrames',
  'sampledLightsTemporalMaxFrames',
  'sampledLightsTemporalClampScale',
  'sampledLightsPowerDelta',
  'sampledLightsPowerDeltaLightPatterns',
  'sampledLightsSpatial',
  'sampledLightsSpatialDepthWeight',
  'sampledLightsSpatialRadius',
  'sampledLightsSpatialSamples',
  'sampledLightsSpatialDisocclusionFrames',
  'sampledLightsSpatialDisocclusionDiffuseVariance',
  'sampledLightsSpatialDisocclusionSpecularVariance',
  'sampledLightsSpatialHistoryVariance',
  'sampledLightsSpatialHistoryDeviation',
  'sampledLightsVolumeDownsample',
  'sampledLightsVolumeWorldSpaceTraces',
  'sampledLightsVolumeGuideByHistory',
  'sampledLightsVolumeGridPixelSize',
  'sampledLightsVolumeGridSizeZ',
  'sampledLightsVolumeDepthDistributionScale',
  'sampledLightsVolumeHzbOcclusionTest',
  'sampledLightsVolumeUnified',
  'sampledLightsTranslucentLightVolume',
  'sampledLightsTranslucentLightVolumeDownsample',
  'sampledLightsTranslucentLightVolumeSamplesPerVoxel',
  'sampledLightsTranslucentLightVolumeMinSampleWeight',
  'sampledLightsTranslucentLightVolumeGuideByHistory',
  'sampledLightsVolume',
  'sampledLightsVolumeSamplesPerVoxel',
  'sampledLightsVolumeMinSampleWeight',
  'sampledLightsVisualize',
  'sampledLightsVisualizeShadowCasterMissingDistance',
  'sampledLightsVisualizeShadowCasterPoorDistance',
  'sampledLightsHardwareRayTracing',
  'sampledLightsEvaluateMaterialMode',
  'sampledLightsForceTwoSided',
  'sampledLightsVisualizeTileClassification',
  'sampledLightsVisualizeLightComplexity',
  'sampledLightsVisualizeLightComplexityMaxLights',
  'sampledLightsVisualizeLightComplexityMaxCost',
  'sampledLightsVisualizeLightComplexityFreeze',
  'sampledLightsVisualizeLightComplexityDump',
  'sampledLightsVisualizeLightComplexityHeatmap',
  'sampledLightsVisualizeLightComplexityLightColor',
  'sampledLightsDebug',
  'sampledLightsDebugTraceStats',
  'sampledLightsTexturedRectLights',
  'stochasticClosureLighting',
] as const

/** Every setting of the path tracer but its switch. */
const PATH_TRACING = [
  'pathTracingUnstableFeatures',
  'pathTracingPixelSamples',
  'pathTracingBounceLimit',
  'pathTracingPackDepth',
  'pathTracingGpuDrivenDispatch',
  'pathTracingTileSize',
  'pathTracingNoiseDrivenSampling',
  'pathTracingNoiseDrivenSamplingTolerance',
  'pathTracingNoiseDrivenSamplingView',
  'pathTracingProgressBar',
  'pathTracingSweepMode',
  'pathTracingDenoiseKind',
  'pathTracingDenoiseNormalFrame',
  'pathTracingNeighbourDenoise',
  'pathTracingHistoryDenoise',
  'pathTracingHistoryDenoiseMode',
  'pathTracingDenoiseKindVarianceType',
  'pathTracingDenoiseKindOutputVarianceTexture',
  'pathTracingDenoiseKindRankedLuminanceVariance',
  'pathTracingHistoryDenoiseMotionView',
  'pathTracingHistoryDenoiseSubPixelOffset',
  'pathTracingHistoryDenoiseSharpness',
  'pathTracingHistoryDenoiseStep',
  'pathTracingHistoryDenoiseColourGap',
  'pathTracingHistoryDenoiseColourGapDetail',
  'pathTracingHistoryDenoiseBlend',
  'pathTracingHistoryDenoiseInput',
  'pathTracingHistoryDenoiseSubPixelFirstLevel',
  'pathTracingHistoryDenoiseMotionStep',
  'pathTracingHistoryDenoiseVisualizeWarp',
  'pathTracingHistoryDenoiseMetrics',
  'pathTracingHistoryDenoiseVariationWeight',
  'pathTracingHistoryDenoiseWindowCount',
  'pathTracingDebugView',
  'pathTracingDebugViewTranslucent',
  'pathTracingDebugViewSamples',
  'pathTracingDebugViewCap',
  'pathTracingDebugViewOcclusionRange',
  'pathTracingSampleWeighting',
  'pathTracingWeightingCorrection',
  'pathTracingPathClamp',
  'pathTracingSoftCaustics',
  'pathTracingEmissiveLight',
  'pathTracingBackdropOpacity',
  'pathTracingSequenceKind',
  'pathTracingFixedSeed',
  'pathTracingSkyLightReuse',
  'pathTracingPixelFilterWidth',
  'pathTracingShownLights',
  'pathTracingLightCellCount',
  'pathTracingLightCellMaxLights',
  'pathTracingLightCellAxis',
  'pathTracingExactSky',
  'pathTracingSkyDepthTableSize',
  'pathTracingSkyDepthTableSamples',
  'pathTracingSkyGround',
  'pathTracingClosedFormTransmittance',
  'pathTracingMarchStepLimit',
  'pathTracingVolumeSampleWeighting',
  'pathTracingExactClouds',
  'pathTracingCloudSkipMapSize',
  'pathTracingCloudSkipMapSamples',
  'pathTracingCloudSkipMapView',
  'pathTracingCloudBounceMode',
  'pathTracingCloudRoughnessLimit',
] as const

/** What the field reads once it is built; the clipmap count and the ranges the streaming reads too are left out. */
const WORLD_FIELD = [
  'worldFieldUpdate',
  'worldFieldResolution',
  'worldFieldMipFactor',
  'worldFieldOccupancyRatio',
  'worldFieldCacheMostlyStaticSeparately',
  'worldFieldPartialUpdates',
  'worldFieldStaggeredUpdates',
  'worldFieldUpdatesPerFrame',
  'worldFieldForceFullUpdate',
  'worldFieldForceUpdateOnce',
  'worldFieldCameraVelocityDecay',
  'worldFieldAverageCulledObjectsPerCell',
  'worldFieldRecacheOnStreaming',
  'worldFieldForceRecacheOnStreaming',
  'worldFieldDebugShowStats',
  'worldFieldStartDistance',
  'worldFieldMinMeshRadius',
  'worldFieldMinMeshRadiusInVoxels',
  'worldFieldTraceResolution',
  'worldFieldCoveredExpandSurfaceScale',
  'worldFieldNotCoveredExpandSurfaceScale',
  'worldFieldSimpleCoverageBasedExpand',
  'worldFieldNotCoveredMinStepScale',
  'worldFieldDitheredTransparencyStepThreshold',
  'worldFieldDitheredTransparencyTraceThreshold',
] as const

/** What the occlusion pass reads, which the dynamic global illumination replaces. */
const FIELD_SKY_OCCLUSION = [
  'fieldSkyOcclusionObjects',
  'fieldSkyOcclusionStepExponentScale',
  'fieldSkyOcclusionMaxViewDistance',
  'fieldSkyOcclusionViewFadeDistanceScale',
  'fieldSkyOcclusionSampleSet',
  'fieldSkyOcclusionJitterConeDirections',
  'fieldSkyOcclusionUseJitter',
  'fieldSkyOcclusionTraverseMips',
  'fieldSkyOcclusionUseHistory',
  'fieldSkyOcclusionHistoryStabilityPass',
  'fieldSkyOcclusionHistoryWeight',
  'fieldSkyOcclusionHistoryDistanceThreshold',
  'fieldSkyOcclusionSpecularMode',
  'skyLightSpecularOcclusionStrength',
  'fieldSkyOcclusionObjectsPerCullTile',
] as const

/** The switches the ray tracing master cuts at the read itself (`gatedFlag`). */
const HARDWARE_RAY_TRACING = [
  'sampledLightsHardwareRayTracing',
  'translucentBounceHardwareRayTracing',
  'rayTracedSkyLightAllowed',
  'rayTracedAmbientOcclusionAllowed',
  'reflectionHardwareRayTracing',
  'densityVolumesHardwareRayTracing',
  'visualizeHardwareRayTracing',
  'viewProbeCacheHardwareRayTracing',
  'viewProbeHardwareRayTracing',
  'viewProbeNearOcclusionHardwareRayTracing',
] as const

/** The denoiser chain. */
const PATH_TRACING_DENOISER = [
  'pathTracingDenoiseNormalFrame',
  'pathTracingNeighbourDenoise',
  'pathTracingHistoryDenoise',
  'pathTracingHistoryDenoiseMode',
  'pathTracingDenoiseKindVarianceType',
  'pathTracingDenoiseKindOutputVarianceTexture',
  'pathTracingDenoiseKindRankedLuminanceVariance',
  'pathTracingHistoryDenoiseMotionView',
  'pathTracingHistoryDenoiseSubPixelOffset',
  'pathTracingHistoryDenoiseSharpness',
  'pathTracingHistoryDenoiseStep',
  'pathTracingHistoryDenoiseColourGap',
  'pathTracingHistoryDenoiseColourGapDetail',
  'pathTracingHistoryDenoiseBlend',
  'pathTracingHistoryDenoiseInput',
  'pathTracingHistoryDenoiseSubPixelFirstLevel',
  'pathTracingHistoryDenoiseMotionStep',
  'pathTracingHistoryDenoiseVisualizeWarp',
  'pathTracingHistoryDenoiseMetrics',
  'pathTracingHistoryDenoiseVariationWeight',
  'pathTracingHistoryDenoiseWindowCount',
] as const

/** The temporal denoiser stage. */
const PATH_TRACING_TEMPORAL_DENOISER = [
  'pathTracingHistoryDenoiseMotionView',
  'pathTracingHistoryDenoiseSubPixelOffset',
  'pathTracingHistoryDenoiseSharpness',
  'pathTracingHistoryDenoiseStep',
  'pathTracingHistoryDenoiseColourGap',
  'pathTracingHistoryDenoiseColourGapDetail',
  'pathTracingHistoryDenoiseBlend',
  'pathTracingHistoryDenoiseInput',
  'pathTracingHistoryDenoiseSubPixelFirstLevel',
  'pathTracingHistoryDenoiseMotionStep',
  'pathTracingHistoryDenoiseVisualizeWarp',
  'pathTracingHistoryDenoiseMetrics',
  'pathTracingHistoryDenoiseVariationWeight',
  'pathTracingHistoryDenoiseWindowCount',
] as const

/** What a debug view overrides or suspends. */
const PATH_TRACING_REPLACED_BY_VIEW = [
  'pathTracingPixelSamples',
  'pathTracingNoiseDrivenSampling',
  'pathTracingNoiseDrivenSamplingTolerance',
  'pathTracingNoiseDrivenSamplingView',
  'pathTracingDenoiseKind',
  'pathTracingExactSky',
  'pathTracingExactClouds',
  'pathTracingDenoiseNormalFrame',
  'pathTracingNeighbourDenoise',
  'pathTracingHistoryDenoise',
  'pathTracingHistoryDenoiseMode',
  'pathTracingDenoiseKindVarianceType',
  'pathTracingDenoiseKindOutputVarianceTexture',
  'pathTracingDenoiseKindRankedLuminanceVariance',
  'pathTracingHistoryDenoiseMotionView',
  'pathTracingHistoryDenoiseSubPixelOffset',
  'pathTracingHistoryDenoiseSharpness',
  'pathTracingHistoryDenoiseStep',
  'pathTracingHistoryDenoiseColourGap',
  'pathTracingHistoryDenoiseColourGapDetail',
  'pathTracingHistoryDenoiseBlend',
  'pathTracingHistoryDenoiseInput',
  'pathTracingHistoryDenoiseSubPixelFirstLevel',
  'pathTracingHistoryDenoiseMotionStep',
  'pathTracingHistoryDenoiseVisualizeWarp',
  'pathTracingHistoryDenoiseMetrics',
  'pathTracingHistoryDenoiseVariationWeight',
  'pathTracingHistoryDenoiseWindowCount',
  'pathTracingSkyDepthTableSize',
  'pathTracingSkyDepthTableSamples',
  'pathTracingSkyGround',
  'pathTracingClosedFormTransmittance',
  'pathTracingMarchStepLimit',
  'pathTracingVolumeSampleWeighting',
  'pathTracingCloudSkipMapSize',
  'pathTracingCloudSkipMapSamples',
  'pathTracingCloudSkipMapView',
  'pathTracingCloudBounceMode',
  'pathTracingCloudRoughnessLimit',
] as const

const PATH_TRACING_VIEW = [
  'pathTracingDebugViewTranslucent',
  'pathTracingDebugViewSamples',
  'pathTracingDebugViewCap',
  'pathTracingDebugViewOcclusionRange',
] as const

const FRONT_LAYER = [
  'sampledLightsFrontLayerSpecularOnly',
  'sampledLightsFrontLayerSoftShadows',
  'sampledLightsFrontLayerScreenTraces',
  'sampledLightsFrontLayerTemporal',
  'sampledLightsFrontLayerSpatial',
  'sampledLightsFrontLayerFastClear',
] as const

const SCREEN_TRACES = [
  'sampledLightsScreenTraceIterations',
  'sampledLightsScreenTraceDistance',
  'sampledLightsScreenTraceThickness',
  'sampledLightsScreenTraceNormalBias',
  'sampledLightsScreenTraceHair',
  'sampledLightsScreenTraceHairBias',
  'sampledLightsFirstPersonMinimumHit',
] as const

const TEMPORAL = [
  'sampledLightsTemporalHistoryDistance',
  'sampledLightsTemporalMinFrames',
  'sampledLightsTemporalClampScale',
] as const

const SPATIAL = [
  'sampledLightsSpatialDepthWeight',
  'sampledLightsSpatialRadius',
  'sampledLightsSpatialSamples',
  'sampledLightsSpatialDisocclusionFrames',
  'sampledLightsSpatialDisocclusionDiffuseVariance',
  'sampledLightsSpatialDisocclusionSpecularVariance',
  'sampledLightsSpatialHistoryVariance',
] as const

const FOG_LIGHTING = [
  'sampledLightsVolumeSamplesPerVoxel',
  'sampledLightsVolumeMinSampleWeight',
  'sampledLightsVolumeDownsample',
  'sampledLightsVolumeGuideByHistory',
  'sampledLightsVolumeGridPixelSize',
  'sampledLightsVolumeGridSizeZ',
  'sampledLightsVolumeDepthDistributionScale',
  'sampledLightsVolumeHzbOcclusionTest',
] as const

const GUIDED_BY_HISTORY = [
  'sampledLightsHiddenWeight',
  'sampledLightsHiddenWeightOnHistoryMiss',
  'sampledLightsMaxShadingWeightHidden',
  'sampledLightsPowerDelta',
] as const

const BAKED_LIGHT_VOLUME = [
  'bakedLightVolumeLoadingRange',
  'bakedLightVolumeBrickMemory',
  'bakedLightVolumeVisualize',
  'bakedLightVolumeVisualizeRadiusScale',
  'bakedLightVolumeVisualizeMinScreenFraction',
] as const

/** What only the full method reads. */
const OCCLUSION_METHOD_2 = [
  'fieldSkyOcclusionObjects',
  'fieldSkyOcclusionHistoryStabilityPass',
  'fieldSkyOcclusionStepExponentScale',
  'fieldSkyOcclusionTraverseMips',
  'fieldSkyOcclusionObjectsPerCullTile',
] as const

/** What the traced clouds read. */
const PATH_TRACING_CLOUDS = [
  'pathTracingCloudSkipMapSize',
  'pathTracingCloudSkipMapSamples',
  'pathTracingCloudSkipMapView',
  'pathTracingCloudBounceMode',
  'pathTracingCloudRoughnessLimit',
] as const

/** The table's order is what a row quotes: a root comes before what hangs from it. */
export const SAMPLED_LIGHTS_GATES: readonly Gate[] = [
  // `sdk-browser/src/lighting/manyLightsSampled/frame.ts`: `if (!values.sampledLights) {`.
  { fields: SAMPLED_LIGHTS, when: on('sampledLights'), reason: reason('sampledLightsOn') },
  // `sdk-browser/src/lighting/pathTracing/frame.ts`: `if (!pathTracingOn(rt)) {`.
  { fields: PATH_TRACING, when: on('pathTracing'), reason: reason('pathTracingOn') },
  // `sdk-browser/src/lighting/surfaceAtlas/frame.ts`: `if (!state.demanded && !shown) {`.
  {
    fields: ['pathTracing'],
    when: any(BOUNCE_ON, all(differs('reflectionQuality', 'off'), SCENE_TRACES_ON)),
    reason: reason('surfaceAtlasDemanded'),
  },
  // `sdk-core/src/contracts/settingRules.ts`: `return rule.kind === 'flag' && rule.gatedBy !== undefined && held[rule.gatedBy] === false`.
  {
    fields: HARDWARE_RAY_TRACING,
    when: RAY_TRACING_ON,
    reason: reason('rayTracingAllowedOn'),
  },
  // `sdk-browser/src/lighting/distanceField/globalField.ts`: `if (!settings.worldField || mesh.objects === 0 || clipmaps === 0) {`.
  {
    fields: WORLD_FIELD,
    when: on('worldField'),
    reason: reason('worldFieldOn'),
  },
  // `sdk-browser/src/lighting/distanceField/globalField.ts`: `if (!settings.worldField || mesh.objects === 0 || clipmaps === 0) {`.
  {
    fields: WORLD_FIELD,
    when: above('worldFieldClipmaps', 0),
    reason: reason('clipmapsAbove0'),
  },
  // `sdk-browser/src/lighting/distanceField/updateRegions.ts`: `settings.worldFieldUpdate &&`.
  {
    fields: ['worldFieldStaggeredUpdates', 'worldFieldUpdatesPerFrame'],
    when: on('worldFieldUpdate'),
    reason: reason('worldFieldUpdateOn'),
  },
  // `sdk-core/src/lighting/worldField.ts`: `const perFrame = settings.worldFieldStaggeredUpdates`.
  {
    fields: ['worldFieldUpdatesPerFrame'],
    when: on('worldFieldStaggeredUpdates'),
    reason: reason('worldFieldStaggeredUpdatesOn'),
  },
  // `sdk-core/src/lighting/worldField.ts`: `settings.worldFieldFastCameraMode ? 1 : settings.worldFieldUpdatesPerFrame`.
  {
    fields: ['worldFieldUpdatesPerFrame'],
    when: off('worldFieldFastCameraMode'),
    reason: reason('worldFieldFastCameraModeOff'),
  },
  // `sdk-browser/src/lighting/distanceField/updateRegions.ts`: `if (!settings.worldFieldFastCameraMode || !state.previousOrigin || clipmaps === 0)`.
  {
    fields: ['worldFieldCameraVelocityDecay'],
    when: on('worldFieldFastCameraMode'),
    reason: reason('worldFieldFastCameraModeOn'),
  },
  // `sdk-browser/src/lighting/distanceField/frame.ts`: `if (traced) sizeForTraces(state.settings)`.
  {
    fields: ['worldFieldTraceResolution', 'worldFieldTraceClipmapExtent'],
    when: any(BOUNCE_ON, all(differs('reflectionQuality', 'off'), SCENE_TRACES_ON)),
    reason: reason('surfaceAtlasDemanded'),
  },
  // `sdk-browser/src/lighting/distanceField/frame.ts`: `if (traced) sizeForTraces(state.settings)`.
  {
    fields: [
      'worldFieldResolution',
      'worldFieldViewDistance',
      'worldFieldClipmapExponent',
    ],
    when: not(any(BOUNCE_ON, all(differs('reflectionQuality', 'off'), SCENE_TRACES_ON))),
    reason: reason('notTracedInField'),
  },
  // `sdk-browser/src/lighting/bakedLightVolume/frame.ts`: `if (!settings.bakedLightVolume) return undefined`.
  {
    fields: BAKED_LIGHT_VOLUME,
    when: on('bakedLightVolume'),
    reason: reason('bakedLightVolumeOn'),
  },
  // `sdk-browser/src/lighting/bakedLightVolume/visualize.ts`: `!read(rt, 'bakedLightVolumeVisualize') ||`.
  {
    fields: [
      'bakedLightVolumeVisualizeRadiusScale',
      'bakedLightVolumeVisualizeMinScreenFraction',
    ],
    when: on('bakedLightVolumeVisualize'),
    reason: reason('bakedLightVolumeVisualizeOn'),
  },
  // `sdk-browser/src/frame/render/encodeSkyOcclusion.ts`: `if (rt.bounce.wanted || !skyOcclusionGate(rt, false)) return false`.
  { fields: FIELD_SKY_OCCLUSION, when: off('bounce'), reason: reason('bounceOff') },
  // `sdk-core/src/contracts/fieldSkyOcclusionOptions.ts`: `allowed: values.fieldSkyOcclusion && quality >= 1,`.
  {
    fields: FIELD_SKY_OCCLUSION,
    when: on('fieldSkyOcclusion'),
    reason: reason('fieldSkyOcclusionOn'),
  },
  // `sdk-core/src/contracts/fieldSkyOcclusionOptions.ts`: `allowed: values.fieldSkyOcclusion && quality >= 1,`.
  {
    fields: FIELD_SKY_OCCLUSION,
    when: above('fieldSkyOcclusionQuality', 0),
    reason: reason('occlusionMethod1'),
  },
  // `sdk-core/src/contracts/fieldSkyOcclusionOptions.ts`: `objects: values.fieldSkyOcclusionObjects && quality >= 2,`.
  {
    fields: OCCLUSION_METHOD_2,
    when: equals('fieldSkyOcclusionQuality', 2),
    reason: reason('occlusionMethod2'),
  },
  // `sdk-browser/src/lighting/distanceField/ao/frame.ts`: `const traced = settings.objects && !!objects && objects.count > 0`.
  {
    fields: [
      'fieldSkyOcclusionStepExponentScale',
      'fieldSkyOcclusionTraverseMips',
      'fieldSkyOcclusionObjectsPerCullTile',
    ],
    when: on('fieldSkyOcclusionObjects'),
    reason: reason('fieldSkyOcclusionObjectsOn'),
  },
  // `sdk-browser/src/lighting/distanceField/ao/frame.ts`: `const reading = settings.useHistory && view.historyValid && !inputs.historyCut`.
  {
    fields: [
      'fieldSkyOcclusionHistoryWeight',
      'fieldSkyOcclusionHistoryDistanceThreshold',
      'fieldSkyOcclusionHistoryStabilityPass',
      'fieldSkyOcclusionUseJitter',
    ],
    when: on('fieldSkyOcclusionUseHistory'),
    reason: reason('fieldSkyOcclusionUseHistoryOn'),
  },
  // `sdk-browser/src/modules/sky/skyLight/occlusionWgsl.ts`: `if(skyLight.mode.w!=0.0&&!twoSided){`.
  {
    fields: ['skyLightSpecularOcclusionStrength'],
    when: equals('fieldSkyOcclusionSpecularMode', 1),
    reason: reason('specularMode1'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/frame.ts`: `const layer = values.sampledLights && values.sampledLightsFrontLayer && frontTarget(rt)`.
  {
    fields: FRONT_LAYER,
    when: on('sampledLightsFrontLayer'),
    reason: reason('sampledLightsFrontLayerOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/samplingWgsl.ts`: `if(params.directional!=0u){`.
  {
    fields: ['sampledLightsDirectionalFraction', 'sampledLightsDirectionalMinClampWeight'],
    when: on('sampledLightsDirectional'),
    reason: reason('sampledLightsDirectionalOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/frame.ts`: `values.sampledLightsShadowMethod === 'pagedShadowMap' &&`.
  {
    fields: ['sampledLightsPagedShadowMarkPages'],
    when: equals('sampledLightsShadowMethod', 'pagedShadowMap'),
    reason: reason('shadowMethodVirtual'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/volume.ts`: `if (!settings.sampledLights || !settings.sampledLightsVolume) {`.
  {
    fields: FOG_LIGHTING,
    when: on('sampledLightsVolume'),
    reason: reason('sampledLightsVolumeOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/volume.ts`: `!settings.sampledLightsTranslucentLightVolume ||`.
  {
    fields: [
      'sampledLightsTranslucentLightVolumeDownsample',
      'sampledLightsTranslucentLightVolumeSamplesPerVoxel',
      'sampledLightsTranslucentLightVolumeMinSampleWeight',
      'sampledLightsTranslucentLightVolumeGuideByHistory',
    ],
    when: on('sampledLightsTranslucentLightVolume'),
    reason: reason('sampledLightsTranslucentLightVolumeOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/volume.ts`: `settings.sampledLightsVolumeUnified`.
  {
    fields: [
      'sampledLightsTranslucentLightVolumeDownsample',
      'sampledLightsTranslucentLightVolumeSamplesPerVoxel',
      'sampledLightsTranslucentLightVolumeMinSampleWeight',
      'sampledLightsTranslucentLightVolumeGuideByHistory',
    ],
    when: off('sampledLightsVolumeUnified'),
    reason: reason('sampledLightsVolumeUnifiedOff'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/volumeFrame.ts`: `readSetting(TRANSLUCENT_LIGHT_VOLUME_RULES, rt.context, 'translucentLightVolume')`.
  {
    fields: ['sampledLightsVolumeUnified', 'sampledLightsTranslucentLightVolume'],
    when: on('translucentLightVolume'),
    reason: reason('translucentLightVolumeOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/volumeFrame.ts`: `if (!device || !settings.sampledLights || settings.sampledLightsVolumeUnified) return undefined`.
  {
    fields: ['sampledLightsTranslucentLightVolume'],
    when: any(on('sampledLightsVolume'), off('sampledLightsVolumeUnified')),
    reason: reason('fogOrOwnSamples'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/volume.ts`: `worldTraces: settings.sampledLightsVolumeWorldSpaceTraces,`.
  {
    fields: ['sampledLightsVolumeWorldSpaceTraces'],
    when: any(
      on('sampledLightsVolume'),
      all(on('sampledLightsTranslucentLightVolume'), off('sampledLightsVolumeUnified')),
    ),
    reason: reason('sampledLightsVolumeOn'),
  },
  // `sdk-browser/src/lighting/distanceField/globalField.ts`: `if (!settings.worldField || mesh.objects === 0 || clipmaps === 0) {`.
  {
    fields: ['sampledLightsVolumeWorldSpaceTraces'],
    when: on('worldField'),
    reason: reason('worldFieldOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/hairFrame.ts`: `if (!values.sampledLights || !values.sampledLightsHairStrands) return false`.
  {
    fields: ['sampledLightsHairDownsample', 'sampledLightsHairSamplesPerPixel'],
    when: on('sampledLightsHairStrands'),
    reason: reason('sampledLightsHairStrandsOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/parameters.ts`: `sampledLightsScreenTraces: settings.sampledLightsFrontLayerScreenTraces,`.
  {
    fields: SCREEN_TRACES,
    when: any(
      on('sampledLightsScreenTraces'),
      all(on('sampledLightsFrontLayer'), on('sampledLightsFrontLayerScreenTraces')),
    ),
    reason: reason('sampledLightsScreenTracesOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/compactWgsl.ts`: the hair rays are refused without `sampledLightsScreenTraceHair`
  {
    fields: ['sampledLightsScreenTraceHairBias'],
    when: on('sampledLightsScreenTraceHair'),
    reason: reason('sampledLightsScreenTraceHairOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/paramsWgsl.ts`: `settings.sampledLightsTemporal && image.history ? 1 : 0,`.
  {
    fields: TEMPORAL,
    when: any(
      on('sampledLightsTemporal'),
      all(on('sampledLightsFrontLayer'), on('sampledLightsFrontLayerTemporal')),
    ),
    reason: reason('sampledLightsTemporalOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/paramsWgsl.ts`: `settings.sampledLightsSpatial ? 1 : 0,`.
  {
    fields: SPATIAL,
    when: any(
      on('sampledLightsSpatial'),
      all(on('sampledLightsFrontLayer'), on('sampledLightsFrontLayerSpatial')),
    ),
    reason: reason('sampledLightsSpatialOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/hashWgsl.ts`: `settings.sampledLightsGuideByHistory && settings.sampledLightsGuideByHistoryFilter`.
  {
    fields: ['sampledLightsGuideByHistoryFilter'],
    when: on('sampledLightsGuideByHistory'),
    reason: reason('sampledLightsGuideByHistoryOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/samplingWgsl.ts`: `if(params.guide==0u){return true;}`.
  {
    fields: GUIDED_BY_HISTORY,
    when: any(
      on('sampledLightsGuideByHistory'),
      on('sampledLightsVolumeGuideByHistory'),
      on('sampledLightsTranslucentLightVolumeGuideByHistory'),
    ),
    reason: reason('sampledLightsGuideByHistoryOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/powerDeltaWgsl.ts`: `if(pf.flags.x==0u){`.
  {
    fields: ['sampledLightsPowerDeltaLightPatterns'],
    when: on('sampledLightsPowerDelta'),
    reason: reason('sampledLightsPowerDeltaOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/parameters.ts`: `settings.sampledLightsTransmission ? settings.sampledLightsTransmissionSampleWeight : 0`.
  {
    fields: ['sampledLightsTransmissionSampleWeight'],
    when: on('sampledLightsTransmission'),
    reason: reason('sampledLightsTransmissionOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/framePlan.ts`: `const adaptive = settings.pathTracingUnstableFeatures && settings.pathTracingNoiseDrivenSampling`.
  {
    fields: ['pathTracingNoiseDrivenSampling'],
    when: on('pathTracingUnstableFeatures'),
    reason: reason('pathTracingUnstableFeaturesOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/encodeImage.ts`: `const adaptive = frame.adaptive && counters.iteration > 0`.
  {
    fields: ['pathTracingNoiseDrivenSamplingTolerance', 'pathTracingNoiseDrivenSamplingView'],
    when: on('pathTracingUnstableFeatures'),
    reason: reason('pathTracingUnstableFeaturesOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/display.ts`: `settings.pathTracingUnstableFeatures && settings.pathTracingNoiseDrivenSampling`.
  {
    fields: ['pathTracingNoiseDrivenSamplingTolerance', 'pathTracingNoiseDrivenSamplingView'],
    when: on('pathTracingNoiseDrivenSampling'),
    reason: reason('pathTracingNoiseDrivenSamplingOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/cloudFrame.ts`: `if (!air || !settings.pathTracingExactClouds || !grantsPathTracedClouds(device))`.
  {
    fields: PATH_TRACING_CLOUDS,
    when: on('pathTracingExactClouds'),
    reason: reason('pathTracingExactCloudsOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/frame.ts`: `settings.pathTracingDenoiseKind && chainReady(...denoisePipelinesOf(device).all)`.
  {
    fields: PATH_TRACING_DENOISER,
    when: on('pathTracingDenoiseKind'),
    reason: reason('pathTracingDenoiseKindOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/framePlan.ts`: `if (settings.pathTracingHistoryDenoise && progress.hasHistory)`.
  {
    fields: PATH_TRACING_TEMPORAL_DENOISER,
    when: on('pathTracingHistoryDenoise'),
    reason: reason('pathTracingHistoryDenoiseOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/framePlan.ts`: `if (settings.pathTracingNeighbourDenoise) {`.
  {
    fields: ['pathTracingDenoiseNormalFrame'],
    when: on('pathTracingNeighbourDenoise'),
    reason: reason('pathTracingNeighbourDenoiseOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/encodeDenoise.ts`: `const single = settings.pathTracingDenoiseKindVarianceType === 1`.
  {
    fields: ['pathTracingDenoiseKindRankedLuminanceVariance'],
    when: equals('pathTracingDenoiseKindVarianceType', 1),
    reason: reason('varianceType1'),
  },
  // `sdk-browser/src/lighting/pathTracing/denoiseParams.ts`: `settings.pathTracingHistoryDenoiseSubPixelOffset`.
  {
    fields: [
      'pathTracingHistoryDenoiseSubPixelFirstLevel',
      'pathTracingHistoryDenoiseMotionStep',
      'pathTracingHistoryDenoiseVariationWeight',
    ],
    when: on('pathTracingHistoryDenoiseSubPixelOffset'),
    reason: reason('pathTracingHistoryDenoiseSubPixelOffsetOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/encodeImage.ts`: `settings.pathTracingWeightingCorrection && settings.pathTracingSampleWeighting === 2,`.
  {
    fields: ['pathTracingWeightingCorrection'],
    when: equals('pathTracingSampleWeighting', 2),
    reason: reason('misMode2'),
  },
  // `sdk-browser/src/lighting/pathTracing/encodeImage.ts`: `if (mode === 'none') return 0`.
  {
    fields: PATH_TRACING_VIEW,
    when: differs('pathTracingDebugView', 'none'),
    reason: reason('visualizeChosen'),
  },
  // `sdk-browser/src/lighting/pathTracing/framePlan.ts`: `pathTracingDenoiseKind: false,`.
  {
    fields: PATH_TRACING_REPLACED_BY_VIEW,
    when: equals('pathTracingDebugView', 'none'),
    reason: reason('visualizeNone'),
  },
]
