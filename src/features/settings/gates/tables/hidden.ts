import { gateKey } from '../gate'

/**
 * What the engine reads nowhere, or what never reaches it, by the code that proves it: not shown, as
 * what does not work is not shown. An agent can still write them (`engine.setSettings`), and the
 * engine still lists them. Each is listed in `docs/fr/ecarts-moteur.md`. Paths are under
 * `.engine/packages/`.
 */
const NEVER_READ: readonly string[] = [
  // World options `session/world/options.ts` `sessionOptions` never passes on to the session.
  'geometryPoolBytes',
  'texturePoolBytes',
  'maxTextureUploadMsPerFrame',
  'exposureCurve',
  'localExposureHighlightContrastCurve',
  'localExposureShadowContrastCurve',
  // `sessionOptions` forces it: `importedLights: false`.
  'importedLights',
  'preload',
  'stageProfile',
  'diagnosticDetail',
  'replicaCount',
  // `session/world/background.ts`: the background is `scene.background`, the level's.
  'clearColor',

  // `lighting/rays/hardwareRayTracing.ts`: `hardwareRayTracing = (): boolean => false`, and
  // `surfaceCacheRaysOf` turns both switches off. No device of WebGPU traces in hardware.
  'surfaceCacheDirectLightingHardwareRayTracing',
  'surfaceCacheRadiosityHardwareRayTracing',
  // `surfaceCache/lighting/surfaceLighting.ts`: `traced` only: read by the traced programs.
  'surfaceCacheDirectLightingHardwareRayTracingShadowRayBias',
  'surfaceCacheDirectLightingHardwareRayTracingEndBias',
  'surfaceCacheDirectLightingHardwareRayTracingAdaptiveShadowTracing',
  'surfaceCacheDirectLightingHardwareRayTracingForceTwoSided',
  'surfaceCacheRadiosityHardwareRayTracingBias',
  'surfaceCacheRadiosityHardwareRayTracingNormalBias',
  // `surfaceCache/lighting/surfaceLighting.ts`: `!traced || !settings.surfaceCacheDirectLightingStochastic`.
  'surfaceCacheDirectLightingStochastic',
  'surfaceCacheDirectLightingStochasticTemporal',
  'surfaceCacheDirectLightingStochasticTemporalMaxFramesAccumulated',
  'surfaceCacheDirectLightingStochasticTemporalNeighborhoodClampScale',
  'surfaceCacheDirectLightingStochasticSamplePerTexel',
  'surfaceCacheDirectLightingStochasticMinWeight',
  // `surfaceCache/lighting/params.ts`: `settings.surfaceCacheRadiosityHardwareRayTracing &&` guards them.
  'surfaceCacheRadiosityProbeOcclusion',
  'surfaceCacheRadiosityProbeOcclusionStrength',

  // `modules/sky/clouds/reconstructWgsl.ts`: only the `plain` path reads it, and no mode takes it.
  'cloudReprojectionBoxConstraint',
  // `modules/sky/skyLight/captureFaces.ts`: the sky rewrites the face's whole colour over it.
  'skyLightAlwaysClear',
  // `modules/sky/clouds/materialWgsl.ts`: `cloudMaterialEmptySpace` answers 1.0, corners or not.
  'cloudEmptySpaceSkippingCorners',

  // Declared, and no line of code reads them (`contracts/customDepthOptions.ts`).
  'customDepthOrder',
  'customDepthEnableFastClear',

  // Declared, and no line of code reads them (`contracts/shadowOptions.ts`).
  'shadowFarDistanceOverride',
  'shadowCsmSplitPenumbraScale',
  'shadowTransitionScale',
  // `contracts/sunCascades.ts`: `return { edge }`, and no line reads `SunCascades.edge`.
  'farShadowCulling',
  'shadowOverlapScale',
  'shadowFarField',
  'shadowMaxFarCascades',
  'shadowNearLevels',

  // Copied into `settings.directLighting`, which nothing reads.
  'directLightingMeshDistanceFieldTrace',

  // `lighting/reflections/viewWrite.ts` writes `cache.w`, and no shader reads it.
  'reflectionRadianceCacheReprojectionRadiusScale',

  // `geometry/partition/streamingUpdate.ts`: `'priority'`, only a key to recompute, never an order.
  'worldStreamingPriority',

  // Declared, and no line of code reads them (`contracts/sampledLightsOptions.ts`).
  'sampledLightsHairFastClear',
  'sampledLightsLightingChannels',

  // Declared, and no line of code reads it (`contracts/hairStrandsOptions.ts`).
  'shadowSmrtSamplesPerRayHair',

  // Declared, and no line of code reads them (`contracts/heterogeneousVolumesOptions.ts`).
  'heterogeneousVolumesSparseVoxel',
  'heterogeneousVolumesSparseVoxelPerTileCulling',
  'heterogeneousVolumesShadowsCameraDownsampleFactor',
  // `lighting/heterogeneousVolumes/voxelGridSettings.ts`: `SHADOW_GRID_BUILD = { orthoGrid: true,
  // frustumGrid: false }`: the only call of these reads that constant.
  'heterogeneousVolumesFrustumGrid',
  'heterogeneousVolumesFrustumGridShadingRate',
  'heterogeneousVolumesFrustumGridNearPlaneDistance',
  'heterogeneousVolumesFrustumGridFarPlaneDistance',
  'heterogeneousVolumesFrustumGridDepthSliceCount',
  'heterogeneousVolumesFrustumGridMaxBottomLevelMemoryInMegabytes',
  'heterogeneousVolumesFarPlaneAutoTransition',
  'heterogeneousVolumesOrthoGridShadingRate',

  // `blend/oit/oitDebug.ts`: `read(rt, 'oitMethod')`, the debug text being all it changes.
  'oitMethod',
]

export const HIDDEN_FIELDS: ReadonlySet<string> = new Set(
  NEVER_READ.map(name => gateKey('settings', name)),
)
