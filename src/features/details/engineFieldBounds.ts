import type { FieldSchema } from '@/engine/engineSchema'
import { DEG } from '@shared/vec3'

type Bounds = { min?: number; max?: number; step?: number; default?: unknown }

/**
 * The ranges the engine honours where its schema declares none (the classes of `objects`, many of
 * the sky's fields): read in its clamps, validators and shaders. Both ends make a row a slider, one
 * end a bounded number; `step` is the notch, where the form's share of the span would be too coarse
 * for the values the field really takes. A few sky rows have no clamp but a span past which nothing
 * more shows (`coverageBias`, `stormAmount`), and are given it so a hand can reach what matters.
 *
 * `default` corrects the schema where the sky module sets a value over the rule the schema reads:
 * `sunPart.ts` (`LEVEL_FIELDS`), `descriptor.ts` (`HEIGHT_FOG_LEVEL`).
 */
const ENGINE_BOUNDS: Record<string, Record<string, Bounds>> = {
  'sky.atmosphere': {
    aerialPerspectiveDistanceScale: { min: 0, step: 0.1 },
    aerialPerspectiveStartDepth: { min: 0, step: 0.1 },
    skyLuminanceFactor: { min: 0, step: 0.01 },
    skyAndAerialPerspectiveLuminanceFactor: { min: 0, step: 0.01 },
    heightFogContribution: { min: 0, step: 0.05 },
    rayleighScattering: { min: 0, step: 0.001 },
    rayleighScaleHeight: { min: 0.01, step: 0.1 },
    mieScattering: { min: 0, step: 0.001 },
    mieAbsorption: { min: 0, step: 0.001 },
    mieAnisotropy: { min: -0.99, max: 0.99, step: 0.01 },
    mieScaleHeight: { min: 0.01, step: 0.1 },
    ozoneAbsorption: { min: 0, step: 0.0001 },
    multiScatteringFactor: { min: 0, max: 100, step: 0.1 },
    planetRadius: { min: 1, step: 10 },
    height: { min: 0.1, step: 1 },
    minSunElevation: { min: -90, max: 90, step: 1 },
    sampleCountScale: { min: 0.25, step: 0.25 },
  },
  'sky.sun': {
    intensity: { min: 0, step: 0.1 },
    temperatureKelvin: { min: 1000, max: 15000, step: 100 },
    angle: { min: 0, max: 179.9, step: 0.05 },
    fogScattering: { min: 0, step: 0.1 },
    atmosphereSunIndex: { min: 0, max: 1, step: 1 },
    forwardShadingPriority: { min: 0, step: 1 },
    distanceFieldShadowDistance: { min: 0, step: 10 },
    shaftBloomScale: { min: 0, step: 0.05 },
    shaftBloomThreshold: { min: 0, step: 0.1 },
    shaftBloomMaxBrightness: { min: 0, step: 1 },
    shaftOcclusion: { default: true },
    shaftOcclusionDarkness: { min: 0, max: 1, step: 0.01 },
    shaftOcclusionDepthRange: { min: 0.01, step: 10 },
    cloudShadowStrength: { min: 0, step: 0.05 },
    cloudShadowOnAtmosphereStrength: { min: 0, step: 0.05 },
    cloudShadowOnSurfaceStrength: { min: 0, step: 0.05 },
    cloudShadowExtentKm: { min: 1, step: 10 },
    cloudShadowResolutionScale: { min: 0.25, max: 4, step: 0.25 },
    cloudShadowRaySamplesScale: { min: 0.25, max: 8, step: 0.25 },
    shadowsClouds: { default: true },
  },
  'sky.skyLight': {
    volumetricScatteringIntensity: { min: 0, step: 0.1 },
    lowerHemisphereCoverage: { min: 0, max: 1, step: 0.01 },
    cubemapResolution: { min: 8, step: 1 },
    occlusionMaxDistance: { min: 2, max: 3000, step: 10 },
    contrast: { min: 0, max: 2, step: 0.01 },
    occlusionExponent: { min: 0.1, max: 10, step: 0.1 },
    minOcclusion: { min: 0, max: 1, step: 0.01 },
    cloudAmbientOcclusionStrength: { min: 0, step: 0.05 },
    cloudAmbientOcclusionExtentKm: { min: 1, step: 10 },
    cloudAmbientOcclusionMapResolutionScale: { min: 0.25, max: 4, step: 0.25 },
    cloudAmbientOcclusionApertureScale: { min: 0, max: 1, step: 0.01 },
    samplesPerPixel: { min: 2, step: 1 },
  },
  'sky.heightFog': {
    baseDensity: { min: 0, step: 0.001, default: 0.00436 },
    falloff: { min: 0, step: 0.005 },
    baseHeight: { default: -68.5 },
    maxOpacity: { min: 0, max: 1, step: 0.01 },
    startDistance: { min: 0, step: 1 },
    cutoffDistance: { min: 0, step: 10 },
    horizontalLimit: { min: 0, step: 10 },
    skyContribution: { min: 0, step: 0.01 },
  },
  'sky.clouds': {
    coverageBias: { min: -1, max: 1, step: 0.01 },
    densityPerMetre: { min: 0, step: 0.001 },
    baseAltitudeKm: { step: 0.1 },
    thicknessKm: { min: 0.1, step: 0.5 },
    layoutRepeatKm: { min: 1, step: 8 },
    ambientOcclusion: { min: 0, max: 1, step: 0.01 },
    stormAmount: { min: 0, max: 1, step: 0.01 },
    stormOcclusionFactor: { min: 0, max: 1, step: 0.01 },
    lightningTextureScale: { min: 0, step: 0.1 },
    planetRadiusKm: { min: 0.1, max: 10000, step: 1 },
    multiScatterOctaves: { min: 0, max: 2, step: 1 },
    multiScatterContribution: { min: 0, max: 1, step: 0.01 },
    multiScatterOcclusion: { min: 0, max: 1, step: 0.01 },
    multiScatterEccentricity: { min: 0, max: 1, step: 0.01 },
    phaseForwardAnisotropy: { min: -0.999, max: 0.999, step: 0.01 },
    phaseSecondAnisotropy: { min: -0.999, max: 0.999, step: 0.01 },
    phaseBlend: { min: 0, max: 1, step: 0.01 },
    viewSamplesScale: { min: 0.05, step: 0.05 },
    shadowSamplesScale: { min: 0.05, step: 0.05 },
    shadowRayLengthKm: { min: 0.1, step: 0.5 },
    marchLengthKm: { min: 0.1, step: 1 },
    farthestEntryKm: { min: 1, step: 1 },
    nearestStartKm: { min: 0, step: 0.1 },
    opaqueBelow: { min: 0, max: 1, step: 0.001 },
    reflectionSamplesScale: { min: 0.05, step: 0.05 },
    reflectionShadowSamplesScale: { min: 0.05, step: 0.05 },
    hazeMieStartKm: { min: 0, step: 1 },
    hazeMieFadeKm: { min: 0, step: 1 },
    hazeRayleighStartKm: { min: 0, step: 1 },
    hazeRayleighFadeKm: { min: 0, step: 1 },
  },
  'objects.material': {
    alphaTest: { min: 0, max: 1, step: 0.01 },
    translucentLocalLightShadowQuality: { min: 0, max: 1, step: 1 },
    translucentDirectionalLightShadowQuality: { min: 0, max: 1, step: 1 },
    translucentSelfShadowSecondOpacity: { min: 0, max: 1, step: 0.01 },
    density: { min: 1, step: 50 },
    translucentShadowDensityScale: { min: 0, step: 0.1 },
    translucentShadowStartOffset: { min: 0, step: 10 },
    translucentSelfShadowDensityScale: { min: 0, step: 0.1 },
    translucentSelfShadowSecondDensityScale: { min: 0, step: 0.5 },
    translucentBackscatteringExponent: { min: 0, step: 1 },
  },
  'objects.object': {
    customDepthStencilValue: { min: 0, max: 255, step: 1 },
    renderOrder: { min: -32768, max: 32767, step: 1 },
  },
  'objects.character': {
    // Radians a pixel, a few thousandths: a whole notch would drag or step it a radian a pixel.
    lookSpeed: { min: 0, step: 0.0001 },
  },
  // A part's capsule, place and weight, centimetres and kilograms: dragged or stepped a metre or a
  // kilogram a notch, they would leap past what they hold.
  'ragdoll.part': {
    radius: { step: 0.005 },
    halfHeight: { step: 0.005 },
    center: { step: 0.005 },
    mass: { step: 0.1 },
  },
  'objects.body': {
    restitution: { min: 0, max: 1, step: 0.01 },
    friction: { min: 0, step: 0.05 },
    gravityScale: { step: 0.1 },
  },
  'objects.light': {
    radius: { min: 0, step: 0.01 },
    softRadius: { min: 0, step: 0.01 },
    tubeLength: { min: 0, step: 0.05 },
    width: { min: 0.01, step: 0.05 },
    height: { min: 0.01, step: 0.05 },
    // In radians, shown in degrees (`unit`): below a right angle, a hundredth of a degree a notch.
    angularRadius: { min: 0, max: 89.95 * DEG, step: 0.01 * DEG },
    softAngle: { min: 0, max: 179, step: 1 },
    temperatureKelvin: { min: 1000, max: 15000, step: 100 },
    indirectLightingIntensity: { min: 0, step: 0.1 },
    fogScattering: { min: 0, step: 0.05 },
    radialExponent: { min: 0.01, step: 0.5 },
    specularShare: { min: 0, max: 1, step: 0.01 },
    diffuseShare: { min: 0, max: 1, step: 0.01 },
    inverseExposureBlend: { min: 0, max: 1, step: 0.01 },
    hairDeepShadowLayerDistribution: { min: 0, max: 1, step: 0.01 },
    forwardShadingPriority: { min: 0, step: 1 },
    lightFunctionFadeDistance: { min: 0.01, step: 10 },
    lightFunctionDisabledBrightness: { min: 0, step: 0.05 },
    lightFunctionConeAngle: { min: 0, max: 89, step: 1 },
    shadowResolutionScale: { min: 0, step: 0.1 },
    contactShadowLength: { min: 0, step: 0.005 },
    contactShadowCastingIntensity: { min: 0, max: 1, step: 0.01 },
    contactShadowNonCastingIntensity: { min: 0, max: 1, step: 0.01 },
    rayTracedShadowSamplesPerPixel: { min: 1, step: 1 },
    shaftOcclusionDarkness: { min: 0, max: 1, step: 0.01 },
    shaftOcclusionDepthRange: { min: 0.01, step: 10 },
    shaftBloomScale: { min: 0, step: 0.05 },
    shaftBloomThreshold: { min: 0, step: 0.1 },
    shaftBloomMaxBrightness: { min: 0, step: 1 },
    atmosphereSunIndex: { min: 0, max: 1, step: 1 },
    cloudShadowStrength: { min: 0, step: 0.1 },
    cloudShadowOnAtmosphereStrength: { min: 0, max: 1, step: 0.01 },
    cloudShadowOnSurfaceStrength: { min: 0, max: 1, step: 0.01 },
    cloudShadowExtentKm: { min: 1, step: 10 },
    cloudShadowResolutionScale: { min: 0.25, max: 4, step: 0.25 },
    cloudShadowRaySamplesScale: { min: 0.25, max: 8, step: 0.25 },
    distanceFieldShadowDistance: { min: 0, step: 10 },
    distanceFieldShadowTraceDistance: { min: 0.01, step: 10 },
    distanceFieldShadowRayStartOffsetDepthScale: { min: 0, step: 0.001 },
    maxDrawDistance: { min: 0, step: 10 },
  },
}

/** `fields` with the ranges known for `scope` (`objects.light`, `sky.sun`…) laid over the schema's. */
export function boundedFields(
  scope: string,
  fields: Record<string, FieldSchema>,
): Record<string, FieldSchema> {
  const known = ENGINE_BOUNDS[scope]
  if (!known) return fields
  return Object.fromEntries(
    Object.entries(fields).map(([name, schema]) => {
      const bounds = known[name]
      if (!bounds) return [name, schema]
      const { min = schema.minimum, max = schema.maximum, step = schema.step } = bounds
      const fresh = bounds.default === undefined ? schema.default : bounds.default
      return [name, { ...schema, minimum: min, maximum: max, step, default: fresh }]
    }),
  )
}
