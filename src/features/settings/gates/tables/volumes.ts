import { above, all, among, any, atLeast, differs, equals, not, off, on } from '../conditions'
import { reasonIn, type Gate } from '../gate'
import { RAY_TRACING_ON } from './facts'

/**
 * `volumes`: the fog, the sub-surface scattering, the translucency, the water, the hair strands and the heterogeneous volumes, Rendering › Effects and Shadows. Paths are under `.engine/packages/`.
 */

const reason = reasonIn('volumes')

/** Every setting of the hair strands but their switch. */
const HAIR_STRANDS = [
  'hairVisibilitySamplesPerPixel',
  'hairVisibilityMeanSamplesPerPixel',
  'hairVisibilityFullCoverageThreshold',
  'hairVisibilitySortByDepth',
  'hairVisibilityResolutionScaleAware',
  'hairVisibilityComputeRaster',
  'hairVisibilityComputeRasterForward',
  'hairVisibilityComputeRasterNumBinners',
  'hairVisibilityComputeRasterNumRasterizers',
  'hairVisibilityComputeRasterMaxTiles',
  'hairVisibilityNaiveRaster',
  'hairVisibilityTileCompaction',
  'hairVisibilityClassification',
  'hairVisibilityComputeRasterTileSize',
  'hairVisibilityNumClassifiers',
  'hairVisibilityComputeRasterNumRasterizersNaive',
  'hairVisibilityCoverageMapping',
  'hairVelocityType',
  'hairVelocityThreshold',
  'hairVisibilityWriteVelocityCoverageThreshold',
  'hairStableRasterization',
  'hairScatterSceneLighting',
  'hairStrandsComposition',
  'hairCastContactShadow',
  'hairRenderCustomDepth',
  'renderCurve',
  'renderCurveSwRaster',
  'renderCurveRasterNumBinners',
  'renderCurveRasterNumRasterizers',
  'renderCurveRasterMinCoverage',
  'hairCustomDepthCoverageThreshold',
  'hairRasterizationScale',
  'hairShadowRasterizationScale',
  'hairStableRasterizationScale',
  'hairCastShadowWhenOutOfView',
  'hairOutOfViewShadowDistance',
  'hairVoxelization',
  'hairVoxelizationAabbScale',
  'hairVoxelDensityScale',
  'hairVoxelDensityScaleShadow',
  'hairVoxelDepthBiasScaleShadow',
  'hairVoxelSteppingScale',
  'hairVoxelSteppingScaleShadow',
  'hairVoxelDensityScaleTransmittance',
  'hairVoxelDepthBiasScaleTransmittance',
  'hairVoxelSteppingScaleTransmittance',
  'hairVoxelDensityScaleAO',
  'hairVoxelDensityScaleRaytracing',
  'hairVoxelSteppingScaleRaytracing',
  'hairVoxelDepthBiasScaleEnvironment',
  'hairVoxelSteppingScaleEnvironment',
  'hairEnvironmentIntegration',
  'hairSkyLightingSampleCount',
  'hairSkyLightingDistanceThreshold',
  'hairSkyLightingScreenTraceOcclusion',
  'hairVoxelDensityScaleEnvironment',
  'hairSkyAO',
  'hairSkyAOSampleCount',
  'hairSkyAODistanceThreshold',
  'hairTransmittanceSuperSampling',
  'hairTransmittanceMipTraversal',
  'hairVoxelForceTransmittanceAndShadow',
  'hairLutIncidentAngleCount',
  'hairLutRoughnessCount',
  'hairLutAbsorptionCount',
  'hairLutSampleCountScale',
  'hairComponentR',
  'hairComponentTT',
  'hairComponentTRT',
  'hairComponentLocalScattering',
  'hairComponentGlobalScattering',
  'hairComponentTTModel',
  'hairDeepShadowResolution',
  'hairDeepShadowMinResolution',
  'hairDeepShadowMaxFrustumAngle',
  'hairDeepShadowAabbScale',
  'hairDeepShadowKernelType',
  'hairDeepShadowMaskKernelType',
  'hairDeepShadowRandomType',
  'hairDeepShadowKernelAperture',
  'hairDeepShadowDensityScale',
  'hairDeepShadowDepthBiasScale',
  'hairVoxelWorldSize',
  'hairVoxelPageResolution',
  'hairVoxelPageCountPerDim',
  'hairVoxelSizeInPixel',
  'hairVoxelAdaptive',
  'hairVoxelAdaptiveCorrectionSpeed',
  'hairVoxelAdaptiveCorrectionThreshold',
  'hairVoxelGpuDriven',
  'hairVoxelGpuDrivenMinPageIndexResolution',
  'hairVoxelGpuDrivenMaxPageIndexResolution',
  'hairVoxelInvalidateEmptyPageIndex',
  'hairVoxelInjectOpaqueDepth',
  'hairVoxelInjectOpaqueBiasCount',
  'hairVoxelInjectOpaqueMarkCount',
  'hairVoxelJitter',
  'hairWriteGBufferData',
  'hairCastShadowWhenOutOfViewDebug',
  'hairDeepShadowDebugIndex',
  'hairDeepShadowDebugScale',
  'hairDeepShadowDebugMacroBounds',
  'hairDeepShadowDebugShadowBounds',
  'hairVoxelDebugTraversal',
  'hairVoxelDebugDrawVoxels',
  'hairVoxelDebugDrawPages',
  'hairVoxelDebugForcedMip',
] as const

/** Every setting of the heterogeneous volumes but their switch. */
const HETEROGENEOUS_VOLUMES = [
  'heterogeneousVolumesAllowed',
  'heterogeneousVolumesShadows',
  'heterogeneousVolumesTranslucency',
  'heterogeneousVolumesVelocity',
  'heterogeneousVolumesComposition',
  'heterogeneousVolumesShadowsResolution',
  'heterogeneousVolumesShadowsPrecision',
  'heterogeneousVolumesShadowsNearClippingDistance',
  'heterogeneousVolumesShadowsStepSize',
  'heterogeneousVolumesDownsampleFactor',
  'heterogeneousVolumesJitter',
  'heterogeneousVolumesMaxStepCount',
  'heterogeneousVolumesStepSize',
  'heterogeneousVolumesShadowStepSize',
  'heterogeneousVolumesMaxTraceDistance',
  'heterogeneousVolumesMaxShadowTraceDistance',
  'heterogeneousVolumesLightingCache',
  'heterogeneousVolumesLightingCacheDownsampleFactor',
  'heterogeneousVolumesDepthSort',
  'heterogeneousVolumesHeightFog',
  'heterogeneousVolumesVolumetricFog',
  'heterogeneousVolumesFogInscattering',
  'heterogeneousVolumesIndirectLightingMode',
  'heterogeneousVolumesIndirectLighting',
  'heterogeneousVolumesScalability',
  'heterogeneousVolumesUseExistenceMask',
  'heterogeneousVolumesAmbientOcclusion',
  'heterogeneousVolumesAmbientOcclusionDownsampleFactor',
  'heterogeneousVolumesAmbientOcclusionRayCountX',
  'heterogeneousVolumesAmbientOcclusionRayCountY',
  'heterogeneousVolumesAmbientOcclusionMaxTraceDistance',
  'heterogeneousVolumesAmbientOcclusionMaxStepCount',
  'heterogeneousVolumesPreshading',
  'heterogeneousVolumesPreshadingMipLevel',
  'heterogeneousVolumesPreshadingPixelFormat',
  'heterogeneousVolumesPreshadingCLOD',
  'heterogeneousVolumesCLOD',
  'heterogeneousVolumesCLODBias',
  'heterogeneousVolumesVolumeResolutionX',
  'heterogeneousVolumesVolumeResolutionY',
  'heterogeneousVolumesVolumeResolutionZ',
  'heterogeneousVolumesLightDirectional',
  'heterogeneousVolumesLightPoint',
  'heterogeneousVolumesLightSpot',
  'heterogeneousVolumesLightRect',
  'heterogeneousVolumesUpsample',
  'heterogeneousVolumesFilter',
  'heterogeneousVolumesFilterWidth',
  'heterogeneousVolumesShadowsPipeline',
  'heterogeneousVolumesOrthoGrid',
  'heterogeneousVolumesBottomLevelGridResolution',
  'heterogeneousVolumesIndirectionGrid',
  'heterogeneousVolumesIndirectionGridResolution',
  'heterogeneousVolumesMinimumVoxelSizeInFrustum',
  'heterogeneousVolumesMinimumVoxelSizeOutsideFrustum',
  'heterogeneousVolumesTopLevelBitmask',
  'heterogeneousVolumesMajorantGrid',
  'heterogeneousVolumesMajorantGridMax',
  'heterogeneousVolumesSparseVoxelGenerationMipBias',
  'heterogeneousVolumesSparseVoxelRefinement',
  'heterogeneousVolumesShadowsMaxSampleCount',
  'heterogeneousVolumesShadowsAbsoluteErrorThreshold',
  'heterogeneousVolumesShadowsRelativeErrorThreshold',
  'heterogeneousVolumesShadowsUseAvsmCompression',
  'heterogeneousVolumesShadowsDebugTweak',
  'heterogeneousVolumesShadowsShadingRate',
  'heterogeneousVolumesShadowsOutOfFrustumShadingRate',
  'heterogeneousVolumesShadowsJitter',
  'heterogeneousVolumesOrthoGridMaxBottomLevelMemoryInMegabytes',
  'heterogeneousVolumesBottomLevelGridHomogeneousAggregation',
  'heterogeneousVolumesBottomLevelGridHomogeneousAggregationThreshold',
  'heterogeneousVolumesShadowsLightDirectional',
  'heterogeneousVolumesShadowsLightPoint',
  'heterogeneousVolumesShadowsLightSpot',
  'heterogeneousVolumesShadowsLightRect',
  'heterogeneousVolumesDebug',
  'heterogeneousVolumesShadowsType',
  'heterogeneousVolumesHardwareRayTracing',
] as const

