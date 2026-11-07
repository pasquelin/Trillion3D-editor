import { above, all, any, atLeast, equals, lineIs, off, on, scene, skyField } from '../conditions'
import { reasonIn, type Gate } from '../gate'
import { RAY_TRACING_ON } from './facts'

/**
 * `shadowQuality`, Rendering › Shadows, and what hangs from it: the virtual shadow maps, the rays, the
 * caches, the contact and capsule shadows, the light families that sit in the same screen. Paths are
 * under `.engine/packages/`.
 */

const reason = reasonIn('shadows')

/** Every shadow setting the quality preset cuts: the family but the ray-traced sky, the light draw range and the quality itself (`vsmGates.ts`). */
const QUALITY: readonly string[] = [
  'shadowDistanceScale',
  'shadowMultipassViews',
  'shadowGeometryLodBias',
  'shadowOcclusionCulling',
  'shadowDynamicHzb',
  'shadowOcclusionFullUpdate',
  'distanceFieldDistanceScale',
  'distanceFieldShadowing',
  'distanceFieldShadowQuality',
  'distanceFieldShadowTileSize',
  'distanceFieldShadowTwoSidedBias',
  'distanceFieldShadowObjectsPerTile',
  'distanceFieldShadowCompactTiles',
  'distanceFieldShadowSnapResolution',
  'distanceFieldShadowFullResolution',
  'distanceFieldFarTransitionScale',
  'contactShadows',
  'contactShadowOverrideLength',
  'contactShadowOverrideLengthInWorldSpace',
  'contactShadowOverrideCastingIntensity',
  'contactShadowOverrideNonCastingIntensity',
  'contactShadowMethod',
  'contactShadowBendSurfaceThickness',
  'contactShadowBendMaxLights',
  'contactShadowIntensityMode',
  'contactShadowIntensityFadeStart',
  'contactShadowIntensityFadeLength',
  'capsuleShadows',
  'capsuleDirectShadows',
  'capsuleIndirectShadows',
  'capsuleShadowsFullResolution',
  'capsuleMaxDirectOcclusionDistance',
  'capsuleMaxIndirectOcclusionDistance',
  'capsuleShadowFadeAngleFromVertical',
  'capsuleIndirectConeAngle',
  'capsuleSkyAngleScale',
  'capsuleMinSkyAngle',
  'capsuleIndirectSelfShadowingIntensity',
  'translucentObjectShadows',
  'rayTracedShadows',
  'rayTracedShadowsDirectionalLights',
  'rayTracedShadowsPointLights',
  'rayTracedShadowsSpotLights',
  'rayTracedShadowsRectLights',
  'rayTracedShadowsSamplesPerPixel',
  'rayTracedShadowsAvoidSelfIntersectionTraceDistance',
  'rayTracedShadowsTwoSidedGeometry',
  'rayTracedShadowsAcceptFirstHit',
  'rayTracedShadowsLODTransitionStart',
  'rayTracedShadowsLODTransitionEnd',
  'rayTracedShadowsDirectionalLightTraceDistance',
  'rayTracedShadowsDenoiser',
  'rayTracedShadowsDenoiserReconstructionSamples',
  'rayTracedShadowsDenoiserPreConvolution',
  'rayTracedShadowsDenoiserTemporalAccumulation',
  'rayTracedShadowsDenoiserHistoryConvolutionSamples',
  'shadowClipmapFirstLevel',
  'shadowClipmapLastLevel',
  'shadowFirstPersonClipmap',
  'shadowFirstPersonClipmapFirstLevel',
  'shadowFirstPersonClipmapLastLevel',
  'shadowFirstPersonPixelRequestBias',
  'shadowFirstPersonRequestMinLevelClamp',
  'shadowFirstPersonSelfShadow',
  'shadowFirstPersonSelfShadowLightTypes',
  'shadowFirstPersonSelfShadowDownsampleCheckerboardMode',
  'shadowFirstPersonSelfShadowMaxTraceDistance',
  'shadowFirstPersonSelfShadowMaxHzbTraceIterations',
  'shadowFirstPersonSelfShadowRelativeDepthThickness',
  'shadowFirstPersonSelfShadowMinimumHzbTraceOccupancy',
  'shadowFirstPersonSelfShadowBilateralFilterDepthThreshold',
  'shadowFirstPersonSelfShadowRawFullResolution',
  'shadowClipmapFirstCoarseLevel',
  'shadowClipmapLastCoarseLevel',
  'shadowClipmapMinCameraViewportWidth',
  'shadowOrthoEstimateClipmapLevels',
  'shadowOrthoClipmapLodBias',
  'shadowOrthoProjectViewOrigin',
  'shadowOrthoRayCastViewOrigin',
  'shadowClipmapZRangeScale',
  'shadowClipmapWpoDisableDistance',
  'shadowClipmapWpoDisableDistanceLodBias',
  'shadowClipmapWpoDisableDistanceInvalidateOnScaleChange',
  'shadowClipmapCullDynamicTightly',
  'shadowForceInvalidateDirectional',
  'shadowPrefilteredDistant',
  'shadowPrefilteredDistantHistoryBlendFactor',
  'shadowUseReceiverMaskDirectional',
  'shadowUseReceiverMaskLocal',
  'shadowMarkCoarsePagesDirectional',
  'shadowMarkCoarsePagesLocal',
  'shadowCoarsePagePixelThresholdStatic',
  'shadowCoarsePagePixelThresholdDynamicClusters',
  'shadowCoarsePagesIncludeNonClusterCasters',
  'shadowMarkPixelPagesMipModeLocal',
  'shadowPageDilationBorderSizeDirectional',
  'shadowPageDilationBorderSizeLocal',
  'shadowMarkPixelPages',
  'shadowMarkPagesUseFroxels',
  'shadowCullBackfacingPixels',
  'shadowPageMarkingPixelStrideX',
  'shadowPageMarkingPixelStrideY',
  'shadowRasterIndirectionMultiplier',
  'shadowNormalBias',
  'shadowMaxDofResolutionBias',
  'shadowScreenRayLength',
  'shadowSubsurfaceMinSourceAngle',
  'shadowOnePassProjection',
  'clusteredDeferredShading',
  'shadowForcePerLightMaskClear',
  'shadowOnePassProjectionMaxLightsPerPixel',
  'shadowAllowScreenOverflowMessages',
  'shadowCache',
  'shadowAccumulateStats',
  'shadowCacheAllocateViaLru',
  'shadowCacheWpoPrimitives',
  'shadowForceInvalidateLocal',
  'shadowForceFullPageClears',
  'shadowCacheDebugSkipDynamicPageInvalidation',
  'shadowCacheInvalidateUseHzb',
  'shadowDeferredInvalidationBudget',
  'shadowInvalidateOnLodDelta',
  'shadowCacheFramesStaticThreshold',
  'shadowCacheMaxPageAgeSinceLastRequest',
  'shadowCacheMaxLightAgeSinceLastRequest',
  'shadowDynamicResolutionMaxResolutionLodBias',
  'shadowDynamicResolutionMaxPagePoolLoadFactor',
  'shadowDynamicResolutionTimeBudgetMs',
  'shadowDynamicResolutionLoadBudget',
  'shadowDynamicResolutionPerVsmBiasHistoryWeight',
  'shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional',
  'shadowDynamicResolutionMaxComputeResolutionLodBiasLocal',
  'shadowSmrtMaxRayAngleFromLight',
  'shadowSmrtExtrapolateMaxSlopeLocal',
  'shadowSmrtExtrapolateMaxSlopeDirectional',
  'shadowSmrtTexelDitherScaleLocal',
  'shadowSmrtTexelDitherScaleDirectional',
  'shadowSmrtMaxSlopeBiasLocal',
  'shadowSmrtRayLengthScaleDirectional',
  'shadowResolutionLodBiasDirectional',
  'shadowResolutionLodBiasDirectionalMoving',
  'shadowResolutionLodBiasLocal',
  'shadowResolutionLodBiasLocalMoving',
  'shadowLightActiveFrameCount',
  'shadowDenoise',
  'shadowDenoiseIterations',
  'shadowDenoiseIterationsDirectional',
  'shadowRayCountDirectional',
  'shadowSamplesPerRayDirectional',
  'shadowRayCountLocal',
  'shadowSamplesPerRayLocal',
  'shadowMaxPhysicalPages',
  'shadowDistantLightMode',
  'shadowMaxDistantUpdatePerFrame',
  'shadowVirtualEnable',
  'shadowCsmMaxCascades',
  'shadowCsmTransitionScale',
  'shadowMaxCsmResolution',
  'shadowCsmDepthBias',
  'shadowCsmSlopeScaleDepthBias',
  'shadowCsmReceiverBias',
  'shadowPointLightDepthBias',
  'shadowPointLightSlopeScaleDepthBias',
  'shadowSpotLightDepthBias',
  'shadowSpotLightSlopeScaleDepthBias',
  'shadowMaxSlopeScaleDepthBias',
  'shadowShowClipmapStats',
  'shadowShowStats',
  'shadowVisualizeLayout',
  'shadowVisualizeCachedPagesOnly',
  'shadowVisualizeLightName',
  'shadowVisualizeOverdrawScale',
  'shadowCsmCaching',
  'shadowCsmScrollingOverlapAreaThrottle',
  'shadowMaxCsmScrollingStaticSubjects',
  'shadowCacheWholeScene',
  'shadowMaxPointCacheUpdatesPerFrame',
  'shadowMaxSpotCacheUpdatesPerFrame',
  'shadowWholeSceneCacheMb',
  'shadowCachedCastFromMovable',
  'shadowSpotLightTransitionScale',
  'shadowSpotLightReceiverBias',
  'shadowPointLightShadows',
  'shadowPointLightCubemaps',
  'shadowResolutionScaleZeroDisables',
  'shadowMaxResolution',
  'shadowFadeResolution',
  'shadowMinResolution',
  'shadowFadeExponent',
  'shadowFadeUsesResolutionScale',
  'shadowTexelsPerPixelPoint',
  'shadowTexelsPerPixelSpot',
  'shadowTexelsPerPixelRect',
]

