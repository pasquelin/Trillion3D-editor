import { above, all, among, any, atLeast, differs, equals, not, off, on } from '../conditions'
import { reasonIn, type Gate } from '../gate'
import { RAY_TRACING_ON } from './facts'

/**
 * `volumes`: the fog, the sub-surface scattering, the translucency, the water, the hair strands and the density volumes, Rendering › Effects and Shadows. Paths are under `.engine/packages/`.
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
  'hairRenderMarkedDepth',
  'curveDrawing',
  'curveDrawingSoftwareRaster',
  'curveDrawingBinnerCount',
  'curveDrawingRasterizerCount',
  'curveDrawingMinCoverage',
  'hairMarkedDepthCoverageThreshold',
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
  'hairTableIncidentAngleCount',
  'hairTableRoughnessCount',
  'hairTableAbsorptionCount',
  'hairTableSampleCountScale',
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

/** Every setting of the density volumes but their switch. */
const DENSITY_VOLUMES = [
  'densityVolumesAllowed',
  'densityVolumesShadows',
  'densityVolumesTranslucency',
  'densityVolumesVelocity',
  'densityVolumesComposition',
  'densityVolumesShadowsResolution',
  'densityVolumesShadowsPrecision',
  'densityVolumesShadowsNearClippingDistance',
  'densityVolumesShadowsStepSize',
  'densityVolumesDownsampleFactor',
  'densityVolumesJitter',
  'densityVolumesMaxStepCount',
  'densityVolumesStepSize',
  'densityVolumesShadowStepSize',
  'densityVolumesMaxTraceDistance',
  'densityVolumesMaxShadowTraceDistance',
  'densityVolumesLightingCache',
  'densityVolumesLightingCacheDownsampleFactor',
  'densityVolumesDepthSort',
  'densityVolumesHeightFog',
  'densityVolumesVolumetricFog',
  'densityVolumesFogInscattering',
  'densityVolumesIndirectLightingMode',
  'densityVolumesIndirectLighting',
  'densityVolumesScalability',
  'densityVolumesUseExistenceMask',
  'densityVolumesAmbientOcclusion',
  'densityVolumesAmbientOcclusionDownsampleFactor',
  'densityVolumesAmbientOcclusionRayCountX',
  'densityVolumesAmbientOcclusionRayCountY',
  'densityVolumesAmbientOcclusionMaxTraceDistance',
  'densityVolumesAmbientOcclusionMaxStepCount',
  'densityVolumesPreshading',
  'densityVolumesPreshadingMipLevel',
  'densityVolumesPreshadingPixelFormat',
  'densityVolumesPreshadingCLOD',
  'densityVolumesCLOD',
  'densityVolumesCLODBias',
  'densityVolumesVolumeResolutionX',
  'densityVolumesVolumeResolutionY',
  'densityVolumesVolumeResolutionZ',
  'densityVolumesLightDirectional',
  'densityVolumesLightPoint',
  'densityVolumesLightSpot',
  'densityVolumesLightRect',
  'densityVolumesUpsample',
  'densityVolumesFilter',
  'densityVolumesFilterWidth',
  'densityVolumesShadowsPipeline',
  'densityVolumesOrthoGrid',
  'densityVolumesBottomLevelGridResolution',
  'densityVolumesIndirectionGrid',
  'densityVolumesIndirectionGridResolution',
  'densityVolumesMinimumVoxelSizeInFrustum',
  'densityVolumesMinimumVoxelSizeOutsideFrustum',
  'densityVolumesTopLevelBitmask',
  'densityVolumesMajorantGrid',
  'densityVolumesMajorantGridMax',
  'densityVolumesSparseVoxelGenerationMipBias',
  'densityVolumesSparseVoxelRefinement',
  'densityVolumesShadowsMaxSampleCount',
  'densityVolumesShadowsAbsoluteErrorThreshold',
  'densityVolumesShadowsRelativeErrorThreshold',
  'densityVolumesShadowsUseAdaptiveVolumeShadowCompression',
  'densityVolumesShadowsDebugTweak',
  'densityVolumesShadowsShadingRate',
  'densityVolumesShadowsOutOfFrustumShadingRate',
  'densityVolumesShadowsJitter',
  'densityVolumesOrthoGridMaxBottomLevelMemoryInMegabytes',
  'densityVolumesBottomLevelGridHomogeneousAggregation',
  'densityVolumesBottomLevelGridHomogeneousAggregationThreshold',
  'densityVolumesShadowsLightDirectional',
  'densityVolumesShadowsLightPoint',
  'densityVolumesShadowsLightSpot',
  'densityVolumesShadowsLightRect',
  'densityVolumesDebug',
  'densityVolumesShadowsType',
  'densityVolumesHardwareRayTracing',
] as const