/** The same, the profile’s switch left out. */
const HETEROGENEOUS_VOLUMES_ALLOWED = [
  'heterogeneousVolumesShadows',
  'heterogeneousVolumesTranslucency',
  'heterogeneousVolumesVelocity',
  'heterogeneousVolumesComposition',
  'heterogeneousVolumesShadowsResolution',
  'heterogeneousVolumesShadowsPrecision',
  'heterogeneousVolumesShadowsNearClippingDistance',
  'heterogeneousVolumesShadowsStepSize',
  'heterogeneousVolumesDownsampleFactor',
  'heterogeneousVolumesJitter',
  'heterogeneousVolumesMaxStepCount',
  'heterogeneousVolumesStepSize',
  'heterogeneousVolumesShadowStepSize',
  'heterogeneousVolumesMaxTraceDistance',
  'heterogeneousVolumesMaxShadowTraceDistance',
  'heterogeneousVolumesLightingCache',
  'heterogeneousVolumesLightingCacheDownsampleFactor',
  'heterogeneousVolumesDepthSort',
  'heterogeneousVolumesHeightFog',
  'heterogeneousVolumesVolumetricFog',
  'heterogeneousVolumesFogInscattering',
  'heterogeneousVolumesIndirectLightingMode',
  'heterogeneousVolumesIndirectLighting',
  'heterogeneousVolumesScalability',
  'heterogeneousVolumesUseExistenceMask',
  'heterogeneousVolumesAmbientOcclusion',
  'heterogeneousVolumesAmbientOcclusionDownsampleFactor',
  'heterogeneousVolumesAmbientOcclusionRayCountX',
  'heterogeneousVolumesAmbientOcclusionRayCountY',
  'heterogeneousVolumesAmbientOcclusionMaxTraceDistance',
  'heterogeneousVolumesAmbientOcclusionMaxStepCount',
  'heterogeneousVolumesPreshading',
  'heterogeneousVolumesPreshadingMipLevel',
  'heterogeneousVolumesPreshadingPixelFormat',
  'heterogeneousVolumesPreshadingCLOD',
  'heterogeneousVolumesCLOD',
  'heterogeneousVolumesCLODBias',
  'heterogeneousVolumesVolumeResolutionX',
  'heterogeneousVolumesVolumeResolutionY',
  'heterogeneousVolumesVolumeResolutionZ',
  'heterogeneousVolumesLightDirectional',
  'heterogeneousVolumesLightPoint',
  'heterogeneousVolumesLightSpot',
  'heterogeneousVolumesLightRect',
  'heterogeneousVolumesUpsample',
  'heterogeneousVolumesFilter',
  'heterogeneousVolumesFilterWidth',
  'heterogeneousVolumesShadowsPipeline',
  'heterogeneousVolumesOrthoGrid',
  'heterogeneousVolumesBottomLevelGridResolution',
  'heterogeneousVolumesIndirectionGrid',
  'heterogeneousVolumesIndirectionGridResolution',
  'heterogeneousVolumesMinimumVoxelSizeInFrustum',
  'heterogeneousVolumesMinimumVoxelSizeOutsideFrustum',
  'heterogeneousVolumesTopLevelBitmask',
  'heterogeneousVolumesMajorantGrid',
  'heterogeneousVolumesMajorantGridMax',
  'heterogeneousVolumesSparseVoxelGenerationMipBias',
  'heterogeneousVolumesSparseVoxelRefinement',
  'heterogeneousVolumesShadowsMaxSampleCount',
  'heterogeneousVolumesShadowsAbsoluteErrorThreshold',
  'heterogeneousVolumesShadowsRelativeErrorThreshold',
  'heterogeneousVolumesShadowsUseAvsmCompression',
  'heterogeneousVolumesShadowsDebugTweak',
  'heterogeneousVolumesShadowsShadingRate',
  'heterogeneousVolumesShadowsOutOfFrustumShadingRate',
  'heterogeneousVolumesShadowsJitter',
  'heterogeneousVolumesOrthoGridMaxBottomLevelMemoryInMegabytes',
  'heterogeneousVolumesBottomLevelGridHomogeneousAggregation',
  'heterogeneousVolumesBottomLevelGridHomogeneousAggregationThreshold',
  'heterogeneousVolumesShadowsLightDirectional',
  'heterogeneousVolumesShadowsLightPoint',
  'heterogeneousVolumesShadowsLightSpot',
  'heterogeneousVolumesShadowsLightRect',
  'heterogeneousVolumesDebug',
  'heterogeneousVolumesShadowsType',
  'heterogeneousVolumesHardwareRayTracing',
] as const

/** Every setting of the fog but its switch, the lamp softening (the sampled lights read it too) and the session setting. */
const VOLUMETRIC_FOG = [
  'volumetricFogQuality',
  'volumetricFogReadFilter',
  'volumetricFogUsesHistory',
  'volumetricFogMovesSamples',
  'volumetricFogHistoryShare',
  'volumetricFogSliceSpread',
  'volumetricFogGlow',
  'volumetricFogSkipHidden',
  'volumetricFogSampleScatter',
  'volumetricFogSurfaceLift',
  'volumetricFogLiftRange',
  'volumetricFogVoxelizationSlicesPerPass',
  'volumetricFogVoxelizationShowOnlyPass',
  'volumetricFogEdgeFade',
  'volumetricFogReadJitter',
  'volumetricFogLocalShadows',
  'volumetricFogRectLightTexture',
  'volumetricFogInjectRaytracedLights',
  'localFogVolumes',
  'localFogVolumeInVolume',
  'localFogVolumeMaxVolumeDensity',
  'localFogVolumeStartDistance',
  'localFogVolumeMaxCount',
  'localFogVolumeTileSize',
  'localFogVolumeUsesDepthPyramid',
  'localFogVolumeOnTranslucent',
  'fogReadsAtmosphere',
  'fogMatchesVolume',
  'fogOrthoHeightAdjustment',
  'fogReadsSkyLight',
  'fogSeparateComposition',
  'fogScreenSpaceScattering',
  'fogScreenSpaceScatteringMaxLuminance',
  'fogScreenSpaceScatteringTemporal',
  'fogScreenSpaceScatteringTemporalWeight',
] as const

