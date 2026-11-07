import { above, all, any, differs, equals, not, off, on } from '../conditions'
import { reasonIn, type Gate } from '../gate'
import { BOUNCE_ON, RAY_TRACING_ON, SCENE_TRACES_ON } from './facts'

/**
 * `sampledLights`, Rendering › Shadows, and what hangs from it: the path tracer, the hardware ray tracing switches, the global distance field, the distance field occlusion and the volumetric lightmap. Paths are under `.engine/packages/`.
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
  'sampledLightsVsmMarkPages',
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
  'sampledLightsPowerDeltaLightFunctions',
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
  'sampledLightsTranslucencyVolume',
  'sampledLightsTranslucencyVolumeDownsample',
  'sampledLightsTranslucencyVolumeSamplesPerVoxel',
  'sampledLightsTranslucencyVolumeMinSampleWeight',
  'sampledLightsTranslucencyVolumeGuideByHistory',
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
  'pathTracingExperimental',
  'pathTracingSamplesPerPixel',
  'pathTracingMaxBounces',
  'pathTracingCompactionDepth',
  'pathTracingIndirectDispatch',
  'pathTracingDispatchSize',
  'pathTracingAdaptiveSampling',
  'pathTracingAdaptiveSamplingErrorThreshold',
  'pathTracingAdaptiveSamplingVisualize',
  'pathTracingProgressDisplay',
  'pathTracingWiperMode',
  'pathTracingDenoiser',
  'pathTracingDenoiserNormalSpace',
  'pathTracingSpatialDenoiser',
  'pathTracingTemporalDenoiser',
  'pathTracingTemporalDenoiserMode',
  'pathTracingDenoiserVarianceType',
  'pathTracingDenoiserOutputVarianceTexture',
  'pathTracingDenoiserRankedLuminanceVariance',
  'pathTracingTemporalDenoiserVisualizeMotionVector',
  'pathTracingTemporalDenoiserSubPixelOffset',
  'pathTracingTemporalDenoiserKappa',
  'pathTracingTemporalDenoiserEta',
  'pathTracingTemporalDenoiserDeltaE',
  'pathTracingTemporalDenoiserDeltaEHighFrequency',
  'pathTracingTemporalDenoiserAlpha',
  'pathTracingTemporalDenoiserSource',
  'pathTracingTemporalDenoiserSubPixelOffsetStartMip',
  'pathTracingTemporalDenoiserMotionOperation',
  'pathTracingTemporalDenoiserVisualizeWarp',
  'pathTracingTemporalDenoiserDistanceMetrics',
  'pathTracingTemporalDenoiserTotalVariation',
  'pathTracingTemporalDenoiserPatchCount',
  'pathTracingVisualize',
  'pathTracingVisualizeIncludeTranslucent',
  'pathTracingVisualizeSamplesPerPixel',
  'pathTracingVisualizeMaxCount',
  'pathTracingVisualizeAmbientOcclusionMaxDistance',
  'pathTracingMISMode',
  'pathTracingMISCompensation',
  'pathTracingMaxPathIntensity',
  'pathTracingApproximateCaustics',
  'pathTracingEnableEmissive',
  'pathTracingBackgroundAlpha',
  'pathTracingSamplerType',
  'pathTracingFrameIndependentTemporalSeed',
  'pathTracingSkylightCaching',
  'pathTracingFilterWidth',
  'pathTracingVisibleLights',
  'pathTracingLightGridResolution',
  'pathTracingLightGridMaxCount',
  'pathTracingLightGridAxis',
  'pathTracingEnableReferenceAtmosphere',
  'pathTracingAtmosphereOpticalDepthLUTResolution',
  'pathTracingAtmosphereOpticalDepthLUTNumSamples',
  'pathTracingEnableAtmosphereGround',
  'pathTracingUseAnalyticTransmittance',
  'pathTracingMaxRaymarchSteps',
  'pathTracingVolumeMISMode',
  'pathTracingEnableReferenceClouds',
  'pathTracingCloudAccelerationMapResolution',
  'pathTracingCloudAccelerationMapNumSamples',
  'pathTracingCloudAccelerationMapVisualize',
  'pathTracingCloudMultipleScatterMode',
  'pathTracingCloudRoughnessCutoff',
] as const

/** What the field reads once it is built; the clipmap count and the ranges the streaming reads too are left out. */
const GLOBAL_DISTANCE_FIELD = [
  'globalDistanceFieldUpdate',
  'globalDistanceFieldResolution',
  'globalDistanceFieldMipFactor',
  'globalDistanceFieldOccupancyRatio',
  'globalDistanceFieldCacheMostlyStaticSeparately',
  'globalDistanceFieldPartialUpdates',
  'globalDistanceFieldStaggeredUpdates',
  'globalDistanceFieldUpdatesPerFrame',
  'globalDistanceFieldForceFullUpdate',
  'globalDistanceFieldForceUpdateOnce',
  'globalDistanceFieldCameraVelocityDecay',
  'globalDistanceFieldAverageCulledObjectsPerCell',
  'globalDistanceFieldRecacheOnStreaming',
  'globalDistanceFieldForceRecacheOnStreaming',
  'globalDistanceFieldDebugShowStats',
  'globalDistanceFieldStartDistance',
  'globalDistanceFieldMinMeshRadius',
  'globalDistanceFieldMinMeshRadiusInVoxels',
  'globalDistanceFieldTraceResolution',
  'globalDistanceFieldCoveredExpandSurfaceScale',
  'globalDistanceFieldNotCoveredExpandSurfaceScale',
  'globalDistanceFieldSimpleCoverageBasedExpand',
  'globalDistanceFieldNotCoveredMinStepScale',
  'globalDistanceFieldDitheredTransparencyStepThreshold',
  'globalDistanceFieldDitheredTransparencyTraceThreshold',
] as const