/** The same, the profile’s switch left out. */
const DENSITY_VOLUMES_ALLOWED = [
  'densityVolumesShadows',
  'densityVolumesTranslucency',
  'densityVolumesVelocity',
  'densityVolumesComposition',
  'densityVolumesShadowsResolution',
  'densityVolumesShadowsPrecision',
  'densityVolumesShadowsNearClippingDistance',
  'densityVolumesShadowsStepSize',
  'densityVolumesDownsampleFactor',
  'densityVolumesJitter',
  'densityVolumesMaxStepCount',
  'densityVolumesStepSize',
  'densityVolumesShadowStepSize',
  'densityVolumesMaxTraceDistance',
  'densityVolumesMaxShadowTraceDistance',
  'densityVolumesLightingCache',
  'densityVolumesLightingCacheDownsampleFactor',
  'densityVolumesDepthSort',
  'densityVolumesHeightFog',
  'densityVolumesVolumetricFog',
  'densityVolumesFogInscattering',
  'densityVolumesIndirectLightingMode',
  'densityVolumesIndirectLighting',
  'densityVolumesScalability',
  'densityVolumesUseExistenceMask',
  'densityVolumesAmbientOcclusion',
  'densityVolumesAmbientOcclusionDownsampleFactor',
  'densityVolumesAmbientOcclusionRayCountX',
  'densityVolumesAmbientOcclusionRayCountY',
  'densityVolumesAmbientOcclusionMaxTraceDistance',
  'densityVolumesAmbientOcclusionMaxStepCount',
  'densityVolumesPreshading',
  'densityVolumesPreshadingMipLevel',
  'densityVolumesPreshadingPixelFormat',
  'densityVolumesPreshadingCLOD',
  'densityVolumesCLOD',
  'densityVolumesCLODBias',
  'densityVolumesVolumeResolutionX',
  'densityVolumesVolumeResolutionY',
  'densityVolumesVolumeResolutionZ',
  'densityVolumesLightDirectional',
  'densityVolumesLightPoint',
  'densityVolumesLightSpot',
  'densityVolumesLightRect',
  'densityVolumesUpsample',
  'densityVolumesFilter',
  'densityVolumesFilterWidth',
  'densityVolumesShadowsPipeline',
  'densityVolumesOrthoGrid',
  'densityVolumesBottomLevelGridResolution',
  'densityVolumesIndirectionGrid',
  'densityVolumesIndirectionGridResolution',
  'densityVolumesMinimumVoxelSizeInFrustum',
  'densityVolumesMinimumVoxelSizeOutsideFrustum',
  'densityVolumesTopLevelBitmask',
  'densityVolumesMajorantGrid',
  'densityVolumesMajorantGridMax',
  'densityVolumesSparseVoxelGenerationMipBias',
  'densityVolumesSparseVoxelRefinement',
  'densityVolumesShadowsMaxSampleCount',
  'densityVolumesShadowsAbsoluteErrorThreshold',
  'densityVolumesShadowsRelativeErrorThreshold',
  'densityVolumesShadowsUseAdaptiveVolumeShadowCompression',
  'densityVolumesShadowsDebugTweak',
  'densityVolumesShadowsShadingRate',
  'densityVolumesShadowsOutOfFrustumShadingRate',
  'densityVolumesShadowsJitter',
  'densityVolumesOrthoGridMaxBottomLevelMemoryInMegabytes',
  'densityVolumesBottomLevelGridHomogeneousAggregation',
  'densityVolumesBottomLevelGridHomogeneousAggregationThreshold',
  'densityVolumesShadowsLightDirectional',
  'densityVolumesShadowsLightPoint',
  'densityVolumesShadowsLightSpot',
  'densityVolumesShadowsLightRect',
  'densityVolumesDebug',
  'densityVolumesShadowsType',
  'densityVolumesHardwareRayTracing',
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
  'volumetricFogAreaLightTexture',
  'volumetricFogTracedLightInjection',
  'fogSpheres',
  'fogSphereInVolume',
  'fogSphereMaxVolumeDensity',
  'fogSphereStartDistance',
  'fogSphereMaxCount',
  'fogSphereTileSize',
  'fogSphereUsesDepthPyramid',
  'fogSphereOnTranslucent',
  'fogReadsAtmosphere',
  'fogMatchesVolume',
  'fogOrthoHeightAdjustment',
  'fogReadsSkyLight',
  'fogOwnComposite',
  'fogScatterInScreenSpace',
  'fogScatterInScreenSpaceMaxLuminance',
  'fogScatterInScreenSpaceTemporal',
  'fogScatterInScreenSpaceTemporalWeight',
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
  'volumetricFogAreaLightTexture',
  'volumetricFogTracedLightInjection',
  'fogSphereMaxVolumeDensity',
] as const

/** What a session opened without the fog spheres never reads. */
const FOG_SPHERES = [
  'fogSpheres',
  'fogSphereInVolume',
  'fogSphereMaxVolumeDensity',
  'fogSphereStartDistance',
  'fogSphereMaxCount',
  'fogSphereTileSize',
  'fogSphereUsesDepthPyramid',
  'fogSphereOnTranslucent',
] as const