/** What is read only once the fog volume is built. */
const VOLUMETRIC_FOG_GRID = [
  'volumetricFogReadFilter',
  'volumetricFogUsesHistory',
  'volumetricFogMovesSamples',
  'volumetricFogHistoryShare',
  'volumetricFogSliceSpread',
  'volumetricFogGlow',
  'volumetricFogSkipHidden',
  'volumetricFogSampleScatter',
  'volumetricFogSurfaceLift',
  'volumetricFogLiftRange',
  'volumetricFogVoxelizationSlicesPerPass',
  'volumetricFogVoxelizationShowOnlyPass',
  'volumetricFogEdgeFade',
  'volumetricFogReadJitter',
  'volumetricFogLocalShadows',
  'volumetricFogRectLightTexture',
  'volumetricFogInjectRaytracedLights',
  'localFogVolumeMaxVolumeDensity',
] as const

/** What a session opened without the local fog volumes never reads. */
const LOCAL_FOG_VOLUMES = [
  'localFogVolumes',
  'localFogVolumeInVolume',
  'localFogVolumeMaxVolumeDensity',
  'localFogVolumeStartDistance',
  'localFogVolumeMaxCount',
  'localFogVolumeTileSize',
  'localFogVolumeUsesDepthPyramid',
  'localFogVolumeOnTranslucent',
] as const

const LOCAL_FOG_DRAWN = [
  'localFogVolumeInVolume',
  'localFogVolumeMaxVolumeDensity',
  'localFogVolumeStartDistance',
  'localFogVolumeMaxCount',
  'localFogVolumeTileSize',
  'localFogVolumeUsesDepthPyramid',
  'localFogVolumeOnTranslucent',
] as const

const FOG_SEPARATE = [
  'fogScreenSpaceScattering',
  'fogScreenSpaceScatteringMaxLuminance',
  'fogScreenSpaceScatteringTemporal',
  'fogScreenSpaceScatteringTemporalWeight',
] as const

/** Every setting of the scattering but its switch and the thin model’s distance (the light reads it outside the pass). */
const SUBSURFACE_SCATTERING = [
  'subsurfaceScale',
  'subsurfaceHalfResolution',
  'subsurfaceHalfResolutionSeparable',
  'subsurfaceRecombineQuality',
  'subsurfaceFilter',
  'subsurfaceSampleSet',
  'subsurfaceCheckerboard',
  'subsurfaceCheckerboardNeighborValidation',
  'subsurfaceBurleyQuality',
  'subsurfaceBurleySamples',
  'subsurfaceBurleyProfileIdCache',
  'subsurfaceBurleyBilateralKernel',
  'subsurfaceBurleyMipsMinTileCount',
  'subsurfaceSubpixelThreshold',
  'subsurfaceSamplingChannel',
  'subsurfaceDebugPixel',
] as const

const SUBSURFACE_SCALE = [
  'subsurfaceHalfResolution',
  'subsurfaceHalfResolutionSeparable',
  'subsurfaceRecombineQuality',
  'subsurfaceFilter',
  'subsurfaceSampleSet',
  'subsurfaceCheckerboard',
  'subsurfaceCheckerboardNeighborValidation',
  'subsurfaceBurleyQuality',
  'subsurfaceBurleySamples',
  'subsurfaceBurleyProfileIdCache',
  'subsurfaceBurleyBilateralKernel',
  'subsurfaceBurleyMipsMinTileCount',
  'subsurfaceSubpixelThreshold',
  'subsurfaceSamplingChannel',
  'subsurfaceDebugPixel',
] as const

/** Every setting of the volume but its switch. */
const TRANSLUCENCY_VOLUME = [
  'translucencyVolumeDim',
  'translucencyVolumeInnerDistance',
  'translucencyVolumeOuterDistance',
  'translucencyVolumeBlur',
  'translucencyVolumeTemporal',
  'translucencyVolumeHistoryWeight',
  'translucencyVolumePositionOffsetRadius',
  'translucencyVolumeAdaptToPerspective',
  'translucencyVolumeMinFov',
  'translucencyVolumeFovSnap',
  'translucencyVolumeMarkVoxels',
  'translucencyVolumeVisualize',
  'translucencyVolumeVisualizeRadiusScale',
  'translucencyVolumeVisualizeCascadeIndex',
  'translucencyVolumeDebug',
  'translucencyVolumeDebugFreezePosition',
] as const

const OIT_SORTING = [
  'oitPassType',
  'oitMaxSampleCount',
  'oitTransmittanceThreshold',
  'oitDebug',
  'oitDebugCursorX',
  'oitDebugCursorY',
] as const

/** What a session opened without the sorted pixels never reads. */
const OIT_SESSION = [
  'oitSortedPixelsEnable',
  'oitPassType',
  'oitMaxSampleCount',
  'oitTransmittanceThreshold',
  'oitDebug',
  'oitDebugCursorX',
  'oitDebugCursorY',
] as const

const OIT_SORTED_PASS = [
  'oitMaxSampleCount',
  'oitTransmittanceThreshold',
  'oitDebug',
  'oitDebugCursorX',
  'oitDebugCursorY',
] as const

/** Every setting of the water but its switch. */
const SINGLE_LAYER_WATER = [
  'singleLayerWaterReflection',
  'singleLayerWaterReflectionDownsample',
  'singleLayerWaterReflectionCheckerboard',
  'singleLayerWaterReflectionReconstruction',
  'singleLayerWaterReflectionDenoising',
  'singleLayerWaterReflectionTemporal',
  'singleLayerWaterTiledComposite',
  'singleLayerWaterTiledSceneColorCopy',
  'singleLayerWaterWaveOps',
  'singleLayerWaterDepthPrepass',
  'singleLayerWaterOptimizedClear',
  'singleLayerWaterUnderwaterFogWhenCameraIsAboveWater',
  'singleLayerWaterUnderwaterTest',
  'singleLayerWaterUnderwaterTraceDistance',
  'singleLayerWaterUnderwaterPreciseTraceDistance',
  'singleLayerWaterVelocityOutputPass',
  'singleLayerWaterShadersSupportDistanceFieldShadow',
  'singleLayerWaterDistanceFieldShadow',
  'singleLayerWaterShadersSupportVsmFiltering',
  'singleLayerWaterVsmFiltering',
  'singleLayerWaterCloudShadow',
  'singleLayerWaterRefractionDownsample',
  'singleLayerWaterRefractionCulling',
  'singleLayerWaterRefractionDistanceCulling',
  'singleLayerWaterRefractionDistanceCullingFadeRange',
  'singleLayerWaterRefractionFresnelCulling',
  'singleLayerWaterRefractionFresnelCullingFadeRange',
  'singleLayerWaterRefractionDepthCulling',
  'singleLayerWaterRefractionDepthCullingFadeRange',
] as const

const REFRACTION_CULLING = [
  'singleLayerWaterRefractionDistanceCulling',
  'singleLayerWaterRefractionDistanceCullingFadeRange',
  'singleLayerWaterRefractionFresnelCulling',
  'singleLayerWaterRefractionFresnelCullingFadeRange',
  'singleLayerWaterRefractionDepthCulling',
  'singleLayerWaterRefractionDepthCullingFadeRange',
] as const

const WATER_TRACED_REFLECTION = [
  'singleLayerWaterReflectionDownsample',
  'singleLayerWaterReflectionCheckerboard',
  'singleLayerWaterReflectionReconstruction',
  'singleLayerWaterReflectionDenoising',
] as const

/** What the direct compute raster replaces. */
const HAIR_NOT_FORWARD = [
  'hairVisibilitySamplesPerPixel',
  'hairVisibilityMeanSamplesPerPixel',
  'hairVisibilityComputeRaster',
  'hairVisibilityCoverageMapping',
  'hairVelocityType',
  'hairVelocityThreshold',
  'hairVisibilityWriteVelocityCoverageThreshold',
  'hairRenderCustomDepth',
  'hairCustomDepthCoverageThreshold',
  'hairVisibilityNaiveRaster',
  'hairVisibilityTileCompaction',
  'hairVisibilityClassification',
  'hairVisibilityComputeRasterTileSize',
  'hairVisibilityNumClassifiers',
  'hairVisibilityComputeRasterNumRasterizersNaive',
] as const