/** What the occlusion pass reads, which the dynamic global illumination replaces. */
const DISTANCE_FIELD_OCCLUSION = [
  'distanceFieldOcclusionObjects',
  'distanceFieldOcclusionStepExponentScale',
  'distanceFieldOcclusionMaxViewDistance',
  'distanceFieldOcclusionViewFadeDistanceScale',
  'distanceFieldOcclusionSampleSet',
  'distanceFieldOcclusionJitterConeDirections',
  'distanceFieldOcclusionUseJitter',
  'distanceFieldOcclusionTraverseMips',
  'distanceFieldOcclusionUseHistory',
  'distanceFieldOcclusionHistoryStabilityPass',
  'distanceFieldOcclusionHistoryWeight',
  'distanceFieldOcclusionHistoryDistanceThreshold',
  'distanceFieldOcclusionSpecularMode',
  'skyLightSpecularOcclusionStrength',
  'distanceFieldOcclusionObjectsPerCullTile',
] as const

/** The switches the ray tracing master cuts at the read itself (`gatedFlag`). */
const HARDWARE_RAY_TRACING = [
  'sampledLightsHardwareRayTracing',
  'translucencyGiHardwareRayTracing',
  'rayTracedSkyLightAllowed',
  'rayTracedAmbientOcclusionAllowed',
  'reflectionHardwareRayTracing',
  'heterogeneousVolumesHardwareRayTracing',
  'visualizeHardwareRayTracing',
  'screenProbeRadianceCacheHardwareRayTracing',
  'screenProbeHardwareRayTracing',
  'screenProbeShortRangeAOHardwareRayTracing',
] as const

/** The denoiser chain. */
const PATH_TRACING_DENOISER = [
  'pathTracingDenoiserNormalSpace',
  'pathTracingSpatialDenoiser',
  'pathTracingTemporalDenoiser',
  'pathTracingTemporalDenoiserMode',
  'pathTracingDenoiserVarianceType',
  'pathTracingDenoiserOutputVarianceTexture',
  'pathTracingDenoiserRankedLuminanceVariance',
  'pathTracingTemporalDenoiserVisualizeMotionVector',
  'pathTracingTemporalDenoiserSubPixelOffset',
  'pathTracingTemporalDenoiserKappa',
  'pathTracingTemporalDenoiserEta',
  'pathTracingTemporalDenoiserDeltaE',
  'pathTracingTemporalDenoiserDeltaEHighFrequency',
  'pathTracingTemporalDenoiserAlpha',
  'pathTracingTemporalDenoiserSource',
  'pathTracingTemporalDenoiserSubPixelOffsetStartMip',
  'pathTracingTemporalDenoiserMotionOperation',
  'pathTracingTemporalDenoiserVisualizeWarp',
  'pathTracingTemporalDenoiserDistanceMetrics',
  'pathTracingTemporalDenoiserTotalVariation',
  'pathTracingTemporalDenoiserPatchCount',
] as const

