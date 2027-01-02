/** What a setting does to the time of an image: it takes some, or gives some back. */
type FrameCost = 'costs' | 'saves'

/**
 * The engine's settings whose explanation says what they do to the time of an image, in the settings
 * window and in Details alike. Told from the passes the engine runs for each, not timed.
 */
export const FRAME_COST: Readonly<Record<string, FrameCost>> = {
  thinWater: 'costs',
  thinWaterReflection: 'costs',
  thinWaterReflectionDownsample: 'saves',
  thinWaterReflectionCheckerboard: 'saves',
  thinWaterReflectionReconstruction: 'costs',
  thinWaterReflectionDenoising: 'costs',
  thinWaterReflectionTemporal: 'costs',
  thinWaterTiledComposite: 'saves',
  thinWaterTiledSceneColorCopy: 'saves',
  thinWaterUnderwaterFogWhenCameraIsAboveWater: 'costs',
  thinWaterFieldShadow: 'costs',
  thinWaterPagedShadowFiltering: 'costs',
  thinWaterCloudShadow: 'costs',
  thinWaterRefractionDownsample: 'saves',
  thinWaterRefractionReads: 'costs',
  thinWaterRefractionStride: 'saves',
  thinWaterRefractionCulling: 'saves',
  thinWaterSteadyBed: 'costs',
  thinWaterCaustics: 'costs',
  thinWaterRipples: 'costs',
  viewProbeAmortizedTracing: 'saves',
}