const HAIR_COMPUTE_RASTER = [
  'hairVisibilityNaiveRaster',
  'hairVisibilityTileCompaction',
  'hairVisibilityClassification',
  'hairVisibilityComputeRasterTileSize',
  'hairVisibilityNumClassifiers',
  'hairVisibilityComputeRasterNumRasterizersNaive',
] as const

const HAIR_VOXELIZATION = [
  'hairVoxelizationAabbScale',
  'hairVoxelDensityScale',
  'hairVoxelDensityScaleShadow',
  'hairVoxelDepthBiasScaleShadow',
  'hairVoxelSteppingScale',
  'hairVoxelSteppingScaleShadow',
  'hairVoxelDensityScaleTransmittance',
  'hairVoxelDepthBiasScaleTransmittance',
  'hairVoxelSteppingScaleTransmittance',
  'hairVoxelDensityScaleAO',
  'hairVoxelDensityScaleRaytracing',
  'hairVoxelSteppingScaleRaytracing',
  'hairVoxelDepthBiasScaleEnvironment',
  'hairVoxelSteppingScaleEnvironment',
  'hairVoxelDensityScaleEnvironment',
  'hairTransmittanceSuperSampling',
  'hairTransmittanceMipTraversal',
  'hairVoxelWorldSize',
  'hairVoxelPageResolution',
  'hairVoxelPageCountPerDim',
  'hairVoxelSizeInPixel',
  'hairVoxelAdaptive',
  'hairVoxelAdaptiveCorrectionSpeed',
  'hairVoxelAdaptiveCorrectionThreshold',
  'hairVoxelGpuDriven',
  'hairVoxelGpuDrivenMinPageIndexResolution',
  'hairVoxelGpuDrivenMaxPageIndexResolution',
  'hairVoxelInvalidateEmptyPageIndex',
  'hairVoxelInjectOpaqueDepth',
  'hairVoxelInjectOpaqueBiasCount',
  'hairVoxelInjectOpaqueMarkCount',
  'hairVoxelJitter',
  'hairSkyAO',
  'hairSkyAOSampleCount',
  'hairSkyAODistanceThreshold',
  'hairEnvironmentIntegration',
  'hairSkyLightingSampleCount',
  'hairSkyLightingDistanceThreshold',
  'hairVoxelDebugTraversal',
  'hairVoxelDebugDrawVoxels',
  'hairVoxelDebugDrawPages',
  'hairVoxelDebugForcedMip',
] as const

/** The deep shadow maps, which the voxel transmittance replaces. */
const HAIR_NOT_VOXEL_FORCED = [
  'hairDeepShadowResolution',
  'hairDeepShadowMinResolution',
  'hairDeepShadowMaxFrustumAngle',
  'hairDeepShadowAabbScale',
  'hairDeepShadowKernelType',
  'hairDeepShadowKernelAperture',
  'hairDeepShadowDensityScale',
  'hairDeepShadowDepthBiasScale',
  'hairShadowRasterizationScale',
  'hairDeepShadowMaskKernelType',
  'hairDeepShadowDebugIndex',
  'hairDeepShadowDebugScale',
  'hairDeepShadowDebugMacroBounds',
  'hairDeepShadowDebugShadowBounds',
] as const

const HV_SHADOWS = [
  'heterogeneousVolumesShadowsResolution',
  'heterogeneousVolumesShadowsNearClippingDistance',
  'heterogeneousVolumesShadowsStepSize',
  'heterogeneousVolumesShadowsType',
  'heterogeneousVolumesShadowsMaxSampleCount',
  'heterogeneousVolumesShadowsAbsoluteErrorThreshold',
  'heterogeneousVolumesShadowsRelativeErrorThreshold',
  'heterogeneousVolumesShadowsUseAvsmCompression',
  'heterogeneousVolumesShadowsDebugTweak',
  'heterogeneousVolumesShadowsLightDirectional',
  'heterogeneousVolumesShadowsLightPoint',
  'heterogeneousVolumesShadowsLightSpot',
  'heterogeneousVolumesShadowsLightRect',
] as const

const HV_PRESHADING = [
  'heterogeneousVolumesPreshadingMipLevel',
  'heterogeneousVolumesPreshadingPixelFormat',
  'heterogeneousVolumesPreshadingCLOD',
  'heterogeneousVolumesHardwareRayTracing',
  'heterogeneousVolumesSparseVoxelGenerationMipBias',
  'heterogeneousVolumesSparseVoxelRefinement',
] as const

/** What only the voxel grids read. */
const HV_VOXEL_GRIDS = [
  'heterogeneousVolumesMinimumVoxelSizeInFrustum',
  'heterogeneousVolumesMinimumVoxelSizeOutsideFrustum',
  'heterogeneousVolumesOrthoGrid',
  'heterogeneousVolumesBottomLevelGridResolution',
  'heterogeneousVolumesIndirectionGrid',
  'heterogeneousVolumesIndirectionGridResolution',
  'heterogeneousVolumesTopLevelBitmask',
  'heterogeneousVolumesMajorantGrid',
  'heterogeneousVolumesMajorantGridMax',
  'heterogeneousVolumesShadowsShadingRate',
  'heterogeneousVolumesShadowsOutOfFrustumShadingRate',
  'heterogeneousVolumesShadowsJitter',
  'heterogeneousVolumesShadowsDebugTweak',
  'heterogeneousVolumesOrthoGridMaxBottomLevelMemoryInMegabytes',
  'heterogeneousVolumesBottomLevelGridHomogeneousAggregation',
  'heterogeneousVolumesBottomLevelGridHomogeneousAggregationThreshold',
  'heterogeneousVolumesDebug',
] as const

const HV_INDIRECT = [
  'heterogeneousVolumesIndirectLighting',
  'heterogeneousVolumesAmbientOcclusion',
  'heterogeneousVolumesAmbientOcclusionDownsampleFactor',
  'heterogeneousVolumesAmbientOcclusionRayCountX',
  'heterogeneousVolumesAmbientOcclusionRayCountY',
  'heterogeneousVolumesAmbientOcclusionMaxTraceDistance',
  'heterogeneousVolumesAmbientOcclusionMaxStepCount',
] as const

const HV_GI = [
  'heterogeneousVolumesIndirectLightingMode',
  'heterogeneousVolumesIndirectLighting',
  'heterogeneousVolumesAmbientOcclusion',
  'heterogeneousVolumesAmbientOcclusionDownsampleFactor',
  'heterogeneousVolumesAmbientOcclusionRayCountX',
  'heterogeneousVolumesAmbientOcclusionRayCountY',
  'heterogeneousVolumesAmbientOcclusionMaxTraceDistance',
  'heterogeneousVolumesAmbientOcclusionMaxStepCount',
] as const

const HV_AMBIENT_OCCLUSION = [
  'heterogeneousVolumesAmbientOcclusionDownsampleFactor',
  'heterogeneousVolumesAmbientOcclusionRayCountX',
  'heterogeneousVolumesAmbientOcclusionRayCountY',
  'heterogeneousVolumesAmbientOcclusionMaxTraceDistance',
  'heterogeneousVolumesAmbientOcclusionMaxStepCount',
] as const

const HV_ORTHO_GRID = [
  'heterogeneousVolumesMinimumVoxelSizeInFrustum',
  'heterogeneousVolumesMinimumVoxelSizeOutsideFrustum',
  'heterogeneousVolumesBottomLevelGridResolution',
  'heterogeneousVolumesIndirectionGrid',
  'heterogeneousVolumesIndirectionGridResolution',
  'heterogeneousVolumesTopLevelBitmask',
  'heterogeneousVolumesMajorantGrid',
  'heterogeneousVolumesMajorantGridMax',
  'heterogeneousVolumesShadowsDebugTweak',
  'heterogeneousVolumesOrthoGridMaxBottomLevelMemoryInMegabytes',
  'heterogeneousVolumesBottomLevelGridHomogeneousAggregation',
  'heterogeneousVolumesBottomLevelGridHomogeneousAggregationThreshold',
  'heterogeneousVolumesShadowsShadingRate',
  'heterogeneousVolumesShadowsOutOfFrustumShadingRate',
  'heterogeneousVolumesShadowsJitter',
] as const