/** The temporal denoiser stage. */
const PATH_TRACING_TEMPORAL_DENOISER = [
  'pathTracingTemporalDenoiserVisualizeMotionVector',
  'pathTracingTemporalDenoiserSubPixelOffset',
  'pathTracingTemporalDenoiserKappa',
  'pathTracingTemporalDenoiserEta',
  'pathTracingTemporalDenoiserDeltaE',
  'pathTracingTemporalDenoiserDeltaEHighFrequency',
  'pathTracingTemporalDenoiserAlpha',
  'pathTracingTemporalDenoiserSource',
  'pathTracingTemporalDenoiserSubPixelOffsetStartMip',
  'pathTracingTemporalDenoiserMotionOperation',
  'pathTracingTemporalDenoiserVisualizeWarp',
  'pathTracingTemporalDenoiserDistanceMetrics',
  'pathTracingTemporalDenoiserTotalVariation',
  'pathTracingTemporalDenoiserPatchCount',
] as const

/** What a debug view overrides or suspends. */
const PATH_TRACING_REPLACED_BY_VIEW = [
  'pathTracingSamplesPerPixel',
  'pathTracingAdaptiveSampling',
  'pathTracingAdaptiveSamplingErrorThreshold',
  'pathTracingAdaptiveSamplingVisualize',
  'pathTracingDenoiser',
  'pathTracingEnableReferenceAtmosphere',
  'pathTracingEnableReferenceClouds',
  'pathTracingDenoiserNormalSpace',
  'pathTracingSpatialDenoiser',
  'pathTracingTemporalDenoiser',
  'pathTracingTemporalDenoiserMode',
  'pathTracingDenoiserVarianceType',
  'pathTracingDenoiserOutputVarianceTexture',
  'pathTracingDenoiserRankedLuminanceVariance',
  'pathTracingTemporalDenoiserVisualizeMotionVector',
  'pathTracingTemporalDenoiserSubPixelOffset',
  'pathTracingTemporalDenoiserKappa',
  'pathTracingTemporalDenoiserEta',
  'pathTracingTemporalDenoiserDeltaE',
  'pathTracingTemporalDenoiserDeltaEHighFrequency',
  'pathTracingTemporalDenoiserAlpha',
  'pathTracingTemporalDenoiserSource',
  'pathTracingTemporalDenoiserSubPixelOffsetStartMip',
  'pathTracingTemporalDenoiserMotionOperation',
  'pathTracingTemporalDenoiserVisualizeWarp',
  'pathTracingTemporalDenoiserDistanceMetrics',
  'pathTracingTemporalDenoiserTotalVariation',
  'pathTracingTemporalDenoiserPatchCount',
  'pathTracingAtmosphereOpticalDepthLUTResolution',
  'pathTracingAtmosphereOpticalDepthLUTNumSamples',
  'pathTracingEnableAtmosphereGround',
  'pathTracingUseAnalyticTransmittance',
  'pathTracingMaxRaymarchSteps',
  'pathTracingVolumeMISMode',
  'pathTracingCloudAccelerationMapResolution',
  'pathTracingCloudAccelerationMapNumSamples',
  'pathTracingCloudAccelerationMapVisualize',
  'pathTracingCloudMultipleScatterMode',
  'pathTracingCloudRoughnessCutoff',
] as const