/** The table's order is what a row quotes: a root comes before what hangs from it. */
export const SHADOWS_GATES: readonly Gate[] = [
  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmGates.ts`: `readShadowSetting(rt, 'shadowQuality') > 0`; `vsmPlan.ts`: `if (!shadowsOn(rt)) return planNoShadows(rt)`.
  { fields: QUALITY, when: above('shadowQuality', 0), reason: reason('shadowQualityAbove0') },
  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmPlan.ts`: `if (readShadowSetting(rt, 'shadowDynamicDeallocationMode') === 1) releaseEngineVsm(lights)`, read in a frame with no shadow.
  {
    fields: ['shadowDynamicDeallocationMode'],
    when: equals('shadowQuality', 0),
    reason: reason('shadowQualityZero'),
  },

  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmDense.ts`: `if (shadows.shadowVirtualEnable) return undefined`; `vsmProject.ts`: `context.classic = shadows.shadowVirtualEnable`.
  {
    fields: [
      'shadowDistanceScale',
      'shadowCsmMaxCascades',
      'shadowCsmTransitionScale',
      'shadowCsmDepthBias',
      'shadowCsmSlopeScaleDepthBias',
      'shadowCsmReceiverBias',
      'shadowPointLightDepthBias',
      'shadowPointLightSlopeScaleDepthBias',
      'shadowSpotLightDepthBias',
      'shadowSpotLightSlopeScaleDepthBias',
      'shadowMaxSlopeScaleDepthBias',
      'shadowSpotLightTransitionScale',
      'shadowSpotLightReceiverBias',
      'shadowCsmCaching',
      'shadowCsmScrollingOverlapAreaThrottle',
      'shadowMaxCsmScrollingStaticSubjects',
      'shadowCacheWholeScene',
      'shadowMaxPointCacheUpdatesPerFrame',
      'shadowMaxSpotCacheUpdatesPerFrame',
      'shadowWholeSceneCacheMb',
      'shadowCachedCastFromMovable',
      'distanceFieldShadowing',
      'distanceFieldShadowFullResolution',
      'distanceFieldFarTransitionScale',
      'distanceFieldDistanceScale',
      'translucentObjectShadows',
    ],
    when: off('shadowVirtualEnable'),
    reason: reason('shadowVirtualEnableOff'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/trace/traceWgsl.ts`: `classic ? CLASSIC_TRACE_TEXT`; `markingPass.ts`: `!shadows.shadowVirtualEnable`; `vsmProject.ts`: the mask clear is always done when classic.
  {
    fields: [
      'shadowSamplesPerRayDirectional',
      'shadowSamplesPerRayLocal',
      'shadowSmrtMaxRayAngleFromLight',
      'shadowSmrtExtrapolateMaxSlopeLocal',
      'shadowSmrtExtrapolateMaxSlopeDirectional',
      'shadowSmrtTexelDitherScaleLocal',
      'shadowSmrtTexelDitherScaleDirectional',
      'shadowSmrtMaxSlopeBiasLocal',
      'shadowSmrtRayLengthScaleDirectional',
      'shadowScreenRayLength',
      'shadowSubsurfaceMinSourceAngle',
      'shadowMarkPixelPages',
      'shadowMarkPagesUseFroxels',
      'shadowPageMarkingPixelStrideX',
      'shadowPageMarkingPixelStrideY',
      'shadowPageDilationBorderSizeDirectional',
      'shadowPageDilationBorderSizeLocal',
      'shadowFirstPersonPixelRequestBias',
      'shadowFirstPersonRequestMinLevelClamp',
      'shadowForcePerLightMaskClear',
    ],
    when: on('shadowVirtualEnable'),
    reason: reason('shadowVirtualEnableOn'),
  },

  // `sdk-browser/src/lighting/shadows/vsm/trace/traceWgsl.ts`: `if(rays==0u){`: the sun reads its map by a filter, no ray, no step.
  {
    fields: [
      'shadowSamplesPerRayDirectional',
      'shadowSmrtExtrapolateMaxSlopeDirectional',
      'shadowSmrtTexelDitherScaleDirectional',
      'shadowSmrtRayLengthScaleDirectional',
      'shadowSubsurfaceMinSourceAngle',
      'shadowDenoiseIterationsDirectional',
    ],
    when: above('shadowRayCountDirectional', 0),
    reason: reason('shadowRayCountDirectionalAbove0'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/sampledLights.ts`: `tracing && !!inputs.vsm && settings.sampledLightsShadowMethod === 'virtualShadowMap'`, one ray per sample.
  {
    fields: [
      'shadowSamplesPerRayLocal',
      'shadowSmrtMaxRayAngleFromLight',
      'shadowSmrtExtrapolateMaxSlopeLocal',
      'shadowSmrtTexelDitherScaleLocal',
      'shadowSmrtMaxSlopeBiasLocal',
    ],
    when: any(
      above('shadowRayCountLocal', 0),
      all(on('sampledLights'), equals('sampledLightsShadowMethod', 'virtualShadowMap')),
    ),
    reason: reason('shadowRayCountLocalAbove0'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmProject.ts`: `locals: passes('shadowRayCountLocal', 'shadowDenoiseIterations')`.
  {
    fields: ['shadowDenoiseIterations'],
    when: above('shadowRayCountLocal', 0),
    reason: reason('shadowRayCountLocalAbove0'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmProject.ts`: `if (!denoiseIterations.suns && !denoiseIterations.locals) releaseDenoise(device)`.
  {
    fields: ['shadowDenoise'],
    when: any(above('shadowRayCountDirectional', 0), above('shadowRayCountLocal', 0)),
    reason: reason('shadowRayCounts'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmProject.ts`: `const denoiseOn = readShadowSetting(rt, 'shadowDenoise')`, then `denoiseOn && readShadowSetting(rt, rays)`.
  {
    fields: ['shadowDenoiseIterations', 'shadowDenoiseIterationsDirectional'],
    when: on('shadowDenoise'),
    reason: reason('shadowDenoiseOn'),
  },

  // `sdk-core/src/contracts/rayTracedSkyLightOptions.ts`: `gatedFlag('rayTracedSkyLightAllowed', true, 'rayTracingEnable')`, read off with the ray tracing.
  {
    fields: ['rayTracedSkyLightAllowed'],
    when: RAY_TRACING_ON,
    reason: reason('rayTracingEnableOn'),
  },
  // `sdk-browser/src/lighting/skyLightTraced/skyLightTracedGate.ts`: `!rt.bounce.wanted &&`: the sky is never traced while the dynamic global illumination runs.
  {
    fields: [
      'rayTracedSkyLight',
      'rayTracedSkyLightAllowed',
      'rayTracedSkyLightSamplesPerPixel',
      'rayTracedSkyLightMaxRayDistance',
      'rayTracedSkyLightMaxShadowThickness',
      'rayTracedSkyLightDenoiser',
      'rayTracedSkyLightDenoiserReconstructionSamples',
      'rayTracedSkyLightDenoiserPreConvolution',
      'rayTracedSkyLightDenoiserTemporalAccumulation',
      'rayTracedSkyLightDenoiserHistoryConvolutionSamples',
      'rayTracedSkyLightDenoiserHistoryConvolutionKernelSpreadFactor',
      'rayTracedSkyLightTwoSidedGeometry',
      'rayTracedSkyLightMaterials',
      'rayTracedSkyLightDecoupleSampleGeneration',
      'rayTracedSkyLightHairVoxel',
      'rayTracedSkyLightHairOcclusionThreshold',
      'rayTracedSkyLightScreenPercentage',
    ],
    when: off('bounce'),
    reason: reason('bounceOff'),
  },
  // `sdk-browser/src/lighting/skyLightTraced/skyLightTracedGate.ts`: `if (!settings.rayTracedSkyLightAllowed) return false`.
  {
    fields: [
      'rayTracedSkyLight',
      'rayTracedSkyLightSamplesPerPixel',
      'rayTracedSkyLightMaxRayDistance',
      'rayTracedSkyLightMaxShadowThickness',
      'rayTracedSkyLightDenoiser',
      'rayTracedSkyLightDenoiserReconstructionSamples',
      'rayTracedSkyLightDenoiserPreConvolution',
      'rayTracedSkyLightDenoiserTemporalAccumulation',
      'rayTracedSkyLightDenoiserHistoryConvolutionSamples',
      'rayTracedSkyLightDenoiserHistoryConvolutionKernelSpreadFactor',
      'rayTracedSkyLightTwoSidedGeometry',
      'rayTracedSkyLightMaterials',
      'rayTracedSkyLightDecoupleSampleGeneration',
      'rayTracedSkyLightHairVoxel',
      'rayTracedSkyLightHairOcclusionThreshold',
      'rayTracedSkyLightScreenPercentage',
    ],
    when: on('rayTracedSkyLightAllowed'),
    reason: reason('rayTracedSkyLightAllowedOn'),
  },
  // `sdk-core/src/contracts/rayTracedSkyLightOptions.ts`: `(light.castRayTracedShadow === 'useProjectSetting' && view.rayTracedSkyLight)) &&`; the sky light set to 'enabled' is enough.
  {
    fields: [
      'rayTracedSkyLightSamplesPerPixel',
      'rayTracedSkyLightMaxRayDistance',
      'rayTracedSkyLightMaxShadowThickness',
      'rayTracedSkyLightDenoiser',
      'rayTracedSkyLightDenoiserReconstructionSamples',
      'rayTracedSkyLightDenoiserPreConvolution',
      'rayTracedSkyLightDenoiserTemporalAccumulation',
      'rayTracedSkyLightDenoiserHistoryConvolutionSamples',
      'rayTracedSkyLightDenoiserHistoryConvolutionKernelSpreadFactor',
      'rayTracedSkyLightTwoSidedGeometry',
      'rayTracedSkyLightMaterials',
      'rayTracedSkyLightDecoupleSampleGeneration',
      'rayTracedSkyLightHairVoxel',
      'rayTracedSkyLightHairOcclusionThreshold',
      'rayTracedSkyLightScreenPercentage',
    ],
    when: any(
      on('rayTracedSkyLight'),
      skyField('skyLight', 'castRayTracedShadow', { equals: 'enabled' }),
    ),
    reason: reason('rayTracedSkyLightOn'),
  },
  // `sdk-browser/src/lighting/skyLightTraced/skyLightTracedDenoise.ts`: `if (!settings.rayTracedSkyLightDenoiser) {`.
  {
    fields: [
      'rayTracedSkyLightDenoiserReconstructionSamples',
      'rayTracedSkyLightDenoiserPreConvolution',
      'rayTracedSkyLightDenoiserTemporalAccumulation',
      'rayTracedSkyLightDenoiserHistoryConvolutionSamples',
      'rayTracedSkyLightDenoiserHistoryConvolutionKernelSpreadFactor',
      'rayTracedSkyLightScreenPercentage',
    ],
    when: on('rayTracedSkyLightDenoiser'),
    reason: reason('rayTracedSkyLightDenoiserOn'),
  },
  // `sdk-browser/src/lighting/skyLightTraced/skyLightTracedGate.ts`: `!settings.rayTracedSkyLightHairVoxel ||`.
  {
    fields: ['rayTracedSkyLightHairOcclusionThreshold'],
    when: on('rayTracedSkyLightHairVoxel'),
    reason: reason('rayTracedSkyLightHairVoxelOn'),
  },
  // `sdk-browser/src/lighting/shadows/rayTraced/rayTracedLights.ts`: `if (!settings.rayTracedShadowsDenoiser) return false`.
  {
    fields: [
      'rayTracedShadowsDenoiserReconstructionSamples',
      'rayTracedShadowsDenoiserPreConvolution',
      'rayTracedShadowsDenoiserTemporalAccumulation',
      'rayTracedShadowsDenoiserHistoryConvolutionSamples',
    ],
    when: on('rayTracedShadowsDenoiser'),
    reason: reason('rayTracedShadowsDenoiserOn'),
  },

  // `sdk-browser/src/lighting/surfaceCache/lighting/surfaceLighting.ts`: `settings.surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs &&`; `fieldShadow.ts`: `!shadows.shadowVirtualEnable &&`, `shadows.distanceFieldShadowQuality > 0 &&`.
  {
    fields: [
      'distanceFieldShadowTileSize',
      'distanceFieldShadowTwoSidedBias',
      'distanceFieldShadowObjectsPerTile',
      'distanceFieldShadowCompactTiles',
      'distanceFieldShadowSnapResolution',
    ],
    when: any(
      on('surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs'),
      all(
        off('shadowVirtualEnable'),
        on('distanceFieldShadowing'),
        above('distanceFieldShadowQuality', 0),
      ),
    ),
    reason: reason('meshSdfShadows'),
  },
  // Same two callers as above; the quality is the field the condition reads, so it waits on the other two.
  {
    fields: ['distanceFieldShadowQuality'],
    when: any(
      on('surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs'),
      all(off('shadowVirtualEnable'), on('distanceFieldShadowing')),
    ),
    reason: reason('meshSdfShadows'),
  },
  // `sdk-browser/src/lighting/shadows/classic/fieldShadow/fieldShadow.ts`: `shadows.distanceFieldShadowing &&`.
  {
    fields: [
      'distanceFieldShadowFullResolution',
      'distanceFieldFarTransitionScale',
      'distanceFieldDistanceScale',
    ],
    when: on('distanceFieldShadowing'),
    reason: reason('distanceFieldShadowingOn'),
  },
  // `sdk-browser/src/lighting/shadows/classic/fieldShadow/fieldShadow.ts`: `shadows.distanceFieldShadowQuality > 0 &&`.
  {
    fields: [
      'distanceFieldShadowFullResolution',
      'distanceFieldFarTransitionScale',
      'distanceFieldDistanceScale',
    ],
    when: above('distanceFieldShadowQuality', 0),
    reason: reason('distanceFieldShadowQualityAbove0'),
  },

  // `sdk-browser/src/lighting/shadows/firstPerson/selfShadow.ts`: `shadows.shadowFirstPersonSelfShadow &&`.
  {
    fields: [
      'shadowFirstPersonSelfShadowLightTypes',
      'shadowFirstPersonSelfShadowDownsampleCheckerboardMode',
      'shadowFirstPersonSelfShadowMaxTraceDistance',
      'shadowFirstPersonSelfShadowMaxHzbTraceIterations',
      'shadowFirstPersonSelfShadowRelativeDepthThickness',
      'shadowFirstPersonSelfShadowMinimumHzbTraceOccupancy',
      'shadowFirstPersonSelfShadowBilateralFilterDepthThreshold',
      'shadowFirstPersonSelfShadowRawFullResolution',
    ],
    when: on('shadowFirstPersonSelfShadow'),
    reason: reason('shadowFirstPersonSelfShadowOn'),
  },
  // `sdk-browser/src/lighting/shadows/firstPerson/selfShadowKit.ts`: `if (raw) run(trace, fullGroups, count)`: at full resolution neither the reduction nor the filter runs.
  {
    fields: [
      'shadowFirstPersonSelfShadowDownsampleCheckerboardMode',
      'shadowFirstPersonSelfShadowBilateralFilterDepthThreshold',
    ],
    when: off('shadowFirstPersonSelfShadowRawFullResolution'),
    reason: reason('shadowFirstPersonSelfShadowRawFullResolutionOff'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmFarShadow.ts`: `shadows.shadowFirstPersonClipmap && rt.lights.mobility.worldSpace > 0`.
  {
    fields: ['shadowFirstPersonClipmapFirstLevel', 'shadowFirstPersonClipmapLastLevel'],
    when: on('shadowFirstPersonClipmap'),
    reason: reason('shadowFirstPersonClipmapOn'),
  },

  // `sdk-browser/src/lighting/shadows/vsm/frameUploads.ts`: `filterable.active ||= (map.projectionData.flags & VSM_MAP_PREFILTERED_DISTANT) !== 0`.
  {
    fields: ['shadowPrefilteredDistantHistoryBlendFactor'],
    when: on('shadowPrefilteredDistant'),
    reason: reason('shadowPrefilteredDistantOn'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/mapSettings.ts`: `if (shadows.shadowPrefilteredDistant) {` then `config.forceInvalidate = true`, `config.cullTightly = true`.
  {
    fields: ['shadowForceInvalidateDirectional', 'shadowClipmapCullDynamicTightly'],
    when: off('shadowPrefilteredDistant'),
    reason: reason('shadowPrefilteredDistantOff'),
  },

  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmLightMaps.ts`: `readShadowSetting(rt, 'shadowCache') &&`; `pageManagementEncode.ts`: `res.prevFrameKept = res.layout.cacheEnabled`.
  {
    fields: [
      'shadowCacheAllocateViaLru',
      'shadowCacheMaxPageAgeSinceLastRequest',
      'shadowCacheDebugSkipDynamicPageInvalidation',
      'shadowForceFullPageClears',
      'shadowCacheInvalidateUseHzb',
      'shadowForceInvalidateLocal',
      'shadowMaxDistantUpdatePerFrame',
      'shadowDynamicHzb',
      'shadowDeferredInvalidationBudget',
    ],
    when: on('shadowCache'),
    reason: reason('shadowCacheOn'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmLightMaps.ts`: `(readShadowSetting(rt, 'shadowVirtualEnable') || readShadowSetting(rt, 'shadowCacheWholeScene'))`: the classic maps keep their depths only with the static cache.
  {
    fields: [
      'shadowCacheAllocateViaLru',
      'shadowCacheMaxPageAgeSinceLastRequest',
      'shadowCacheDebugSkipDynamicPageInvalidation',
      'shadowForceFullPageClears',
      'shadowCacheInvalidateUseHzb',
      'shadowForceInvalidateLocal',
      'shadowMaxDistantUpdatePerFrame',
      'shadowDynamicHzb',
      'shadowDeferredInvalidationBudget',
    ],
    when: any(on('shadowVirtualEnable'), on('shadowCacheWholeScene')),
    reason: reason('shadowCacheWholeSceneOn'),
  },
  // `sdk-browser/src/lighting/shadows/classic/atlas/atlasPlan.ts`: `const fits = cached ? Math.floor(Math.sqrt(bytes / (4 * layers))) : maxTextureSide`.
  {
    fields: ['shadowWholeSceneCacheMb'],
    when: on('shadowCacheWholeScene'),
    reason: reason('shadowCacheWholeSceneOn'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/layout.ts`: `occlusion && cacheEnabled && !!dynamicHzb`; `resources.ts`: `occlusion: layout.occlusion ? createOcclusion(...) : undefined`.
  {
    fields: ['shadowDynamicHzb', 'shadowOcclusionFullUpdate', 'shadowCacheInvalidateUseHzb'],
    when: on('shadowOcclusionCulling'),
    reason: reason('shadowOcclusionCullingOn'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/render/renderCullWgsl.ts`: `let lodBehind=vsm.lodDeltaInvalidates!=0u&&lod==VSM_RENDER_LOD_BEHIND;`: only this way sets the mark the budget spends.
  {
    fields: ['shadowDeferredInvalidationBudget'],
    when: on('shadowInvalidateOnLodDelta'),
    reason: reason('shadowInvalidateOnLodDeltaOn'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/distantLights.ts`: `mode === 2 || (mode === 1 && finestMip === VSM_MIPS - 1)`: at 0 no light is distant.
  {
    fields: ['shadowMaxDistantUpdatePerFrame'],
    when: above('shadowDistantLightMode', 0),
    reason: reason('shadowDistantLightModeAbove0'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmCascadeCache.ts`: `if (!shadows.shadowCsmCaching) continue`.
  {
    fields: ['shadowCsmScrollingOverlapAreaThrottle', 'shadowMaxCsmScrollingStaticSubjects'],
    when: on('shadowCsmCaching'),
    reason: reason('shadowCsmCachingOn'),
  },

  // `sdk-browser/src/lighting/shadows/vsm/throttle.ts`: `shadows.shadowDynamicResolutionTimeBudgetMs > 0 || shadows.shadowDynamicResolutionLoadBudget > 0`.
  {
    fields: [
      'shadowDynamicResolutionPerVsmBiasHistoryWeight',
      'shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional',
      'shadowDynamicResolutionMaxComputeResolutionLodBiasLocal',
    ],
    when: any(
      above('shadowDynamicResolutionTimeBudgetMs', 0),
      above('shadowDynamicResolutionLoadBudget', 0),
    ),
    reason: reason('shadowBudgets'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/cacheManager.ts`: `if (load > 0) {`; `throttle.ts`: `const limit = shadows.shadowDynamicResolutionMaxResolutionLodBias`, under a budget as well.
  {
    fields: ['shadowDynamicResolutionMaxResolutionLodBias'],
    when: any(
      above('shadowDynamicResolutionMaxPagePoolLoadFactor', 0),
      above('shadowDynamicResolutionTimeBudgetMs', 0),
      above('shadowDynamicResolutionLoadBudget', 0),
    ),
    reason: reason('shadowLoadFactorOrBudgets'),
  },

  // `sdk-core/src/scene/light/contactShadowView.ts`: `if (!view.contactShadows) return false`.
  {
    fields: [
      'contactShadowOverrideLength',
      'contactShadowOverrideLengthInWorldSpace',
      'contactShadowOverrideCastingIntensity',
      'contactShadowOverrideNonCastingIntensity',
      'contactShadowMethod',
      'contactShadowBendSurfaceThickness',
      'contactShadowBendMaxLights',
      'contactShadowIntensityMode',
      'contactShadowIntensityFadeStart',
      'contactShadowIntensityFadeLength',
    ],
    when: on('contactShadows'),
    reason: reason('contactShadowsOn'),
  },
  // `sdk-browser/src/frame/render/encodeBendContact.ts`: `contactView.contactShadowMethod !== 1 ||`.
  {
    fields: [
      'contactShadowBendSurfaceThickness',
      'contactShadowBendMaxLights',
      'contactShadowIntensityMode',
      'contactShadowIntensityFadeStart',
      'contactShadowIntensityFadeLength',
    ],
    when: equals('contactShadowMethod', 1),
    reason: reason('contactShadowMethodIs1'),
  },
  // `sdk-browser/src/lighting/contactShadow/bendWgsl.ts`: `}else if(INTENSITY_MODE==1u){`.
  {
    fields: ['contactShadowIntensityFadeStart', 'contactShadowIntensityFadeLength'],
    when: equals('contactShadowIntensityMode', 1),
    reason: reason('contactShadowIntensityModeIs1'),
  },
  // `sdk-core/src/scene/light/contactShadowView.ts`: `const metres = overridden`.
  {
    fields: ['contactShadowOverrideLengthInWorldSpace'],
    when: atLeast('contactShadowOverrideLength', 0),
    reason: reason('contactShadowOverrideLengthAtLeast0'),
  },

  // `sdk-core/src/contracts/capsuleShadowOptions.ts`: `) => settings.capsuleShadows && settings.capsuleDirectShadows`.
  {
    fields: [
      'capsuleDirectShadows',
      'capsuleIndirectShadows',
      'capsuleShadowsFullResolution',
      'capsuleMaxDirectOcclusionDistance',
      'capsuleMaxIndirectOcclusionDistance',
      'capsuleShadowFadeAngleFromVertical',
      'capsuleIndirectConeAngle',
      'capsuleSkyAngleScale',
      'capsuleMinSkyAngle',
      'capsuleIndirectSelfShadowingIntensity',
    ],
    when: on('capsuleShadows'),
    reason: reason('capsuleShadowsOn'),
  },
  // `sdk-browser/src/lighting/capsuleShadows/frame.ts`: `if (!capsuleDirectOn(settings) || data.count === 0) return false`.
  {
    fields: ['capsuleMaxDirectOcclusionDistance'],
    when: on('capsuleDirectShadows'),
    reason: reason('capsuleDirectShadowsOn'),
  },
  // `sdk-browser/src/lighting/capsuleShadows/frame.ts`: `if (!capsuleIndirectOn(settings) || (data.count === 0 && !casters) || !data.records) return false`.
  {
    fields: [
      'capsuleMaxIndirectOcclusionDistance',
      'capsuleShadowFadeAngleFromVertical',
      'capsuleIndirectConeAngle',
      'capsuleSkyAngleScale',
      'capsuleMinSkyAngle',
      'capsuleIndirectSelfShadowingIntensity',
    ],
    when: on('capsuleIndirectShadows'),
    reason: reason('capsuleIndirectShadowsOn'),
  },

  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmGates.ts`: `shadowsOnePass(rt) && readShadowSetting(rt, 'clusteredDeferredShading')`; `vsmProject.ts`: `hold.maxLights = onePass ? maxLights : 0`.
  {
    fields: ['clusteredDeferredShading', 'shadowOnePassProjectionMaxLightsPerPixel'],
    when: on('shadowOnePassProjection'),
    reason: reason('shadowOnePassProjectionOn'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmProject.ts`: `const perLightMask = onePass ? undefined : mask.perLight`.
  {
    fields: ['shadowForcePerLightMaskClear'],
    when: off('shadowOnePassProjection'),
    reason: reason('shadowOnePassProjectionOff'),
  },

  // `sdk-browser/src/lighting/shadows/vsm/markingPass.ts`: `: !shadows.shadowMarkPixelPages`, then `if (!v || marking === 'none') return`.
  {
    fields: [
      'shadowMarkPagesUseFroxels',
      'shadowPageMarkingPixelStrideX',
      'shadowPageMarkingPixelStrideY',
      'shadowPageDilationBorderSizeDirectional',
      'shadowPageDilationBorderSizeLocal',
      'shadowFirstPersonPixelRequestBias',
      'shadowFirstPersonRequestMinLevelClamp',
    ],
    when: on('shadowMarkPixelPages'),
    reason: reason('shadowMarkPixelPagesOn'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/markingPass.ts`: `if (marking === 'pixels') markFromPixels(...)`; `froxelMarkWgsl.ts`: `It culls no pixel that faces away from a light, takes no page dilation`.
  {
    fields: [
      'shadowPageMarkingPixelStrideX',
      'shadowPageMarkingPixelStrideY',
      'shadowPageDilationBorderSizeDirectional',
      'shadowPageDilationBorderSizeLocal',
    ],
    when: off('shadowMarkPagesUseFroxels'),
    reason: reason('shadowMarkPagesUseFroxelsOff'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/mapSettings.ts`: `config.coarseFrom = marks === 0 ? -1 : shadows.shadowClipmapFirstCoarseLevel`.
  {
    fields: ['shadowClipmapFirstCoarseLevel', 'shadowClipmapLastCoarseLevel'],
    when: above('shadowMarkCoarsePagesDirectional', 0),
    reason: reason('shadowMarkCoarsePagesDirectionalAbove0'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/invalidation/boxCullWgsl.ts`: `if(vsm.includeInCoarsePages==0u){return false;}`.
  {
    fields: [
      'shadowCoarsePagePixelThresholdStatic',
      'shadowCoarsePagePixelThresholdDynamicClusters',
    ],
    when: on('shadowCoarsePagesIncludeNonClusterCasters'),
    reason: reason('shadowCoarsePagesIncludeNonClusterCastersOn'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/clipmap.ts`: `level.wpoThreshold = config.wpoDisable`: off, the threshold stays 0 and never moves.
  {
    fields: [
      'shadowClipmapWpoDisableDistanceLodBias',
      'shadowClipmapWpoDisableDistanceInvalidateOnScaleChange',
    ],
    when: on('shadowClipmapWpoDisableDistance'),
    reason: reason('shadowClipmapWpoDisableDistanceOn'),
  },

  // `sdk-browser/src/lighting/shadows/vsm/localGate.ts`: `if (cube && !shadows.shadowPointLightShadows) return false`.
  {
    fields: ['shadowPointLightCubemaps', 'shadowTexelsPerPixelPoint', 'shadowTexelsPerPixelRect'],
    when: on('shadowPointLightShadows'),
    reason: reason('shadowPointLightShadowsOn'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/localGate.ts`: `if (cube && !shadows.shadowPointLightCubemaps) return false`.
  {
    fields: ['shadowTexelsPerPixelPoint', 'shadowTexelsPerPixelRect'],
    when: on('shadowPointLightCubemaps'),
    reason: reason('shadowPointLightCubemapsOn'),
  },
  // `sdk-core/src/scene/light/drawRange.ts`: `if (!(view.lightMinScreenRadius > 0)) return 0`.
  {
    fields: ['lightDrawRangeFollowsFieldOfView'],
    when: above('lightMinScreenRadius', 0),
    reason: reason('lightMinScreenRadiusAbove0'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/clipmap.ts`: `if (!isOrthographic || !config.orthoEstimateLevels) return config.firstLevel`.
  {
    fields: ['shadowOrthoClipmapLodBias'],
    when: on('shadowOrthoEstimateClipmapLevels'),
    reason: reason('shadowOrthoEstimateClipmapLevelsOn'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmViewOrigin.ts`: `if (cam.perspective !== 0 || !shadows.shadowOrthoProjectViewOrigin) return NO_TARGET`.
  {
    fields: ['shadowOrthoRayCastViewOrigin'],
    when: on('shadowOrthoProjectViewOrigin'),
    reason: reason('shadowOrthoProjectViewOriginOn'),
  },

  // `sdk-browser/src/lighting/lightShape/frame.ts`: `if (!shown || !gpu.hdrView || !gpu.depthView || !gpu.deferred) return`.
  {
    fields: [
      'visualizeLightShapeFadeDuration',
      'visualizeLightShapeMaxDelayDistance',
      'visualizeLightShapeMaxDelay',
      'visualizeLightShapeMaxOpacity',
    ],
    when: on('visualizeLightShape'),
    reason: reason('visualizeLightShapeOn'),
  },
  // `sdk-browser/src/lighting/manyLightsSampled/frame.ts`: `if (!values.sampledLights || !device || !deferred || !buffer) return`.
  {
    fields: ['sampledLightsTexturedRectLights', 'sampledSimpleLights'],
    when: on('sampledLights'),
    reason: reason('sampledLightsOn'),
  },
  // `sdk-core/src/scene/light/simpleLights.ts`: `return allowed ? held : 0`.
  {
    fields: ['hairSimpleLights', 'sampledSimpleLights'],
    when: on('allowSimpleLights'),
    reason: reason('allowSimpleLightsOn'),
  },
  // `sdk-browser/src/lighting/rectLightAtlas/manager.ts`: `else if (config.clear && config.resetOnChange && packing.copySlots.length === 0)`.
  {
    fields: ['rectLightAtlasClear'],
    when: on('rectLightAtlasResetOnChange'),
    reason: reason('rectLightAtlasResetOnChangeOn'),
  },
  // `sdk-browser/src/lighting/lightFunction/frame.ts`: `read(rt, 'lightFunctionAtlas') &&`.
  {
    fields: [
      'lightFunctionMaxLights',
      'lightFunctionDeferred',
      'lightFunctionFog',
      'lightFunctionBounce',
      'lightFunctionTranslucent',
    ],
    when: on('lightFunctionAtlas'),
    reason: reason('lightFunctionAtlasOn'),
  },
  // `sdk-browser/src/lighting/fog/sunFunction/frame.ts`: `!!frame?.active && read(rt, 'lightFunctionFog') && ...`, then `if (inAtlas) return undefined`: the fog's own texture exists only when the atlas does not hold the sun.
  {
    fields: ['lightFunctionFogSupersample'],
    when: any(off('lightFunctionFog'), off('lightFunctionAtlas')),
    reason: reason('lightFunctionFogOwnTexture'),
  },

  // `sdk-browser/src/lighting/shadows/vsm/projection/visualizePass.ts`: `const mode = diagnostic && (VIRTUAL_SHADOW_MAP_VIEWS as Record<string, number>)[diagnostic]`.
  {
    fields: [
      'shadowVisualizeLayout',
      'shadowVisualizeCachedPagesOnly',
      'shadowVisualizeLightName',
      'shadowVisualizeOverdrawScale',
    ],
    when: lineIs('debug.diagnosticView', {
      among: [
        'virtual-shadow-map-shadow-casters',
        'virtual-shadow-map-clipmap-virtual-space',
        'virtual-shadow-map-shadow-factor',
        'virtual-shadow-map-clipmap-or-mip',
        'virtual-shadow-map-virtual-page',
        'virtual-shadow-map-cached-page',
        'virtual-shadow-map-ray-count',
        'virtual-shadow-map-general-debug',
        'virtual-shadow-map-dirty-page',
        'virtual-shadow-map-gpu-invalidated-page',
        'virtual-shadow-map-merged-page',
        'virtual-shadow-map-overdraw',
      ],
    }),
    reason: reason('virtualShadowMapView'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/projection/visualizeWgsl.ts`: `let cachedOnly=vsmViz.cachedOnly!=0u;`, the `cached-page` view alone.
  {
    fields: ['shadowVisualizeCachedPagesOnly'],
    when: lineIs('debug.diagnosticView', { equals: 'virtual-shadow-map-cached-page' }),
    reason: reason('virtualShadowMapCachedView'),
  },
  // The `overdraw` view alone reads the scale (`visualizeWgsl.ts`).
  {
    fields: ['shadowVisualizeOverdrawScale'],
    when: lineIs('debug.diagnosticView', { equals: 'virtual-shadow-map-overdraw' }),
    reason: reason('virtualShadowMapOverdrawView'),
  },
  // `sdk-browser/src/lighting/rectLightAtlas/debug.ts`: `readRectLightAtlasSetting(rt, 'rectLightAtlasDebug') || rt.run.diagnostic === 'rect-light-atlas'`.
  {
    fields: ['rectLightAtlasDebugMipLevel'],
    when: any(
      on('rectLightAtlasDebug'),
      lineIs('debug.diagnosticView', { equals: 'rect-light-atlas' }),
    ),
    reason: reason('rectLightAtlasDebugOn'),
  },
  // What the scene holds (`../sceneContent.ts`), the level's document alone answering.
  // `sdk-browser/src/lighting/lightFunction/frame.ts`: `rt.lights.store.lightFunctionCount > 0 &&`. The format is read whether or not the atlas is made.
  {
    fields: [
      'lightFunctionAtlas',
      'lightFunctionSlotResolution',
      'lightFunctionAtlasSize',
      'lightFunctionMaxLights',
      'lightFunctionDeferred',
      'lightFunctionFog',
      'lightFunctionFogSupersample',
      'lightFunctionBounce',
      'lightFunctionTranslucent',
    ],
    when: scene('lightFunction'),
    reason: reason('sceneLightFunction'),
  },
  // `sdk-core/src/scene/light/drawRange.ts`: `named > 0 ? Math.max(named * view.lightMaxDrawDistanceScale, FLOAT32_MIN_NORMAL) : 0`.
  {
    fields: ['lightMaxDrawDistanceScale'],
    when: scene('lightDrawDistance'),
    reason: reason('sceneLightDrawDistance'),
  },
  // `sdk-browser/src/lighting/shadows/firstPerson/selfShadow.ts`: `firstPersonBoundsOf(rt, firstPersonBounds)[3]! > 0`.
  {
    fields: [
      'shadowFirstPersonPixelRequestBias',
      'shadowFirstPersonRequestMinLevelClamp',
      'shadowFirstPersonSelfShadow',
      'shadowFirstPersonSelfShadowLightTypes',
      'shadowFirstPersonSelfShadowDownsampleCheckerboardMode',
      'shadowFirstPersonSelfShadowMaxTraceDistance',
      'shadowFirstPersonSelfShadowMaxHzbTraceIterations',
      'shadowFirstPersonSelfShadowRelativeDepthThickness',
      'shadowFirstPersonSelfShadowMinimumHzbTraceOccupancy',
      'shadowFirstPersonSelfShadowBilateralFilterDepthThreshold',
      'shadowFirstPersonSelfShadowRawFullResolution',
    ],
    when: scene('firstPersonObject'),
    reason: reason('sceneFirstPersonObject'),
  },
  // `sdk-browser/src/lighting/shadows/vsm/frame/vsmFarShadow.ts`: `shadows.shadowFirstPersonClipmap && rt.lights.mobility.worldSpace > 0`.
  {
    fields: [
      'shadowFirstPersonClipmap',
      'shadowFirstPersonClipmapFirstLevel',
      'shadowFirstPersonClipmapLastLevel',
    ],
    when: scene('firstPersonBody'),
    reason: reason('sceneFirstPersonBody'),
  },
]