const FOG_SPHERE_DRAWN = [
  'fogSphereInVolume',
  'fogSphereMaxVolumeDensity',
  'fogSphereStartDistance',
  'fogSphereMaxCount',
  'fogSphereTileSize',
  'fogSphereUsesDepthPyramid',
  'fogSphereOnTranslucent',
] as const

const FOG_SEPARATE = [
  'fogScatterInScreenSpace',
  'fogScatterInScreenSpaceMaxLuminance',
  'fogScatterInScreenSpaceTemporal',
  'fogScatterInScreenSpaceTemporalWeight',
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
const TRANSLUCENT_LIGHT_VOLUME = [
  'translucentLightVolumeDim',
  'translucentLightVolumeInnerDistance',
  'translucentLightVolumeOuterDistance',
  'translucentLightVolumeBlur',
  'translucentLightVolumeTemporal',
  'translucentLightVolumeHistoryWeight',
  'translucentLightVolumePositionOffsetRadius',
  'translucentLightVolumeAdaptToPerspective',
  'translucentLightVolumeMinFov',
  'translucentLightVolumeFovSnap',
  'translucentLightVolumeMarkVoxels',
  'translucentLightVolumeVisualize',
  'translucentLightVolumeVisualizeRadiusScale',
  'translucentLightVolumeVisualizeCascadeIndex',
  'translucentLightVolumeDebug',
  'translucentLightVolumeDebugFreezePosition',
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
  'sortedTranslucentPixelsEnabled',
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
const THIN_WATER = [
  'thinWaterReflection',
  'thinWaterReflectionDownsample',
  'thinWaterReflectionCheckerboard',
  'thinWaterReflectionReconstruction',
  'thinWaterReflectionDenoising',
  'thinWaterReflectionTemporal',
  'thinWaterTiledComposite',
  'thinWaterTiledSceneColorCopy',
  'thinWaterWaveOps',
  'thinWaterDepthPrepass',
  'thinWaterUnderwaterFogWhenCameraIsAboveWater',
  'thinWaterUnderwaterTest',
  'thinWaterUnderwaterTraceDistance',
  'thinWaterUnderwaterPreciseTraceDistance',
  'thinWaterVelocityOutputPass',
  'thinWaterShadersSupportFieldShadow',
  'thinWaterFieldShadow',
  'thinWaterShadersSupportPagedShadowFiltering',
  'thinWaterPagedShadowFiltering',
  'thinWaterCloudShadow',
  'thinWaterRefractionDownsample',
  'thinWaterRefractionReads',
  'thinWaterRefractionStride',
  'thinWaterRefractionCulling',
  'thinWaterRefractionDistanceCulling',
  'thinWaterRefractionDistanceCullingFadeRange',
  'thinWaterRefractionFresnelCulling',
  'thinWaterRefractionFresnelCullingFadeRange',
  'thinWaterRefractionDepthCulling',
  'thinWaterRefractionDepthCullingFadeRange',
  'thinWaterSteadyBed',
  'thinWaterCaustics',
  'thinWaterCausticsDepth',
  'thinWaterRipples',
  'thinWaterRipplesStrength',
  'thinWaterRipplesScale',
  'thinWaterRipplesSpeed',
] as const

const REFRACTION_CULLING = [
  'thinWaterRefractionDistanceCulling',
  'thinWaterRefractionDistanceCullingFadeRange',
  'thinWaterRefractionFresnelCulling',
  'thinWaterRefractionFresnelCullingFadeRange',
  'thinWaterRefractionDepthCulling',
  'thinWaterRefractionDepthCullingFadeRange',
] as const

const WATER_TRACED_REFLECTION = [
  'thinWaterReflectionDownsample',
  'thinWaterReflectionCheckerboard',
  'thinWaterReflectionReconstruction',
  'thinWaterReflectionDenoising',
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
  'hairRenderMarkedDepth',
  'hairMarkedDepthCoverageThreshold',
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

const BEER_MAP_UNIFORMS = [
  'densityVolumesShadowsResolution',
  'densityVolumesShadowsNearClippingDistance',
  'densityVolumesShadowsStepSize',
  'densityVolumesShadowsType',
  'densityVolumesShadowsMaxSampleCount',
  'densityVolumesShadowsAbsoluteErrorThreshold',
  'densityVolumesShadowsRelativeErrorThreshold',
  'densityVolumesShadowsUseAdaptiveVolumeShadowCompression',
  'densityVolumesShadowsDebugTweak',
  'densityVolumesShadowsLightDirectional',
  'densityVolumesShadowsLightPoint',
  'densityVolumesShadowsLightSpot',
  'densityVolumesShadowsLightRect',
] as const

const HV_PRESHADING = [
  'densityVolumesPreshadingMipLevel',
  'densityVolumesPreshadingPixelFormat',
  'densityVolumesPreshadingCLOD',
  'densityVolumesHardwareRayTracing',
  'densityVolumesSparseVoxelGenerationMipBias',
  'densityVolumesSparseVoxelRefinement',
] as const

/** What only the voxel grids read. */
const HV_VOXEL_GRIDS = [
  'densityVolumesMinimumVoxelSizeInFrustum',
  'densityVolumesMinimumVoxelSizeOutsideFrustum',
  'densityVolumesOrthoGrid',
  'densityVolumesBottomLevelGridResolution',
  'densityVolumesIndirectionGrid',
  'densityVolumesIndirectionGridResolution',
  'densityVolumesTopLevelBitmask',
  'densityVolumesMajorantGrid',
  'densityVolumesMajorantGridMax',
  'densityVolumesShadowsShadingRate',
  'densityVolumesShadowsOutOfFrustumShadingRate',
  'densityVolumesShadowsJitter',
  'densityVolumesShadowsDebugTweak',
  'densityVolumesOrthoGridMaxBottomLevelMemoryInMegabytes',
  'densityVolumesBottomLevelGridHomogeneousAggregation',
  'densityVolumesBottomLevelGridHomogeneousAggregationThreshold',
  'densityVolumesDebug',
] as const

const HV_INDIRECT = [
  'densityVolumesIndirectLighting',
  'densityVolumesAmbientOcclusion',
  'densityVolumesAmbientOcclusionDownsampleFactor',
  'densityVolumesAmbientOcclusionRayCountX',
  'densityVolumesAmbientOcclusionRayCountY',
  'densityVolumesAmbientOcclusionMaxTraceDistance',
  'densityVolumesAmbientOcclusionMaxStepCount',
] as const

const HV_GI = [
  'densityVolumesIndirectLightingMode',
  'densityVolumesIndirectLighting',
  'densityVolumesAmbientOcclusion',
  'densityVolumesAmbientOcclusionDownsampleFactor',
  'densityVolumesAmbientOcclusionRayCountX',
  'densityVolumesAmbientOcclusionRayCountY',
  'densityVolumesAmbientOcclusionMaxTraceDistance',
  'densityVolumesAmbientOcclusionMaxStepCount',
] as const

const HV_AMBIENT_OCCLUSION = [
  'densityVolumesAmbientOcclusionDownsampleFactor',
  'densityVolumesAmbientOcclusionRayCountX',
  'densityVolumesAmbientOcclusionRayCountY',
  'densityVolumesAmbientOcclusionMaxTraceDistance',
  'densityVolumesAmbientOcclusionMaxStepCount',
] as const

const HV_ORTHO_GRID = [
  'densityVolumesMinimumVoxelSizeInFrustum',
  'densityVolumesMinimumVoxelSizeOutsideFrustum',
  'densityVolumesBottomLevelGridResolution',
  'densityVolumesIndirectionGrid',
  'densityVolumesIndirectionGridResolution',
  'densityVolumesTopLevelBitmask',
  'densityVolumesMajorantGrid',
  'densityVolumesMajorantGridMax',
  'densityVolumesShadowsDebugTweak',
  'densityVolumesOrthoGridMaxBottomLevelMemoryInMegabytes',
  'densityVolumesBottomLevelGridHomogeneousAggregation',
  'densityVolumesBottomLevelGridHomogeneousAggregationThreshold',
  'densityVolumesShadowsShadingRate',
  'densityVolumesShadowsOutOfFrustumShadingRate',
  'densityVolumesShadowsJitter',
] as const

/** The table's order is what a row quotes: a root comes before what hangs from it. */
export const VOLUMES_GATES: readonly Gate[] = [
  // `sdk-browser/src/hair/frame.ts`: `if (!rt.context.hairStrandsFile || !readHairStrandsSetting(rt, 'hairStrands')) {`.
  { fields: HAIR_STRANDS, when: on('hairStrands'), reason: reason('hairStrandsOn') },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingContext.ts`: `!readDensityVolumeSetting(rt, 'densityVolumes') ||`.
  {
    fields: DENSITY_VOLUMES,
    when: on('densityVolumes'),
    reason: reason('densityVolumesOn'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingContext.ts`: `!readDensityVolumeSetting(rt, 'densityVolumesAllowed')`.
  {
    fields: DENSITY_VOLUMES_ALLOWED,
    when: on('densityVolumesAllowed'),
    reason: reason('densityVolumesAllowedOn'),
  },
  // `sdk-browser/src/lighting/fogCompose.ts`: `if(!fogDrawn()){return vec4f(0.0,0.0,0.0,1.0);}`.
  { fields: VOLUMETRIC_FOG, when: on('fogEnabled'), reason: reason('fogEnabledOn') },
  // `sdk-browser/src/frame/render/fogSettings.ts`: `return settings.fogEnabled && settings.volumetricFogQuality !== 'off' ? medium : undefined`.
  {
    fields: VOLUMETRIC_FOG_GRID,
    when: differs('volumetricFogQuality', 'off'),
    reason: reason('volumetricFogQualityOn'),
  },
  // `sdk-browser/src/frame/render/encodeFogSphere.ts`: `if (!rt.setup.fogSphere || !buffer || (!volumes?.count && !rt.gpu.fogSphere?.plan.count)) return`.
  {
    fields: FOG_SPHERES,
    when: on('fogSphereSupport'),
    reason: reason('fogSphereSupportOn'),
  },
  // `sdk-browser/src/frame/render/encodeFogSphere.ts`: `if (!volumes?.count || !settings.fogSpheres || !settings.fogEnabled || !litImageShown(rt)) {`.
  { fields: FOG_SPHERE_DRAWN, when: on('fogSpheres'), reason: reason('fogSpheresOn') },
  // `sdk-browser/src/lighting/fog/gridWgsl.ts`: `if(!fogSphereFlagged(${FOG_SPHERE_FLAG.inVolume}u)||fogSphereCount()==0u){return FogSphereMedium(vec3f(0.0),0.0,vec3f(0.0));}`.
  {
    fields: ['fogSphereMaxVolumeDensity'],
    when: on('fogSphereInVolume'),
    reason: reason('fogSphereInVolumeOn'),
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
    when: differs('fogOwnComposite', 'off'),
    reason: reason('separateCompositionNotOff'),
  },
  // `sdk-browser/src/lighting/fog/separatePlan.ts`: `const scattering = settings.fogScatterInScreenSpace ? fog?.screenSpaceScattering : undefined`.
  {
    fields: [
      'fogScatterInScreenSpaceMaxLuminance',
      'fogScatterInScreenSpaceTemporal',
      'fogScatterInScreenSpaceTemporalWeight',
    ],
    when: on('fogScatterInScreenSpace'),
    reason: reason('fogScatterInScreenSpaceOn'),
  },
  // `sdk-browser/src/frame/render/encodeFogSeparate.ts`: `state.temporal = separate.temporal`.
  {
    fields: ['fogScatterInScreenSpaceTemporalWeight'],
    when: on('fogScatterInScreenSpaceTemporal'),
    reason: reason('fogScatterInScreenSpaceTemporalOn'),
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
  // `sdk-browser/src/lighting/translucency/frame.ts`: `settings.translucentLightVolume && litImageShown(rt) && !!rt.blendState.table?.volumeReaders`.
  {
    fields: TRANSLUCENT_LIGHT_VOLUME,
    when: on('translucentLightVolume'),
    reason: reason('translucentLightVolumeOn'),
  },
  // `sdk-browser/src/lighting/translucency/gpu.ts`: `v.horizon = temporal ? historyImages(s.translucentLightVolumeHistoryWeight) : 1`.
  {
    fields: ['translucentLightVolumeHistoryWeight'],
    when: on('translucentLightVolumeTemporal'),
    reason: reason('translucentLightVolumeTemporalOn'),
  },
  // `sdk-browser/src/lighting/translucency/bounds.ts`: `if (view.perspective && s.translucentLightVolumeAdaptToPerspective) {`.
  {
    fields: ['translucentLightVolumeMinFov', 'translucentLightVolumeFovSnap'],
    when: on('translucentLightVolumeAdaptToPerspective'),
    reason: reason('translucentLightVolumeAdaptToPerspectiveOn'),
  },
  // `sdk-browser/src/lighting/translucency/debugSpheres.ts`: `if (!readSetting(TRANSLUCENT_LIGHT_VOLUME_RULES, rt.context, 'translucentLightVolumeVisualize'))`.
  {
    fields: [
      'translucentLightVolumeVisualizeRadiusScale',
      'translucentLightVolumeVisualizeCascadeIndex',
    ],
    when: on('translucentLightVolumeVisualize'),
    reason: reason('translucentLightVolumeVisualizeOn'),
  },
  // `sdk-browser/src/blend/oit/oitPass.ts`: `if (!oitAsked(rt) || !rt.vis.blendPipelines?.oit || !rt.blendState.blendGpu.length) return`.
  {
    fields: OIT_SESSION,
    when: on('sortedTranslucentPixels'),
    reason: reason('sortedTranslucentPixelsOn'),
  },
  // `sdk-browser/src/blend/oit/oitPass.ts`: `read(rt, 'sortedTranslucentPixelsEnabled') && (read(rt, 'oitPassType') & OIT_PASS_SPLIT) !== 0`.
  {
    fields: OIT_SORTING,
    when: on('sortedTranslucentPixelsEnabled'),
    reason: reason('sortedTranslucentPixelsEnabledOn'),
  },
  // `sdk-browser/src/blend/oit/oitPass.ts`: `read(rt, 'sortedTranslucentPixelsEnabled') && (read(rt, 'oitPassType') & OIT_PASS_SPLIT) !== 0`.
  { fields: OIT_SORTED_PASS, when: among('oitPassType', [2, 3]), reason: reason('oitPassSorted') },
  // `sdk-browser/src/blend/oit/oitDebug.ts`: `const debugging = (rt: WebgpuPagesRuntime) => read(rt, 'oitDebug') === OIT_PASS_SPLIT`.
  {
    fields: ['oitDebugCursorX', 'oitDebugCursorY'],
    when: equals('oitDebug', 2),
    reason: reason('oitDebug2'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `rt.blendState.waterItems.length > 0 && readThinWaterSetting(rt, 'thinWater')`.
  {
    fields: THIN_WATER,
    when: on('thinWater'),
    reason: reason('thinWaterOn'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `const masked = culling && (distance > 0 || fresnel > 0 || depth > 0)`.
  {
    fields: REFRACTION_CULLING,
    when: on('thinWaterRefractionCulling'),
    reason: reason('thinWaterRefractionCullingOn'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `culling && distance > 0,`.
  {
    fields: ['thinWaterRefractionDistanceCullingFadeRange'],
    when: above('thinWaterRefractionDistanceCulling', 0),
    reason: reason('thinWaterRefractionDistanceCullingAbove0'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `culling && fresnel > 0,`.
  {
    fields: ['thinWaterRefractionFresnelCullingFadeRange'],
    when: above('thinWaterRefractionFresnelCulling', 0),
    reason: reason('thinWaterRefractionFresnelCullingAbove0'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `culling && depth > 0,`.
  {
    fields: ['thinWaterRefractionDepthCullingFadeRange'],
    when: above('thinWaterRefractionDepthCulling', 0),
    reason: reason('thinWaterRefractionDepthCullingAbove0'),
  },
  // `sdk-browser/src/blend/water/waterFrame.ts`: `masked && targets.factor === 1,`.
  {
    fields: ['thinWaterTiledSceneColorCopy'],
    when: on('thinWaterRefractionCulling'),
    reason: reason('thinWaterRefractionCullingOn'),
  },
  // `sdk-browser/src/blend/water/waterFrame.ts`: `return { listed, tiledCopy: listed && prepass && copiesTiled, tiledComposite: compositeTiled }`.
  {
    fields: ['thinWaterTiledSceneColorCopy'],
    when: on('thinWaterDepthPrepass'),
    reason: reason('thinWaterDepthPrepassOn'),
  },
  // `sdk-browser/src/blend/water/waterFrame.ts`: `masked && targets.factor === 1,`.
  {
    fields: ['thinWaterTiledSceneColorCopy'],
    when: equals('thinWaterRefractionDownsample', 1),
    reason: reason('refractionDownsample1'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `v.thinWaterShadersSupportPagedShadowFiltering && v.thinWaterPagedShadowFiltering`.
  {
    fields: ['thinWaterPagedShadowFiltering'],
    when: on('thinWaterShadersSupportPagedShadowFiltering'),
    reason: reason('thinWaterShadersSupportPagedShadowFilteringOn'),
  },
  // `sdk-browser/src/blend/water/waterReflection.ts`: `front.temporal = screen ? (read('thinWaterReflectionTemporal') as boolean) : denoising`.
  {
    fields: ['thinWaterReflectionTemporal'],
    when: equals('thinWaterReflection', 'screenSpace'),
    reason: reason('reflectionScreenSpace'),
  },
  // `sdk-browser/src/blend/water/waterReflection.ts`: `rt.blendState.waterItems.length > 0 && waterTraces(rt) ? waterFront(rt) : undefined`.
  {
    fields: WATER_TRACED_REFLECTION,
    when: equals('thinWaterReflection', 'enabled'),
    reason: reason('reflectionEnabled'),
  },
  // `sdk-browser/src/blend/water/waterReflection.ts`: `front.block[1] = !screen && read('thinWaterReflectionCheckerboard') ? 1 : side`.
  {
    fields: ['thinWaterReflectionCheckerboard'],
    when: equals('thinWaterReflectionDownsample', 2),
    reason: reason('reflectionDownsample2'),
  },
  // `sdk-browser/src/modules/water/caustics/causticsLent.ts`: `!!readThinWaterSetting(rt, 'thinWaterCaustics') && waterWanted(rt) && !samplesSuns(rt)`,
  // `samplesSuns`, `sdk-browser/src/modules/sampledLights/sampledRead.ts`: `values.sampledLights && values.sampledLightsDirectional`.
  {
    fields: ['thinWaterCaustics', 'thinWaterCausticsDepth'],
    when: any(off('sampledLights'), off('sampledLightsDirectional')),
    reason: reason('sampledSunsOff'),
  },
  {
    fields: ['thinWaterCausticsDepth'],
    when: on('thinWaterCaustics'),
    reason: reason('thinWaterCausticsOn'),
  },
  // `sdk-browser/src/modules/water/ripples/ripplesLent.ts`: `!!readThinWaterSetting(rt, 'thinWaterRipples') && waterRuns(rt)`.
  {
    fields: ['thinWaterRipplesStrength', 'thinWaterRipplesScale', 'thinWaterRipplesSpeed'],
    when: on('thinWaterRipples'),
    reason: reason('thinWaterRipplesOn'),
  },
  // `sdk-browser/src/modules/water/ripples/ripples.ts`: a flat ripple has no size and no movement to show.
  {
    fields: ['thinWaterRipplesScale', 'thinWaterRipplesSpeed'],
    when: above('thinWaterRipplesStrength', 0),
    reason: reason('thinWaterRipplesStrengthAbove0'),
  },
  // `sdk-browser/src/blend/water/waterView.ts`: `if (readThinWaterSetting(rt, 'thinWaterUnderwaterTest')) {`.
  {
    fields: ['thinWaterUnderwaterTraceDistance', 'thinWaterUnderwaterPreciseTraceDistance'],
    when: on('thinWaterUnderwaterTest'),
    reason: reason('thinWaterUnderwaterTestOn'),
  },
  // `sdk-browser/src/blend/water/waterTargets.ts`: `v.thinWaterShadersSupportFieldShadow &&`.
  {
    fields: ['thinWaterFieldShadow'],
    when: on('thinWaterShadersSupportFieldShadow'),
    reason: reason('thinWaterShadersSupportFieldShadowOn'),
  },
  // `sdk-browser/src/blend/water/waterPassPhases.ts`: `!(rt.lights.store.environment?.fog || (rt.gpu.fogSphere?.plan.count ?? 0) > 0)`.
  {
    fields: ['thinWaterUnderwaterFogWhenCameraIsAboveWater'],
    when: on('fogEnabled'),
    reason: reason('fogEnabledOn'),
  },
  // `sdk-browser/src/hair/frame.ts`: `readHairStrandsSetting(rt, 'curveDrawing') &&`.
  {
    fields: [
      'curveDrawingSoftwareRaster',
      'curveDrawingBinnerCount',
      'curveDrawingRasterizerCount',
      'curveDrawingMinCoverage',
    ],
    when: on('curveDrawing'),
    reason: reason('curveDrawingOn'),
  },
  // `sdk-browser/src/hair/frame.ts`: `readHairStrandsSetting(rt, 'curveDrawingSoftwareRaster')`.
  {
    fields: ['curveDrawingBinnerCount', 'curveDrawingRasterizerCount', 'curveDrawingMinCoverage'],
    when: on('curveDrawingSoftwareRaster'),
    reason: reason('curveDrawingSoftwareRasterOn'),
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
  // `sdk-browser/src/hair/frame.ts`: `inputs.markedDepthCoverage = readHairStrandsSetting(rt, 'hairRenderMarkedDepth')`.
  {
    fields: ['hairMarkedDepthCoverageThreshold'],
    when: on('hairRenderMarkedDepth'),
    reason: reason('hairRenderMarkedDepthOn'),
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
  // `sdk-browser/src/lighting/densityVolumes/liveShadingShadows.ts`: `placed && settings('densityVolumesShadows')`.
  {
    fields: BEER_MAP_UNIFORMS,
    when: on('densityVolumesShadows'),
    reason: reason('densityVolumesShadowsOn'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingVolume.ts`: `if (settings('densityVolumesPreshading')) bakeVolume(c, item, binds, resources, lod)`.
  {
    fields: HV_PRESHADING,
    when: on('densityVolumesPreshading'),
    reason: reason('densityVolumesPreshadingOn'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingBoxes.ts`: `const refine = !!settings('densityVolumesSparseVoxelRefinement')`.
  {
    fields: ['densityVolumesSparseVoxelGenerationMipBias', 'densityVolumesSparseVoxelRefinement'],
    when: on('densityVolumesHardwareRayTracing'),
    reason: reason('densityVolumesHardwareRayTracingOn'),
  },
  // `sdk-core/src/contracts/densityVolumeOptions.ts`: `gatedFlag('densityVolumesHardwareRayTracing', false, 'rayTracingAllowed'),`.
  {
    fields: ['densityVolumesHardwareRayTracing'],
    when: RAY_TRACING_ON,
    reason: reason('rayTracingAllowedOn'),
  },
  // `sdk-browser/src/lighting/densityVolumes/voxelGridSettings.ts`: `settings('densityVolumesShadowsPipeline') === 1`.
  {
    fields: HV_VOXEL_GRIDS,
    when: equals('densityVolumesShadowsPipeline', 1),
    reason: reason('shadowsPipeline1'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingShadows.ts`: `const listed = adaptive || settings('densityVolumesShadowsPipeline') === 1`.
  {
    fields: [
      'densityVolumesShadowsMaxSampleCount',
      'densityVolumesShadowsAbsoluteErrorThreshold',
      'densityVolumesShadowsRelativeErrorThreshold',
      'densityVolumesShadowsUseAdaptiveVolumeShadowCompression',
    ],
    when: any(equals('densityVolumesShadowsType', 0), equals('densityVolumesShadowsPipeline', 1)),
    reason: reason('shadowsTypeAdaptive'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingAmbient.ts`: `!!settings('densityVolumesAmbientOcclusion') && indirectMode !== 0`.
  {
    fields: HV_INDIRECT,
    when: above('densityVolumesIndirectLightingMode', 0),
    reason: reason('indirectMode'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingContext.ts`: `const indirectMode = !giView`.
  { fields: HV_GI, when: on('translucentBounce'), reason: reason('translucentBounceOn') },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingContext.ts`: `const fogMode = scalability < 3 ? 2 : settings('densityVolumesFogInscattering')`.
  {
    fields: [
      'densityVolumesFogInscattering',
      'densityVolumesIndirectLightingMode',
      'densityVolumesVelocity',
    ],
    when: equals('densityVolumesScalability', 3),
    reason: reason('scalability3'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingAmbient.ts`: `if (!c.pipeline || c.holdout || !ambientOcclusionOn(settings, c.indirectMode)) {`.
  {
    fields: HV_AMBIENT_OCCLUSION,
    when: on('densityVolumesAmbientOcclusion'),
    reason: reason('densityVolumesAmbientOcclusionOn'),
  },
  // `sdk-browser/src/frame/render/surfaceLighting.ts`: `!!readDensityVolumeSetting(rt, 'densityVolumesTranslucency') &&`.
  {
    fields: ['densityVolumesComposition'],
    when: on('densityVolumesTranslucency'),
    reason: reason('densityVolumesTranslucencyOn'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingCompose.ts`: `while (iterate && step > 1) {`.
  {
    fields: ['densityVolumesUpsample', 'densityVolumesFilter', 'densityVolumesFilterWidth'],
    when: above('densityVolumesDownsampleFactor', 1),
    reason: reason('downsampleAbove1'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingCompose.ts`: `const iterate = settings('densityVolumesUpsample') !== 0`.
  {
    fields: ['densityVolumesFilter', 'densityVolumesFilterWidth'],
    when: above('densityVolumesUpsample', 0),
    reason: reason('upsampleNot0'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingKernelsWgsl.ts`: `if(mode==1u){`.
  {
    fields: ['densityVolumesFilterWidth'],
    when: equals('densityVolumesFilter', 1),
    reason: reason('filter1'),
  },
  // `sdk-browser/src/lighting/densityVolumes/voxelGridShadows.ts`: `c.settings('densityVolumesOrthoGrid') && SHADOW_GRID_BUILD.orthoGrid`.
  {
    fields: HV_ORTHO_GRID,
    when: on('densityVolumesOrthoGrid'),
    reason: reason('densityVolumesOrthoGridOn'),
  },
  // `sdk-browser/src/lighting/densityVolumes/voxelGridSettings.ts`: `homogeneousThreshold: settings('densityVolumesBottomLevelGridHomogeneousAggregation')`.
  {
    fields: ['densityVolumesBottomLevelGridHomogeneousAggregationThreshold'],
    when: on('densityVolumesBottomLevelGridHomogeneousAggregation'),
    reason: reason('densityVolumesBottomLevelGridHomogeneousAggregationOn'),
  },
  // `sdk-browser/src/lighting/densityVolumes/voxelGrid/orthoGridBuild.ts`: `if (settings.majorantGrid)`.
  {
    fields: ['densityVolumesMajorantGridMax'],
    when: on('densityVolumesMajorantGrid'),
    reason: reason('densityVolumesMajorantGridOn'),
  },
  // `sdk-browser/src/lighting/densityVolumes/voxelGrid/gridPlan.ts`: `s.bottomLevelGridResolution * (s.indirectionGrid ? s.indirectionGridResolution : 1)`.
  {
    fields: ['densityVolumesIndirectionGridResolution'],
    when: on('densityVolumesIndirectionGrid'),
    reason: reason('densityVolumesIndirectionGridOn'),
  },
  // `sdk-browser/src/lighting/densityVolumes/volumeLod.ts`: `if (!c.enabled) return NO_LOD`.
  {
    fields: ['densityVolumesCLODBias'],
    when: on('densityVolumesCLOD'),
    reason: reason('densityVolumesCLODOn'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingVolume.ts`: `if (mode !== 0 && !holds) {`.
  {
    fields: ['densityVolumesLightingCacheDownsampleFactor'],
    when: any(
      above('densityVolumesLightingCache', 0),
      all(on('densityVolumesPreshading'), equals('densityVolumesPreshadingCLOD', 2)),
    ),
    reason: reason('lightingCacheOn'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingWgsl.ts`: `if(fogMode==2u){`.
  {
    fields: ['densityVolumesHeightFog', 'densityVolumesVolumetricFog'],
    when: above('densityVolumesFogInscattering', 0),
    reason: reason('fogInscatteringNot0'),
  },
  // `sdk-browser/src/lighting/fogCompose.ts`: `if(!fogDrawn()){return over;}`.
  {
    fields: [
      'densityVolumesHeightFog',
      'densityVolumesVolumetricFog',
      'densityVolumesFogInscattering',
    ],
    when: on('fogEnabled'),
    reason: reason('fogEnabledOn'),
  },
  // `sdk-browser/src/lighting/densityVolumes/liveShadingProgram.ts`: `if(hv.boundsExtent.w>0.5){over=fogVolumeOver(over,P,eye);}`.
  {
    fields: ['densityVolumesVolumetricFog'],
    when: differs('volumetricFogQuality', 'off'),
    reason: reason('volumetricFogQualityOn'),
  },
]