const PATH_TRACING_VIEW = [
  'pathTracingVisualizeIncludeTranslucent',
  'pathTracingVisualizeSamplesPerPixel',
  'pathTracingVisualizeMaxCount',
  'pathTracingVisualizeAmbientOcclusionMaxDistance',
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

const VOLUMETRIC_LIGHTMAP = [
  'volumetricLightmapLoadingRange',
  'volumetricLightmapBrickMemory',
  'volumetricLightmapVisualize',
  'volumetricLightmapVisualizeRadiusScale',
  'volumetricLightmapVisualizeMinScreenFraction',
] as const

/** What only the full method reads. */
const OCCLUSION_METHOD_2 = [
  'distanceFieldOcclusionObjects',
  'distanceFieldOcclusionHistoryStabilityPass',
  'distanceFieldOcclusionStepExponentScale',
  'distanceFieldOcclusionTraverseMips',
  'distanceFieldOcclusionObjectsPerCullTile',
] as const

/** What the traced clouds read. */
const PATH_TRACING_CLOUDS = [
  'pathTracingCloudAccelerationMapResolution',
  'pathTracingCloudAccelerationMapNumSamples',
  'pathTracingCloudAccelerationMapVisualize',
  'pathTracingCloudMultipleScatterMode',
  'pathTracingCloudRoughnessCutoff',
] as const

/** The table's order is what a row quotes: a root comes before what hangs from it. */
export const SAMPLED_LIGHTS_GATES: readonly Gate[] = [
  // `sdk-browser/src/lighting/manyLightsSampled/frame.ts`: `if (!values.sampledLights) {`.
  { fields: SAMPLED_LIGHTS, when: on('sampledLights'), reason: reason('sampledLightsOn') },
  // `sdk-browser/src/lighting/pathTracing/frame.ts`: `if (!pathTracingOn(rt)) {`.
  { fields: PATH_TRACING, when: on('pathTracing'), reason: reason('pathTracingOn') },
  // `sdk-browser/src/lighting/surfaceCache/frame.ts`: `if (!state.demanded && !shown) {`.
  {
    fields: ['pathTracing'],
    when: any(BOUNCE_ON, all(differs('reflectionQuality', 'off'), SCENE_TRACES_ON)),
    reason: reason('surfaceCacheDemanded'),
  },
  // `sdk-core/src/contracts/settingRules.ts`: `return rule.kind === 'flag' && rule.gatedBy !== undefined && held[rule.gatedBy] === false`.
  {
    fields: HARDWARE_RAY_TRACING,
    when: RAY_TRACING_ON,
    reason: reason('rayTracingEnableOn'),
  },
  // `sdk-browser/src/lighting/distanceField/globalField.ts`: `if (!settings.globalDistanceField || mesh.objects === 0 || clipmaps === 0) {`.
  {
    fields: GLOBAL_DISTANCE_FIELD,
    when: on('globalDistanceField'),
    reason: reason('globalDistanceFieldOn'),
  },
  // `sdk-browser/src/lighting/distanceField/globalField.ts`: `if (!settings.globalDistanceField || mesh.objects === 0 || clipmaps === 0) {`.
  {
    fields: GLOBAL_DISTANCE_FIELD,
    when: above('globalDistanceFieldClipmaps', 0),
    reason: reason('clipmapsAbove0'),
  },
  // `sdk-browser/src/lighting/distanceField/updateRegions.ts`: `settings.globalDistanceFieldUpdate &&`.
  {
    fields: ['globalDistanceFieldStaggeredUpdates', 'globalDistanceFieldUpdatesPerFrame'],
    when: on('globalDistanceFieldUpdate'),
    reason: reason('globalDistanceFieldUpdateOn'),
  },
  // `sdk-core/src/lighting/globalDistanceField.ts`: `const perFrame = settings.globalDistanceFieldStaggeredUpdates`.
  {
    fields: ['globalDistanceFieldUpdatesPerFrame'],
    when: on('globalDistanceFieldStaggeredUpdates'),
    reason: reason('globalDistanceFieldStaggeredUpdatesOn'),
  },
  // `sdk-core/src/lighting/globalDistanceField.ts`: `settings.globalDistanceFieldFastCameraMode ? 1 : settings.globalDistanceFieldUpdatesPerFrame`.
  {
    fields: ['globalDistanceFieldUpdatesPerFrame'],
    when: off('globalDistanceFieldFastCameraMode'),
    reason: reason('globalDistanceFieldFastCameraModeOff'),
  },
  // `sdk-browser/src/lighting/distanceField/updateRegions.ts`: `if (!settings.globalDistanceFieldFastCameraMode || !state.previousOrigin || clipmaps === 0)`.
  {
    fields: ['globalDistanceFieldCameraVelocityDecay'],
    when: on('globalDistanceFieldFastCameraMode'),
    reason: reason('globalDistanceFieldFastCameraModeOn'),
  },
  // `sdk-browser/src/lighting/distanceField/frame.ts`: `if (traced) sizeForTraces(state.settings)`.
  {
    fields: ['globalDistanceFieldTraceResolution', 'globalDistanceFieldTraceClipmapExtent'],
    when: any(BOUNCE_ON, all(differs('reflectionQuality', 'off'), SCENE_TRACES_ON)),
    reason: reason('surfaceCacheDemanded'),
  },
  // `sdk-browser/src/lighting/distanceField/frame.ts`: `if (traced) sizeForTraces(state.settings)`.
  {
    fields: [
      'globalDistanceFieldResolution',
      'globalDistanceFieldViewDistance',
      'globalDistanceFieldClipmapExponent',
    ],
    when: not(any(BOUNCE_ON, all(differs('reflectionQuality', 'off'), SCENE_TRACES_ON))),
    reason: reason('notTracedInField'),
  },
  // `sdk-browser/src/lighting/volumetricLightmap/frame.ts`: `if (!settings.volumetricLightmap) return undefined`.
  {
    fields: VOLUMETRIC_LIGHTMAP,
    when: on('volumetricLightmap'),
    reason: reason('volumetricLightmapOn'),
  },
  // `sdk-browser/src/lighting/volumetricLightmap/visualize.ts`: `!read(rt, 'volumetricLightmapVisualize') ||`.
  {
    fields: [
      'volumetricLightmapVisualizeRadiusScale',
      'volumetricLightmapVisualizeMinScreenFraction',
    ],
    when: on('volumetricLightmapVisualize'),
    reason: reason('volumetricLightmapVisualizeOn'),
  },
  // `sdk-browser/src/frame/render/encodeSkyOcclusion.ts`: `if (rt.bounce.wanted || !skyOcclusionGate(rt, false)) return false`.
  { fields: DISTANCE_FIELD_OCCLUSION, when: off('bounce'), reason: reason('bounceOff') },
  // `sdk-core/src/contracts/distanceFieldOcclusionOptions.ts`: `allowed: values.distanceFieldOcclusion && quality >= 1,`.
  {
    fields: DISTANCE_FIELD_OCCLUSION,
    when: on('distanceFieldOcclusion'),
    reason: reason('distanceFieldOcclusionOn'),
  },
  // `sdk-core/src/contracts/distanceFieldOcclusionOptions.ts`: `allowed: values.distanceFieldOcclusion && quality >= 1,`.
  {
    fields: DISTANCE_FIELD_OCCLUSION,
    when: above('distanceFieldOcclusionQuality', 0),
    reason: reason('occlusionMethod1'),
  },
  // `sdk-core/src/contracts/distanceFieldOcclusionOptions.ts`: `objects: values.distanceFieldOcclusionObjects && quality >= 2,`.
  {
    fields: OCCLUSION_METHOD_2,
    when: equals('distanceFieldOcclusionQuality', 2),
    reason: reason('occlusionMethod2'),
  },
  // `sdk-browser/src/lighting/distanceField/ao/frame.ts`: `const traced = settings.objects && !!objects && objects.count > 0`.
  {
    fields: [
      'distanceFieldOcclusionStepExponentScale',
      'distanceFieldOcclusionTraverseMips',
      'distanceFieldOcclusionObjectsPerCullTile',
    ],
    when: on('distanceFieldOcclusionObjects'),
    reason: reason('distanceFieldOcclusionObjectsOn'),
  },
  // `sdk-browser/src/lighting/distanceField/ao/frame.ts`: `const reading = settings.useHistory && view.historyValid && !inputs.historyCut`.
  {
    fields: [
      'distanceFieldOcclusionHistoryWeight',
      'distanceFieldOcclusionHistoryDistanceThreshold',
      'distanceFieldOcclusionHistoryStabilityPass',
      'distanceFieldOcclusionUseJitter',
    ],
    when: on('distanceFieldOcclusionUseHistory'),
    reason: reason('distanceFieldOcclusionUseHistoryOn'),
  },
  // `sdk-browser/src/modules/sky/skyLight/occlusionWgsl.ts`: `if(skyLight.mode.w!=0.0&&!twoSided){`.
  {
    fields: ['skyLightSpecularOcclusionStrength'],
    when: equals('distanceFieldOcclusionSpecularMode', 1),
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
  // `sdk-browser/src/lighting/manyLightsSampled/frame.ts`: `values.sampledLightsShadowMethod === 'virtualShadowMap' &&`.
  {
    fields: ['sampledLightsVsmMarkPages'],
    when: equals('sampledLightsShadowMethod', 'virtualShadowMap'),
    reason: reason('shadowMethodVirtual'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/volume.ts`: `if (!settings.sampledLights || !settings.sampledLightsVolume) {`.
  {
    fields: FOG_LIGHTING,
    when: on('sampledLightsVolume'),
    reason: reason('sampledLightsVolumeOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/volume.ts`: `!settings.sampledLightsTranslucencyVolume ||`.
  {
    fields: [
      'sampledLightsTranslucencyVolumeDownsample',
      'sampledLightsTranslucencyVolumeSamplesPerVoxel',
      'sampledLightsTranslucencyVolumeMinSampleWeight',
      'sampledLightsTranslucencyVolumeGuideByHistory',
    ],
    when: on('sampledLightsTranslucencyVolume'),
    reason: reason('sampledLightsTranslucencyVolumeOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/volume.ts`: `settings.sampledLightsVolumeUnified`.
  {
    fields: [
      'sampledLightsTranslucencyVolumeDownsample',
      'sampledLightsTranslucencyVolumeSamplesPerVoxel',
      'sampledLightsTranslucencyVolumeMinSampleWeight',
      'sampledLightsTranslucencyVolumeGuideByHistory',
    ],
    when: off('sampledLightsVolumeUnified'),
    reason: reason('sampledLightsVolumeUnifiedOff'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/volumeFrame.ts`: `readSetting(TRANSLUCENCY_VOLUME_RULES, rt.context, 'translucencyVolume')`.
  {
    fields: ['sampledLightsVolumeUnified', 'sampledLightsTranslucencyVolume'],
    when: on('translucencyVolume'),
    reason: reason('translucencyVolumeOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/volumeFrame.ts`: `if (!device || !settings.sampledLights || settings.sampledLightsVolumeUnified) return undefined`.
  {
    fields: ['sampledLightsTranslucencyVolume'],
    when: any(on('sampledLightsVolume'), off('sampledLightsVolumeUnified')),
    reason: reason('fogOrOwnSamples'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/volume.ts`: `worldTraces: settings.sampledLightsVolumeWorldSpaceTraces,`.
  {
    fields: ['sampledLightsVolumeWorldSpaceTraces'],
    when: any(
      on('sampledLightsVolume'),
      all(on('sampledLightsTranslucencyVolume'), off('sampledLightsVolumeUnified')),
    ),
    reason: reason('sampledLightsVolumeOn'),
  },
  // `sdk-browser/src/lighting/distanceField/globalField.ts`: `if (!settings.globalDistanceField || mesh.objects === 0 || clipmaps === 0) {`.
  {
    fields: ['sampledLightsVolumeWorldSpaceTraces'],
    when: on('globalDistanceField'),
    reason: reason('globalDistanceFieldOn'),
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
      on('sampledLightsTranslucencyVolumeGuideByHistory'),
    ),
    reason: reason('sampledLightsGuideByHistoryOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/powerDeltaWgsl.ts`: `if(pf.flags.x==0u){`.
  {
    fields: ['sampledLightsPowerDeltaLightFunctions'],
    when: on('sampledLightsPowerDelta'),
    reason: reason('sampledLightsPowerDeltaOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/parameters.ts`: `settings.sampledLightsTransmission ? settings.sampledLightsTransmissionSampleWeight : 0`.
  {
    fields: ['sampledLightsTransmissionSampleWeight'],
    when: on('sampledLightsTransmission'),
    reason: reason('sampledLightsTransmissionOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/framePlan.ts`: `const adaptive = settings.pathTracingExperimental && settings.pathTracingAdaptiveSampling`.
  {
    fields: ['pathTracingAdaptiveSampling'],
    when: on('pathTracingExperimental'),
    reason: reason('pathTracingExperimentalOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/encodeImage.ts`: `const adaptive = frame.adaptive && counters.iteration > 0`.
  {
    fields: ['pathTracingAdaptiveSamplingErrorThreshold', 'pathTracingAdaptiveSamplingVisualize'],
    when: on('pathTracingExperimental'),
    reason: reason('pathTracingExperimentalOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/display.ts`: `settings.pathTracingExperimental && settings.pathTracingAdaptiveSampling`.
  {
    fields: ['pathTracingAdaptiveSamplingErrorThreshold', 'pathTracingAdaptiveSamplingVisualize'],
    when: on('pathTracingAdaptiveSampling'),
    reason: reason('pathTracingAdaptiveSamplingOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/cloudFrame.ts`: `if (!air || !settings.pathTracingEnableReferenceClouds || !grantsPathTracedClouds(device))`.
  {
    fields: PATH_TRACING_CLOUDS,
    when: on('pathTracingEnableReferenceClouds'),
    reason: reason('pathTracingEnableReferenceCloudsOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/frame.ts`: `settings.pathTracingDenoiser && chainReady(...denoisePipelinesOf(device).all)`.
  {
    fields: PATH_TRACING_DENOISER,
    when: on('pathTracingDenoiser'),
    reason: reason('pathTracingDenoiserOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/framePlan.ts`: `if (settings.pathTracingTemporalDenoiser && progress.hasHistory)`.
  {
    fields: PATH_TRACING_TEMPORAL_DENOISER,
    when: on('pathTracingTemporalDenoiser'),
    reason: reason('pathTracingTemporalDenoiserOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/framePlan.ts`: `if (settings.pathTracingSpatialDenoiser) {`.
  {
    fields: ['pathTracingDenoiserNormalSpace'],
    when: on('pathTracingSpatialDenoiser'),
    reason: reason('pathTracingSpatialDenoiserOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/encodeDenoise.ts`: `const single = settings.pathTracingDenoiserVarianceType === 1`.
  {
    fields: ['pathTracingDenoiserRankedLuminanceVariance'],
    when: equals('pathTracingDenoiserVarianceType', 1),
    reason: reason('varianceType1'),
  },
  // `sdk-browser/src/lighting/pathTracing/denoiseParams.ts`: `settings.pathTracingTemporalDenoiserSubPixelOffset`.
  {
    fields: [
      'pathTracingTemporalDenoiserSubPixelOffsetStartMip',
      'pathTracingTemporalDenoiserMotionOperation',
      'pathTracingTemporalDenoiserTotalVariation',
    ],
    when: on('pathTracingTemporalDenoiserSubPixelOffset'),
    reason: reason('pathTracingTemporalDenoiserSubPixelOffsetOn'),
  },
  // `sdk-browser/src/lighting/pathTracing/encodeImage.ts`: `settings.pathTracingMISCompensation && settings.pathTracingMISMode === 2,`.
  {
    fields: ['pathTracingMISCompensation'],
    when: equals('pathTracingMISMode', 2),
    reason: reason('misMode2'),
  },
  // `sdk-browser/src/lighting/pathTracing/encodeImage.ts`: `if (mode === 'none') return 0`.
  {
    fields: PATH_TRACING_VIEW,
    when: differs('pathTracingVisualize', 'none'),
    reason: reason('visualizeChosen'),
  },
  // `sdk-browser/src/lighting/pathTracing/framePlan.ts`: `pathTracingDenoiser: false,`.
  {
    fields: PATH_TRACING_REPLACED_BY_VIEW,
    when: equals('pathTracingVisualize', 'none'),
    reason: reason('visualizeNone'),
  },
]