/** The table's order is what a row quotes: a root comes before what hangs from it. */
export const VOLUMES_GATES: readonly Gate[] = [
  // `sdk-browser/src/hair/frame.ts`: `if (!rt.context.hairStrandsFile || !readHairStrandsSetting(rt, 'hairStrands')) {`.
  { fields: HAIR_STRANDS, when: on('hairStrands'), reason: reason('hairStrandsOn') },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingContext.ts`: `!readHeterogeneousVolumeSetting(rt, 'heterogeneousVolumes') ||`.
  {
    fields: HETEROGENEOUS_VOLUMES,
    when: on('heterogeneousVolumes'),
    reason: reason('heterogeneousVolumesOn'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingContext.ts`: `!readHeterogeneousVolumeSetting(rt, 'heterogeneousVolumesAllowed')`.
  {
    fields: HETEROGENEOUS_VOLUMES_ALLOWED,
    when: on('heterogeneousVolumesAllowed'),
    reason: reason('heterogeneousVolumesAllowedOn'),
  },
  // `sdk-browser/src/lighting/fogCompose.ts`: `if(!fogDrawn()){return vec4f(0.0,0.0,0.0,1.0);}`.
  { fields: VOLUMETRIC_FOG, when: on('fogEnabled'), reason: reason('fogEnabledOn') },
  // `sdk-browser/src/frame/render/fogSettings.ts`: `return settings.fogEnabled && settings.volumetricFogQuality !== 'off' ? medium : undefined`.
  {
    fields: VOLUMETRIC_FOG_GRID,
    when: differs('volumetricFogQuality', 'off'),
    reason: reason('volumetricFogQualityOn'),
  },
  // `sdk-browser/src/frame/render/encodeLocalFog.ts`: `if (!rt.setup.localFog || !buffer || (!volumes?.count && !rt.gpu.localFog?.plan.count)) return`.
  {
    fields: LOCAL_FOG_VOLUMES,
    when: on('localFogVolumeSupport'),
    reason: reason('localFogVolumeSupportOn'),
  },
  // `sdk-browser/src/frame/render/encodeLocalFog.ts`: `if (!volumes?.count || !settings.localFogVolumes || !settings.fogEnabled || !litImageShown(rt)) {`.
  { fields: LOCAL_FOG_DRAWN, when: on('localFogVolumes'), reason: reason('localFogVolumesOn') },
  // `sdk-browser/src/lighting/fog/gridWgsl.ts`: `if(!localFogFlagged(${LOCAL_FOG_FLAG.inVolume}u)||localFogCount()==0u){return LocalFogMedium(vec3f(0.0),0.0,vec3f(0.0));}`.
  {
    fields: ['localFogVolumeMaxVolumeDensity'],
    when: on('localFogVolumeInVolume'),
    reason: reason('localFogVolumeInVolumeOn'),
  },
  // `sdk-browser/src/lighting/fog/frame.ts`: `const usable = !!previous && settings.volumetricFogUsesHistory`.
  {
    fields: ['volumetricFogHistoryShare'],
    when: on('volumetricFogUsesHistory'),
    reason: reason('volumetricFogUsesHistoryOn'),
  },
  // `sdk-browser/src/lighting/fog/frame.ts`: `jitter ? settings.volumetricFogSampleScatter : 0,`.
  {
    fields: ['volumetricFogSampleScatter'],
    when: on('volumetricFogMovesSamples'),
    reason: reason('volumetricFogMovesSamplesOn'),
  },
  // `sdk-browser/src/lighting/fog/gridWgsl.ts`: `if(frame.tune.x>=0.0){`.
  {
    fields: ['volumetricFogLiftRange'],
    when: atLeast('volumetricFogSurfaceLift', 0),
    reason: reason('surfaceLiftPositive'),
  },
  // `sdk-browser/src/lighting/fog/separatePlan.ts`: `if (mode === 'off' || (mode === 'auto' && !scattering)) return undefined`.
  {
    fields: FOG_SEPARATE,
    when: differs('fogSeparateComposition', 'off'),
    reason: reason('separateCompositionNotOff'),
  },
  // `sdk-browser/src/lighting/fog/separatePlan.ts`: `const scattering = settings.fogScreenSpaceScattering ? fog?.screenSpaceScattering : undefined`.
  {
    fields: [
      'fogScreenSpaceScatteringMaxLuminance',
      'fogScreenSpaceScatteringTemporal',
      'fogScreenSpaceScatteringTemporalWeight',
    ],
    when: on('fogScreenSpaceScattering'),
    reason: reason('fogScreenSpaceScatteringOn'),
  },
  // `sdk-browser/src/frame/render/encodeFogSeparate.ts`: `state.temporal = separate.temporal`.
  {
    fields: ['fogScreenSpaceScatteringTemporalWeight'],
    when: on('fogScreenSpaceScatteringTemporal'),
    reason: reason('fogScreenSpaceScatteringTemporalOn'),
  },
  // `sdk-browser/src/lighting/subsurface/frame.ts`: `if (!device || !state.settings.enabled || !gpu.surfaces?.hasSubsurface) {`.
  {
    fields: SUBSURFACE_SCATTERING,
    when: on('subsurfaceScattering'),
    reason: reason('subsurfaceScatteringOn'),
  },
  // `sdk-core/src/contracts/subsurfaceScatteringOptions.ts`: `enabled: values.subsurfaceScattering && scale > 0,`.
  {
    fields: SUBSURFACE_SCALE,
    when: above('subsurfaceScale', 0),
    reason: reason('subsurfaceScaleAbove0'),
  },
  // `sdk-core/src/contracts/subsurfaceScatteringOptions.ts`: `values.subsurfaceBurleyQuality === 0 || (half && values.subsurfaceHalfResolutionSeparable),`.
  {
    fields: ['subsurfaceHalfResolutionSeparable'],
    when: on('subsurfaceHalfResolution'),
    reason: reason('subsurfaceHalfResolutionOn'),
  },
  // `sdk-core/src/contracts/subsurfaceScatteringOptions.ts`: `) => settings.checkerboard === 1`.
  {
    fields: ['subsurfaceCheckerboardNeighborValidation'],
    when: equals('subsurfaceCheckerboard', 1),
    reason: reason('checkerboard1'),
  },
  // `sdk-browser/src/lighting/subsurface/encode.ts`: `if (!shape.forceSeparable) run(p.sampled, g.sampled[history], { slot: T.sampled })`.
  {
    fields: [
      'subsurfaceBurleySamples',
      'subsurfaceBurleyBilateralKernel',
      'subsurfaceBurleyMipsMinTileCount',
    ],
    when: equals('subsurfaceBurleyQuality', 1),
    reason: reason('burleyQuality1'),
  },
  // `sdk-core/src/contracts/subsurfaceScatteringOptions.ts`: `values.subsurfaceBurleyQuality === 0 || (half && values.subsurfaceHalfResolutionSeparable),`.
  {
    fields: [
      'subsurfaceBurleySamples',
      'subsurfaceBurleyBilateralKernel',
      'subsurfaceBurleyMipsMinTileCount',
    ],
    when: not(all(on('subsurfaceHalfResolution'), on('subsurfaceHalfResolutionSeparable'))),
    reason: reason('separableForced'),
  },
  // `sdk-browser/src/lighting/subsurface/frame.ts`: `if (state.settings.debugPixel && !shape.half) {`.
  {
    fields: ['subsurfaceDebugPixel'],
    when: off('subsurfaceHalfResolution'),
    reason: reason('subsurfaceHalfResolutionOff'),
  },
  // `sdk-core/src/contracts/subsurfaceScatteringOptions.ts`: `) => accumulates || settings.recombineQuality !== 0`.
  {
    fields: ['subsurfaceRecombineQuality'],
    when: equals('temporalAntialiasing', 'off'),
    reason: reason('noTemporalAccumulation'),
  },
  // `sdk-browser/src/lighting/translucency/frame.ts`: `settings.translucencyVolume && litImageShown(rt) && !!rt.blendState.table?.volumeReaders`.
  {
    fields: TRANSLUCENCY_VOLUME,
    when: on('translucencyVolume'),
    reason: reason('translucencyVolumeOn'),
  },
  // `sdk-browser/src/lighting/translucency/gpu.ts`: `v.horizon = temporal ? historyImages(s.translucencyVolumeHistoryWeight) : 1`.
  {
    fields: ['translucencyVolumeHistoryWeight'],
    when: on('translucencyVolumeTemporal'),
    reason: reason('translucencyVolumeTemporalOn'),
  },
  // `sdk-browser/src/lighting/translucency/bounds.ts`: `if (view.perspective && s.translucencyVolumeAdaptToPerspective) {`.
  {
    fields: ['translucencyVolumeMinFov', 'translucencyVolumeFovSnap'],
    when: on('translucencyVolumeAdaptToPerspective'),
    reason: reason('translucencyVolumeAdaptToPerspectiveOn'),
  },
  // `sdk-browser/src/lighting/translucency/debugSpheres.ts`: `if (!readSetting(TRANSLUCENCY_VOLUME_RULES, rt.context, 'translucencyVolumeVisualize'))`.
  {
    fields: ['translucencyVolumeVisualizeRadiusScale', 'translucencyVolumeVisualizeCascadeIndex'],
    when: on('translucencyVolumeVisualize'),
    reason: reason('translucencyVolumeVisualizeOn'),
  },
  // `sdk-browser/src/blend/oit/oitPass.ts`: `if (!oitAsked(rt) || !rt.vis.blendPipelines?.oit || !rt.blendState.blendGpu.length) return`.
  { fields: OIT_SESSION, when: on('oitSortedPixels'), reason: reason('oitSortedPixelsOn') },
  // `sdk-browser/src/blend/oit/oitPass.ts`: `read(rt, 'oitSortedPixelsEnable') && (read(rt, 'oitPassType') & OIT_PASS_SEPARATE) !== 0`.
  {
    fields: OIT_SORTING,
    when: on('oitSortedPixelsEnable'),
    reason: reason('oitSortedPixelsEnableOn'),
  },
  // `sdk-browser/src/blend/oit/oitPass.ts`: `read(rt, 'oitSortedPixelsEnable') && (read(rt, 'oitPassType') & OIT_PASS_SEPARATE) !== 0`.
  { fields: OIT_SORTED_PASS, when: among('oitPassType', [2, 3]), reason: reason('oitPassSorted') },
  // `sdk-browser/src/blend/oit/oitDebug.ts`: `const debugging = (rt: WebgpuPagesRuntime) => read(rt, 'oitDebug') === OIT_PASS_SEPARATE`.
  {
    fields: ['oitDebugCursorX', 'oitDebugCursorY'],
    when: equals('oitDebug', 2),
    reason: reason('oitDebug2'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `rt.blendState.waterItems.length > 0 && readSingleLayerWaterSetting(rt, 'singleLayerWater')`.
  {
    fields: SINGLE_LAYER_WATER,
    when: on('singleLayerWater'),
    reason: reason('singleLayerWaterOn'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `const masked = culling && (distance > 0 || fresnel > 0 || depth > 0)`.
  {
    fields: REFRACTION_CULLING,
    when: on('singleLayerWaterRefractionCulling'),
    reason: reason('singleLayerWaterRefractionCullingOn'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `culling && distance > 0,`.
  {
    fields: ['singleLayerWaterRefractionDistanceCullingFadeRange'],
    when: above('singleLayerWaterRefractionDistanceCulling', 0),
    reason: reason('singleLayerWaterRefractionDistanceCullingAbove0'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `culling && fresnel > 0,`.
  {
    fields: ['singleLayerWaterRefractionFresnelCullingFadeRange'],
    when: above('singleLayerWaterRefractionFresnelCulling', 0),
    reason: reason('singleLayerWaterRefractionFresnelCullingAbove0'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `culling && depth > 0,`.
  {
    fields: ['singleLayerWaterRefractionDepthCullingFadeRange'],
    when: above('singleLayerWaterRefractionDepthCulling', 0),
    reason: reason('singleLayerWaterRefractionDepthCullingAbove0'),
  },
  // `sdk-browser/src/blend/water/waterFrame.ts`: `masked && targets.factor === 1,`.
  {
    fields: ['singleLayerWaterTiledSceneColorCopy'],
    when: on('singleLayerWaterRefractionCulling'),
    reason: reason('singleLayerWaterRefractionCullingOn'),
  },
  // `sdk-browser/src/blend/water/waterFrame.ts`: `return { listed, tiledCopy: listed && prepass && copiesTiled, tiledComposite: compositeTiled }`.
  {
    fields: ['singleLayerWaterTiledSceneColorCopy'],
    when: on('singleLayerWaterDepthPrepass'),
    reason: reason('singleLayerWaterDepthPrepassOn'),
  },
  // `sdk-browser/src/blend/water/waterFrame.ts`: `masked && targets.factor === 1,`.
  {
    fields: ['singleLayerWaterTiledSceneColorCopy'],
    when: equals('singleLayerWaterRefractionDownsample', 1),
    reason: reason('refractionDownsample1'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `v.singleLayerWaterShadersSupportVsmFiltering && v.singleLayerWaterVsmFiltering`.
  {
    fields: ['singleLayerWaterVsmFiltering'],
    when: on('singleLayerWaterShadersSupportVsmFiltering'),
    reason: reason('singleLayerWaterShadersSupportVsmFilteringOn'),
  },
  // `sdk-browser/src/blend/water/waterReflection.ts`: `front.temporal = screen ? (read('singleLayerWaterReflectionTemporal') as boolean) : denoising`.
  {
    fields: ['singleLayerWaterReflectionTemporal'],
    when: equals('singleLayerWaterReflection', 'screenSpace'),
    reason: reason('reflectionScreenSpace'),
  },
  // `sdk-browser/src/blend/water/waterReflection.ts`: `rt.blendState.waterItems.length > 0 && waterTraces(rt) ? waterFront(rt) : undefined`.
  {
    fields: WATER_TRACED_REFLECTION,
    when: equals('singleLayerWaterReflection', 'enabled'),
    reason: reason('reflectionEnabled'),
  },
  // `sdk-browser/src/blend/water/waterReflection.ts`: `front.block[1] = !screen && read('singleLayerWaterReflectionCheckerboard') ? 1 : side`.
  {
    fields: ['singleLayerWaterReflectionCheckerboard'],
    when: equals('singleLayerWaterReflectionDownsample', 2),
    reason: reason('reflectionDownsample2'),
  },
  // `sdk-browser/src/blend/water/waterView.ts`: `if (readSingleLayerWaterSetting(rt, 'singleLayerWaterUnderwaterTest')) {`.
  {
    fields: [
      'singleLayerWaterUnderwaterTraceDistance',
      'singleLayerWaterUnderwaterPreciseTraceDistance',
    ],
    when: on('singleLayerWaterUnderwaterTest'),
    reason: reason('singleLayerWaterUnderwaterTestOn'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `v.singleLayerWaterShadersSupportDistanceFieldShadow &&`.
  {
    fields: ['singleLayerWaterDistanceFieldShadow'],
    when: on('singleLayerWaterShadersSupportDistanceFieldShadow'),
    reason: reason('singleLayerWaterShadersSupportDistanceFieldShadowOn'),
  },
  // `sdk-browser/src/blend/water/waterPassPhases.ts`: `!(rt.lights.store.environment?.fog || (rt.gpu.localFog?.plan.count ?? 0) > 0)`.
  {
    fields: ['singleLayerWaterUnderwaterFogWhenCameraIsAboveWater'],
    when: on('fogEnabled'),
    reason: reason('fogEnabledOn'),
  },
  // `sdk-browser/src/hair/frame.ts`: `readHairStrandsSetting(rt, 'renderCurve') &&`.
  {
    fields: [
      'renderCurveSwRaster',
      'renderCurveRasterNumBinners',
      'renderCurveRasterNumRasterizers',
      'renderCurveRasterMinCoverage',
    ],
    when: on('renderCurve'),
    reason: reason('renderCurveOn'),
  },
  // `sdk-browser/src/hair/frame.ts`: `readHairStrandsSetting(rt, 'renderCurveSwRaster')`.
  {
    fields: [
      'renderCurveRasterNumBinners',
      'renderCurveRasterNumRasterizers',
      'renderCurveRasterMinCoverage',
    ],
    when: on('renderCurveSwRaster'),
    reason: reason('renderCurveSwRasterOn'),
  },
  // `sdk-browser/src/hair/visibility.ts`: `const samples = forward ? 2 : hairSampleCount(inputs.samplesPerPixel)`.
  {
    fields: HAIR_NOT_FORWARD,
    when: off('hairVisibilityComputeRasterForward'),
    reason: reason('hairVisibilityComputeRasterForwardOff'),
  },
  // `sdk-browser/src/hair/frame.ts`: `inputs.hardwareRaster = !readHairStrandsSetting(rt, 'hairVisibilityComputeRaster')`.
  {
    fields: HAIR_COMPUTE_RASTER,
    when: on('hairVisibilityComputeRaster'),
    reason: reason('hairVisibilityComputeRasterOn'),
  },
  // `sdk-browser/src/hair/visibility.ts`: `const raster = forward || hardware ? undefined : rasterPipelines(device, samples, wide, plan)`.
  {
    fields: HAIR_COMPUTE_RASTER,
    when: off('hairVisibilityComputeRasterForward'),
    reason: reason('hairVisibilityComputeRasterForwardOff'),
  },
  // `sdk-browser/src/hair/visibility.ts`: `inputs.raster ?? HAIR_RASTER_DEFAULTS,`.
  {
    fields: [
      'hairVisibilityComputeRasterNumBinners',
      'hairVisibilityComputeRasterNumRasterizers',
      'hairVisibilityComputeRasterMaxTiles',
    ],
    when: any(on('hairVisibilityComputeRaster'), on('hairVisibilityComputeRasterForward')),
    reason: reason('computeRasterOn'),
  },
  // `sdk-browser/src/hair/frame.ts`: `inputs.customDepthCoverage = readHairStrandsSetting(rt, 'hairRenderCustomDepth')`.
  {
    fields: ['hairCustomDepthCoverageThreshold'],
    when: on('hairRenderCustomDepth'),
    reason: reason('hairRenderCustomDepthOn'),
  },
  // `sdk-browser/src/hair/environment.ts`: `env.mode = sky && view.voxel.set && inputs.voxel ? sky.integration : 'sh'`.
  {
    fields: [
      'hairSkyLightingSampleCount',
      'hairSkyLightingDistanceThreshold',
      'hairVoxelDensityScaleEnvironment',
    ],
    when: among('hairEnvironmentIntegration', ['adhoc', 'uniform']),
    reason: reason('envIntegrationVoxels'),
  },
  // `sdk-browser/src/hair/frame.ts`: `inputs.voxel = readHairStrandsSetting(rt, 'hairVoxelization') ? voxelSettings(rt) : undefined`.
  { fields: HAIR_VOXELIZATION, when: on('hairVoxelization'), reason: reason('hairVoxelizationOn') },
  // `sdk-browser/src/hair/environment.ts`: `env.mode = sky && view.voxel.set && inputs.voxel ? sky.integration : 'sh'`.
  {
    fields: ['hairSkyLightingSampleCount', 'hairSkyLightingDistanceThreshold'],
    when: on('hairVoxelization'),
    reason: reason('hairVoxelizationOn'),
  },
  // `sdk-browser/src/hair/deepShadowWgsl.ts`: `if(light.kernelType==3u){count=sampleSoft(lightSpace,atlas,bias,light.layerDepths,light.kernelAperture);}`.
  {
    fields: ['hairDeepShadowKernelAperture'],
    when: equals('hairDeepShadowKernelType', 3),
    reason: reason('kernelType3'),
  },
  // `sdk-browser/src/hair/rasterPass.ts`: `classify: plan.classification ? kernel('hairClassify') : undefined,`.
  {
    fields: ['hairVisibilityNumClassifiers'],
    when: on('hairVisibilityClassification'),
    reason: reason('hairVisibilityClassificationOn'),
  },
  // `sdk-browser/src/hair/rasterModes.ts`: `? [HAIR_LIST_HARDWARE, ...(naive ? [HAIR_LIST_SOFTWARE as HairRasterList] : [])]`.
  {
    fields: ['hairVisibilityComputeRasterNumRasterizersNaive'],
    when: any(on('hairVisibilityNaiveRaster'), on('hairVisibilityClassification')),
    reason: reason('naiveRasterOn'),
  },
  // `sdk-browser/src/hair/rasterModes.ts`: `const tiles = !naive`.
  {
    fields: ['hairVisibilityTileCompaction', 'hairVisibilityComputeRasterTileSize'],
    when: off('hairVisibilityNaiveRaster'),
    reason: reason('hairVisibilityNaiveRasterOff'),
  },
  // `sdk-browser/src/hair/voxelPass.ts`: `const adaptiveOnGpu = (settings: HairVoxelSettings) => settings.adaptive && settings.gpuDriven`.
  {
    fields: [
      'hairVoxelAdaptive',
      'hairVoxelAdaptiveCorrectionSpeed',
      'hairVoxelAdaptiveCorrectionThreshold',
      'hairVoxelGpuDrivenMinPageIndexResolution',
    ],
    when: on('hairVoxelGpuDriven'),
    reason: reason('hairVoxelGpuDrivenOn'),
  },
  // `sdk-browser/src/hair/voxelPass.ts`: `if (adaptiveOnGpu(frame.settings)) {`.
  {
    fields: ['hairVoxelAdaptiveCorrectionSpeed', 'hairVoxelAdaptiveCorrectionThreshold'],
    when: on('hairVoxelAdaptive'),
    reason: reason('hairVoxelAdaptiveOn'),
  },
  // `sdk-browser/src/hair/voxelPass.ts`: `const inject = settings.injectOpaqueDepth ? get('inject') : undefined`.
  {
    fields: ['hairVoxelInjectOpaqueBiasCount', 'hairVoxelInjectOpaqueMarkCount'],
    when: on('hairVoxelInjectOpaqueDepth'),
    reason: reason('hairVoxelInjectOpaqueDepthOn'),
  },
  // `sdk-browser/src/hair/skyAoPass.ts`: `readHairStrandsSetting(rt, 'hairSkyAO') && !!rt.gpu.hair?.visible && !!rt.gpu.hair.voxel.set`.
  {
    fields: ['hairSkyAOSampleCount', 'hairSkyAODistanceThreshold', 'hairVoxelDensityScaleAO'],
    when: on('hairSkyAO'),
    reason: reason('hairSkyAOOn'),
  },
  // `sdk-browser/src/hair/frame.ts`: `!readHairStrandsSetting(rt, 'hairCastShadowWhenOutOfView') ||`.
  {
    fields: ['hairOutOfViewShadowDistance', 'hairCastShadowWhenOutOfViewDebug'],
    when: on('hairCastShadowWhenOutOfView'),
    reason: reason('hairCastShadowWhenOutOfViewOn'),
  },
  // `sdk-browser/src/hair/frame.ts`: `readShadowSetting(rt, 'shadowQuality') <= 0`.
  {
    fields: [
      'hairCastShadowWhenOutOfView',
      'hairOutOfViewShadowDistance',
      'hairCastShadowWhenOutOfViewDebug',
    ],
    when: above('shadowQuality', 0),
    reason: reason('shadowQualityAbove0'),
  },
  // `sdk-browser/src/lighting/skyLightTraced/skyLightTracedGate.ts`: `!settings.rayTracedSkyLightHairVoxel ||`.
  {
    fields: ['hairVoxelDensityScaleRaytracing', 'hairVoxelSteppingScaleRaytracing'],
    when: on('rayTracedSkyLightHairVoxel'),
    reason: reason('rayTracedSkyLightHairVoxelOn'),
  },
  // `sdk-browser/src/hair/frame.ts`: `if (readHairStrandsSetting(rt, 'hairVoxelForceTransmittanceAndShadow')) return undefined`.
  {
    fields: HAIR_NOT_VOXEL_FORCED,
    when: off('hairVoxelForceTransmittanceAndShadow'),
    reason: reason('hairVoxelForceTransmittanceAndShadowOff'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingShadows.ts`: `placed && settings('heterogeneousVolumesShadows')`.
  {
    fields: HV_SHADOWS,
    when: on('heterogeneousVolumesShadows'),
    reason: reason('heterogeneousVolumesShadowsOn'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingVolume.ts`: `if (settings('heterogeneousVolumesPreshading')) bakeVolume(c, item, binds, resources, lod)`.
  {
    fields: HV_PRESHADING,
    when: on('heterogeneousVolumesPreshading'),
    reason: reason('heterogeneousVolumesPreshadingOn'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingBoxes.ts`: `const refine = !!settings('heterogeneousVolumesSparseVoxelRefinement')`.
  {
    fields: [
      'heterogeneousVolumesSparseVoxelGenerationMipBias',
      'heterogeneousVolumesSparseVoxelRefinement',
    ],
    when: on('heterogeneousVolumesHardwareRayTracing'),
    reason: reason('heterogeneousVolumesHardwareRayTracingOn'),
  },
  // `sdk-core/src/contracts/heterogeneousVolumeOptions.ts`: `gatedFlag('heterogeneousVolumesHardwareRayTracing', false, 'rayTracingEnable'),`.
  {
    fields: ['heterogeneousVolumesHardwareRayTracing'],
    when: RAY_TRACING_ON,
    reason: reason('rayTracingEnableOn'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/voxelGridSettings.ts`: `settings('heterogeneousVolumesShadowsPipeline') === 1`.
  {
    fields: HV_VOXEL_GRIDS,
    when: equals('heterogeneousVolumesShadowsPipeline', 1),
    reason: reason('shadowsPipeline1'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingShadows.ts`: `const listed = adaptive || settings('heterogeneousVolumesShadowsPipeline') === 1`.
  {
    fields: [
      'heterogeneousVolumesShadowsMaxSampleCount',
      'heterogeneousVolumesShadowsAbsoluteErrorThreshold',
      'heterogeneousVolumesShadowsRelativeErrorThreshold',
      'heterogeneousVolumesShadowsUseAvsmCompression',
    ],
    when: any(
      equals('heterogeneousVolumesShadowsType', 0),
      equals('heterogeneousVolumesShadowsPipeline', 1),
    ),
    reason: reason('shadowsTypeAdaptive'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingAmbient.ts`: `!!settings('heterogeneousVolumesAmbientOcclusion') && indirectMode !== 0`.
  {
    fields: HV_INDIRECT,
    when: above('heterogeneousVolumesIndirectLightingMode', 0),
    reason: reason('indirectMode'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingContext.ts`: `const indirectMode = !giView`.
  { fields: HV_GI, when: on('translucencyGi'), reason: reason('translucencyGiOn') },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingContext.ts`: `const fogMode = scalability < 3 ? 2 : settings('heterogeneousVolumesFogInscattering')`.
  {
    fields: [
      'heterogeneousVolumesFogInscattering',
      'heterogeneousVolumesIndirectLightingMode',
      'heterogeneousVolumesVelocity',
    ],
    when: equals('heterogeneousVolumesScalability', 3),
    reason: reason('scalability3'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingAmbient.ts`: `if (!c.pipeline || c.holdout || !ambientOcclusionOn(settings, c.indirectMode)) {`.
  {
    fields: HV_AMBIENT_OCCLUSION,
    when: on('heterogeneousVolumesAmbientOcclusion'),
    reason: reason('heterogeneousVolumesAmbientOcclusionOn'),
  },
  // `sdk-browser/src/frame/render/surfaceLighting.ts`: `!!readHeterogeneousVolumeSetting(rt, 'heterogeneousVolumesTranslucency') &&`.
  {
    fields: ['heterogeneousVolumesComposition'],
    when: on('heterogeneousVolumesTranslucency'),
    reason: reason('heterogeneousVolumesTranslucencyOn'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingCompose.ts`: `while (iterate && step > 1) {`.
  {
    fields: [
      'heterogeneousVolumesUpsample',
      'heterogeneousVolumesFilter',
      'heterogeneousVolumesFilterWidth',
    ],
    when: above('heterogeneousVolumesDownsampleFactor', 1),
    reason: reason('downsampleAbove1'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingCompose.ts`: `const iterate = settings('heterogeneousVolumesUpsample') !== 0`.
  {
    fields: ['heterogeneousVolumesFilter', 'heterogeneousVolumesFilterWidth'],
    when: above('heterogeneousVolumesUpsample', 0),
    reason: reason('upsampleNot0'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingKernelsWgsl.ts`: `if(mode==1u){`.
  {
    fields: ['heterogeneousVolumesFilterWidth'],
    when: equals('heterogeneousVolumesFilter', 1),
    reason: reason('filter1'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/voxelGridShadows.ts`: `c.settings('heterogeneousVolumesOrthoGrid') && SHADOW_GRID_BUILD.orthoGrid`.
  {
    fields: HV_ORTHO_GRID,
    when: on('heterogeneousVolumesOrthoGrid'),
    reason: reason('heterogeneousVolumesOrthoGridOn'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/voxelGridSettings.ts`: `homogeneousThreshold: settings('heterogeneousVolumesBottomLevelGridHomogeneousAggregation')`.
  {
    fields: ['heterogeneousVolumesBottomLevelGridHomogeneousAggregationThreshold'],
    when: on('heterogeneousVolumesBottomLevelGridHomogeneousAggregation'),
    reason: reason('heterogeneousVolumesBottomLevelGridHomogeneousAggregationOn'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/voxelGrid/orthoGridBuild.ts`: `if (settings.majorantGrid)`.
  {
    fields: ['heterogeneousVolumesMajorantGridMax'],
    when: on('heterogeneousVolumesMajorantGrid'),
    reason: reason('heterogeneousVolumesMajorantGridOn'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/voxelGrid/gridPlan.ts`: `s.bottomLevelGridResolution * (s.indirectionGrid ? s.indirectionGridResolution : 1)`.
  {
    fields: ['heterogeneousVolumesIndirectionGridResolution'],
    when: on('heterogeneousVolumesIndirectionGrid'),
    reason: reason('heterogeneousVolumesIndirectionGridOn'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/volumeLod.ts`: `if (!c.enabled) return NO_LOD`.
  {
    fields: ['heterogeneousVolumesCLODBias'],
    when: on('heterogeneousVolumesCLOD'),
    reason: reason('heterogeneousVolumesCLODOn'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingVolume.ts`: `if (mode !== 0 && !holds) {`.
  {
    fields: ['heterogeneousVolumesLightingCacheDownsampleFactor'],
    when: any(
      above('heterogeneousVolumesLightingCache', 0),
      all(on('heterogeneousVolumesPreshading'), equals('heterogeneousVolumesPreshadingCLOD', 2)),
    ),
    reason: reason('lightingCacheOn'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingWgsl.ts`: `if(fogMode==2u){`.
  {
    fields: ['heterogeneousVolumesHeightFog', 'heterogeneousVolumesVolumetricFog'],
    when: above('heterogeneousVolumesFogInscattering', 0),
    reason: reason('fogInscatteringNot0'),
  },
  // `sdk-browser/src/lighting/fogCompose.ts`: `if(!fogDrawn()){return over;}`.
  {
    fields: [
      'heterogeneousVolumesHeightFog',
      'heterogeneousVolumesVolumetricFog',
      'heterogeneousVolumesFogInscattering',
    ],
    when: on('fogEnabled'),
    reason: reason('fogEnabledOn'),
  },
  // `sdk-browser/src/lighting/heterogeneousVolumes/liveShadingProgram.ts`: `if(hv.boundsExtent.w>0.5){over=fogVolumeOver(over,P,eye);}`.
  {
    fields: ['heterogeneousVolumesVolumetricFog'],
    when: differs('volumetricFogQuality', 'off'),
    reason: reason('volumetricFogQualityOn'),
  },
]
