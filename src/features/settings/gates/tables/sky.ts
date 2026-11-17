import {
  above,
  airLight,
  all,
  among,
  any,
  below,
  equals,
  not,
  off,
  on,
  skyField,
  skyPart,
} from '../conditions'
import { reasonIn, type Gate } from '../gate'
import { TAA_ON } from './facts'

/**
 * `skyQuality`, Rendering › Sky. Most of what these settings wait on is a part of the level's sky,
 * set in Details with nothing selected. Paths are under `.engine/packages/`.
 */

const reason = reasonIn('sky')

/** What `airShapeOf` alone reads (`AIR_RULES`), the atmosphere's own switch left out. */
const AIR = [
  'skyTableFast',
  'aerialFastOnOpaque',
  'atmosphereSamplesMin',
  'atmosphereSamplesMax',
  'atmosphereDistanceToMaxSamplesKm',
  'atmosphereSampleLightShadowMap',
  'skyTableSamplesMin',
  'skyTableSamplesMax',
  'skyTableDistanceToMaxSamplesKm',
  'aerialSamplesPerSlice',
  'aerialDepthSlices',
  'aerialDepthKm',
  'aerialWidth',
  'aerialDepthTest',
  'transmittanceSamples',
  'multiScatterSamples',
  'transmittanceSmallFormat',
  'transmittanceTable',
  'distantSkyLightTable',
  'multiScatterHighQuality',
  'distantSkyLightAltitudeKm',
  'skyTablesFullPrecision',
  'transmittanceWidth',
  'transmittanceHeight',
  'multiScatterWidth',
  'multiScatterHeight',
  'skyTableWidth',
  'skyTableHeight',
] as const

/** Every setting read through the clouds part, the cloud switch and two hidden ones left out. */
const CLOUDS = [
  'cloudViewSamplesMax',
  'cloudReflectionSamplesMax',
  'cloudShadowSamplesMax',
  'cloudReflectionShadowSamplesMax',
  'cloudSamplesMin',
  'cloudSamplesClamp',
  'cloudDistanceToMaxSamplesKm',
  'cloudStepOnEmpty',
  'cloudSampleLightShadowMap',
  'cloudAerialPerspective',
  'cloudAtmosphericLights',
  'cloudDistantSkyLight',
  'cloudHighQualityAerial',
  'cloudFogOnAllPixels',
  'cloudLocalLights',
  'cloudLocalLightShadowSamples',
  'cloudShadowMap',
  'cloudShadowMapResolutionMax',
  'cloudShadowMapSamplesMax',
  'cloudShadowMapHorizonMultiplier',
  'cloudShadowMapSpatialFiltering',
  'cloudShadowMapNewFrameWeight',
  'cloudShadowMapLightRotationCutDegrees',
  'cloudShadowMapSnapKm',
  'cloudShadowMapSnapToPixelGrid',
  'cloudShadowMapDebug',
  'cloudShadowMapLightDistanceOverrideKm',
  'cloudSkyAO',
  'cloudSkyAOResolutionMax',
  'cloudSkyAOTraceSamples',
  'cloudSkyAOFiltering',
  'cloudSkyAOSnapKm',
  'cloudSkyAODebug',
  'cloudEmptySpaceSkipping',
  'cloudEmptySpaceSkippingDepthKm',
  'cloudEmptySpaceSkippingSliceBias',
  'cloudDebugView',
  'cloudTraceSize',
  'cloudRenderTarget',
  'cloudUpsampling',
  'cloudRenderTargetScale',
  'cloudReprojectionMinDistanceKm',
  'cloudDisocclusionMaxDistanceKm',
  'cloudFogLate',
  'cloudFogLateOnTranslucent',
  'cloudSoftBlendingDistanceOnTranslucent',
] as const

/** The sky light's own, read only through its part. */
const SKY_LIGHT = [
  'skyLightRealTimeCapture',
  'skyLightTimeSlicing',
  'skyLightFacesPerFrame',
  'skyLightCloudDivider',
  'skyLightIntensityScale',
  'skyLightShadowFromOpaque',
  'skyLightDepthBuffer',
  'skyLightResolutionOverride',
  'skyLightCubemapSizeLimit',
  'skyLightCaptureSupersample',
  'skyLightCaptureDetailDistanceScale',
] as const

/** Reads only the live capture (`isSkyLightCapturing`). */
const LIVE_CAPTURE_READS = [
  'skyLightTimeSlicing',
  'skyLightFacesPerFrame',
  'skyLightCloudDivider',
  'skyLightShadowFromOpaque',
  'skyLightDepthBuffer',
  'skyLightResolutionOverride',
  'cloudReflectionSamplesMax',
  'cloudReflectionShadowSamplesMax',
] as const

const AIR_SHOWN = all(skyPart('atmosphere'), on('atmosphereOn'))
const CLOUDS_SHOWN = all(skyPart('clouds'), on('cloudsOn'))
const STATIC_SKY_LIGHT = skyField('skyLight', 'mobility', { equals: 'static' })
/** `sdk-core/src/modules/sky/skyLight.ts`: `isSkyLightCapturing`. */
const LIVE_CAPTURE = all(
  skyField('skyLight', 'realTimeCapture'),
  not(STATIC_SKY_LIGHT),
  on('skyLightRealTimeCapture'),
)

/** The table's order is what a row quotes: a root comes before what hangs from it. */
export const SKY_GATES: readonly Gate[] = [
  // `sdk-core/src/modules/sky/descriptor.ts`: `...(atmosphere && { atmosphere: … })`, and no other way in.
  {
    fields: [...AIR, 'atmosphereOn'],
    when: skyPart('atmosphere'),
    reason: reason('atmospherePart'),
  },
  // `src/model/skyDrawn.ts`: `{ clouds: 'atmosphere' }`: the clouds are taken off with the air.
  {
    fields: ['cloudsOn', ...CLOUDS],
    when: skyPart('atmosphere'),
    reason: reason('atmospherePart'),
  },
  // `sdk-core/src/modules/sky/descriptor.ts`: `...(clouds && quality.cloudsOn && { clouds: … })`.
  { fields: ['cloudsOn', ...CLOUDS], when: skyPart('clouds'), reason: reason('cloudsPart') },
  { fields: CLOUDS, when: on('cloudsOn'), reason: reason('cloudsOn') },
  // `sdk-browser/src/frame/render/encodeAtmosphere.ts`: `return on && litImageShown(rt) ? air : undefined`.
  { fields: AIR, when: on('atmosphereOn'), reason: reason('atmosphereOn') },
  // `modules/sky/clouds/traceOptions.ts`: `quality.cloudAerialPerspective && image.airPresent`.
  {
    fields: ['cloudAerialPerspective', 'cloudHighQualityAerial'],
    when: on('atmosphereOn'),
    reason: reason('atmosphereOn'),
  },

  // `sdk-browser/src/frame/render/skyModuleSources.ts`: `skyLight: skyLight?.affectsWorld ? skyLight : undefined`.
  { fields: SKY_LIGHT, when: skyPart('skyLight'), reason: reason('skyLightPart') },
  {
    fields: SKY_LIGHT,
    when: skyField('skyLight', 'affectsWorld'),
    reason: reason('skyLightAffectsWorld'),
  },

  // `sdk-core/src/modules/sky/skyLight.ts`: `isSkyLightCapturing`: the flag, a movable light, the quality.
  {
    fields: ['skyLightRealTimeCapture', ...LIVE_CAPTURE_READS],
    when: skyField('skyLight', 'realTimeCapture'),
    reason: reason('realTimeCapture'),
  },
  {
    fields: ['skyLightRealTimeCapture', ...LIVE_CAPTURE_READS],
    when: not(STATIC_SKY_LIGHT),
    reason: reason('skyLightStatic'),
  },
  {
    fields: LIVE_CAPTURE_READS,
    when: on('skyLightRealTimeCapture'),
    reason: reason('skyLightRealTimeCapture'),
  },
  // `modules/sky/skyLight/captureFaces.ts` clears its faces black with nothing to capture.
  {
    fields: [
      'skyLightTimeSlicing',
      'skyLightFacesPerFrame',
      'skyLightShadowFromOpaque',
      'skyLightResolutionOverride',
      'skyLightIntensityScale',
    ],
    when: any(AIR_SHOWN, CLOUDS_SHOWN),
    reason: reason('nothingToCapture'),
  },
  // `modules/sky/skyLight/captureScene.ts`: the capture of the scene, which the live one replaces.
  {
    fields: ['skyLightCaptureSupersample', 'skyLightCaptureDetailDistanceScale'],
    when: all(
      not(LIVE_CAPTURE),
      skyField('skyLight', 'sourceType', { equals: 'capturedScene' }),
      not(STATIC_SKY_LIGHT),
    ),
    reason: reason('notWhileLiveCapture'),
  },
  // `sdk-core/src/modules/sky/skyLight.ts`: `skyLightResolutionOverride >= LEAST_OVERRIDE` returns first.
  {
    fields: ['skyLightCubemapSizeLimit'],
    when: any(below('skyLightResolutionOverride', 16), not(LIVE_CAPTURE)),
    reason: reason('resolutionOverride'),
  },
  // `modules/sky/skyLight`: a whole capture, or six faces, each frame.
  {
    fields: ['skyLightFacesPerFrame'],
    when: on('skyLightTimeSlicing'),
    reason: reason('skyLightTimeSlicing'),
  },
  // `sdk-browser/src/frame/render/skyModuleSources.ts`: `clouds: sky?.clouds ? extras.captureClouds : undefined`.
  {
    fields: [
      'skyLightCloudDivider',
      'cloudReflectionSamplesMax',
      'cloudReflectionShadowSamplesMax',
    ],
    when: all(CLOUDS_SHOWN, skyField('clouds', 'inSkyCapture')),
    reason: reason('inSkyCapture'),
  },

  // `sdk-core/src/modules/sky/cloudShadow.ts`: `light.castCloudShadows && light.cloudShadowStrength > 0`.
  {
    fields: [
      'cloudShadowMap',
      'cloudShadowMapResolutionMax',
      'cloudShadowMapSamplesMax',
      'cloudShadowMapHorizonMultiplier',
      'cloudShadowMapSpatialFiltering',
      'cloudShadowMapNewFrameWeight',
      'cloudShadowMapLightRotationCutDegrees',
      'cloudShadowMapSnapKm',
      'cloudShadowMapSnapToPixelGrid',
      'cloudShadowMapDebug',
      'cloudShadowMapLightDistanceOverrideKm',
    ],
    when: airLight({ castCloudShadows: { equals: true }, cloudShadowStrength: { above: 0 } }),
    reason: reason('castCloudShadows'),
  },
  // Same file: `quality.cloudShadowMap &&`.
  {
    fields: [
      'cloudShadowMapResolutionMax',
      'cloudShadowMapSamplesMax',
      'cloudShadowMapHorizonMultiplier',
      'cloudShadowMapSpatialFiltering',
      'cloudShadowMapNewFrameWeight',
      'cloudShadowMapLightRotationCutDegrees',
      'cloudShadowMapSnapKm',
      'cloudShadowMapSnapToPixelGrid',
      'cloudShadowMapDebug',
      'cloudShadowMapLightDistanceOverrideKm',
    ],
    when: on('cloudShadowMap'),
    reason: reason('cloudShadowMap'),
  },
  // `modules/sky/clouds/shadowRunLight.ts`: `const kept = weight < 1 && input.keepsState`.
  {
    fields: ['cloudShadowMapLightRotationCutDegrees'],
    when: below('cloudShadowMapNewFrameWeight', 1),
    reason: reason('shadowFrameWeight'),
  },

  // `sdk-core/src/modules/sky/cloudSkyOcclusion.ts`: `light !== undefined && light.cloudAmbientOcclusion`.
  {
    fields: [
      'cloudSkyAO',
      'cloudSkyAOResolutionMax',
      'cloudSkyAOTraceSamples',
      'cloudSkyAOFiltering',
      'cloudSkyAOSnapKm',
      'cloudSkyAODebug',
    ],
    when: all(
      skyPart('skyLight'),
      skyField('skyLight', 'affectsWorld'),
      skyField('skyLight', 'cloudAmbientOcclusion'),
    ),
    reason: reason('cloudAmbientOcclusion'),
  },
  // Same file: `quality.cloudSkyAO &&`.
  {
    fields: [
      'cloudSkyAOResolutionMax',
      'cloudSkyAOTraceSamples',
      'cloudSkyAOFiltering',
      'cloudSkyAOSnapKm',
      'cloudSkyAODebug',
    ],
    when: on('cloudSkyAO'),
    reason: reason('cloudSkyAO'),
  },

  // `modules/sky/clouds/traceExtraLayout.ts`: `emptySpace: quality.cloudEmptySpaceSkipping && !frame.reflection`.
  {
    fields: ['cloudEmptySpaceSkippingDepthKm', 'cloudEmptySpaceSkippingSliceBias'],
    when: on('cloudEmptySpaceSkipping'),
    reason: reason('emptySpaceSkipping'),
  },
  // `modules/sky/clouds/emptySpaceWgsl.ts`: the one material answers « matter »: only the bias moves the start.
  {
    fields: ['cloudEmptySpaceSkippingDepthKm'],
    when: above('cloudEmptySpaceSkippingSliceBias', 0),
    reason: reason('emptySpaceSliceBias'),
  },
  // `modules/sky/clouds/traceExtraLayout.ts`: `localLights: quality.cloudLocalLights && …`.
  {
    fields: ['cloudLocalLightShadowSamples'],
    when: on('cloudLocalLights'),
    reason: reason('cloudLocalLights'),
  },

  // `lighting/atmosphere/scatterWgsl.ts`: `airMarch`, read by the marched sky and `cloudHaze` alone.
  {
    fields: ['atmosphereSamplesMin', 'atmosphereSamplesMax', 'atmosphereDistanceToMaxSamplesKm'],
    when: any(
      off('skyTableFast'),
      off('aerialFastOnOpaque'),
      all(on('cloudHighQualityAerial'), on('cloudAerialPerspective')),
    ),
    reason: reason('airMarchReaders'),
  },
  // `lighting/atmosphere/resources.ts`: `...(shape.transmittance.on ? [pass('transmittance')] : [])`.
  {
    fields: [
      'transmittanceSamples',
      'transmittanceSmallFormat',
      'transmittanceWidth',
      'transmittanceHeight',
    ],
    when: on('transmittanceTable'),
    reason: reason('transmittanceTable'),
  },
  // `lighting/atmosphere`: the distant table has two readers, the fog and the clouds asking for it.
  {
    fields: ['distantSkyLightAltitudeKm'],
    when: any(skyPart('heightFog'), all(CLOUDS_SHOWN, on('cloudDistantSkyLight'))),
    reason: reason('distantSkyReaders'),
  },
  {
    fields: ['distantSkyLightAltitudeKm'],
    when: on('distantSkyLightTable'),
    reason: reason('distantSkyTable'),
  },
  // Without air the clouds read the sky light instead of the table.
  {
    fields: ['cloudDistantSkyLight'],
    when: any(
      all(on('atmosphereOn'), on('distantSkyLightTable')),
      all(off('atmosphereOn'), skyPart('skyLight')),
    ),
    reason: reason('distantSkyTable'),
  },
  // `lighting/atmosphere/tablesWgsl.ts`: `fn skyViewInside(height:f32)->bool{return SKY_FAST&&…`.
  {
    fields: ['skyTableWidth', 'skyTableHeight'],
    when: on('skyTableFast'),
    reason: reason('skyTableFast'),
  },
  // Still read by the capture of the sky light, which marches by `skyViewMarch`.
  {
    fields: ['skyTableSamplesMin', 'skyTableSamplesMax', 'skyTableDistanceToMaxSamplesKm'],
    when: any(on('skyTableFast'), LIVE_CAPTURE),
    reason: reason('skyTableFast'),
  },
  // `modules/sky/clouds/traceOptions.ts`: `quality.cloudHighQualityAerial && quality.cloudAerialPerspective && airPresent`.
  {
    fields: ['cloudHighQualityAerial'],
    when: on('cloudAerialPerspective'),
    reason: reason('cloudAerialPerspective'),
  },
  // The sun's light on a cloud is 0 without it, and a shadow only multiplies that term.
  {
    fields: [
      'cloudSampleLightShadowMap',
      'cloudShadowSamplesMax',
      'cloudReflectionShadowSamplesMax',
    ],
    when: on('cloudAtmosphericLights'),
    reason: reason('cloudAtmosphericLights'),
  },
  // `scene/light/atmosphereSun.ts`: the first light of the air with both on, a sun or a lamp.
  {
    fields: ['cloudSampleLightShadowMap'],
    when: airLight({ shadowsClouds: { equals: true }, castShadow: { equals: true } }),
    reason: reason('sunShadowsClouds'),
  },
  {
    fields: ['atmosphereSampleLightShadowMap'],
    when: airLight({ shadowsAir: { equals: true }, castShadow: { equals: true } }),
    reason: reason('sunShadowsAir'),
  },
  // Off, no shadow ray: the shadow comes from the map.
  {
    fields: ['cloudShadowSamplesMax', 'cloudReflectionShadowSamplesMax'],
    when: skyField('clouds', 'rayMarchVolumeShadow'),
    reason: reason('rayMarchVolumeShadow'),
  },

  // `modules/sky/clouds/cloudModes.ts`: drawn direct, no mode, no rebuilding, no late fog.
  {
    fields: [
      'cloudTraceSize',
      'cloudUpsampling',
      'cloudRenderTargetScale',
      'cloudReprojectionMinDistanceKm',
      'cloudDisocclusionMaxDistanceKm',
      'cloudFogLate',
      'cloudFogLateOnTranslucent',
      'cloudSoftBlendingDistanceOnTranslucent',
    ],
    when: on('cloudRenderTarget'),
    reason: reason('cloudRenderTarget'),
  },
  // Same file: `scale: mode.scalable ? clamp(settings.cloudRenderTargetScale, 0.1, 1) : 1`.
  {
    fields: ['cloudRenderTargetScale'],
    when: equals('cloudTraceSize', 'quarterToFull'),
    reason: reason('traceSizeQuarterToFull'),
  },
  {
    fields: ['cloudUpsampling'],
    when: among('cloudTraceSize', ['quarterToHalf', 'half']),
    reason: reason('traceSize'),
  },
  {
    fields: ['cloudFogLate', 'cloudFogLateOnTranslucent', 'cloudReprojectionMinDistanceKm'],
    when: among('cloudTraceSize', ['quarterToHalf', 'quarterToFull']),
    reason: reason('traceSize'),
  },
  {
    fields: ['cloudDisocclusionMaxDistanceKm'],
    when: equals('cloudTraceSize', 'quarterToHalf'),
    reason: reason('traceSize'),
  },
  {
    fields: ['cloudFogLateOnTranslucent'],
    when: on('cloudFogLate'),
    reason: reason('cloudFogLate'),
  },
  // `modules/sky/clouds/traceLayout.ts`: `setup.lateFog || hazeInSecondPass ? 0 : 1`.
  {
    fields: ['cloudFogOnAllPixels'],
    when: all(
      any(off('cloudFogLate'), among('cloudTraceSize', ['half', 'full']), off('cloudRenderTarget')),
      off('cloudHighQualityAerial'),
    ),
    reason: reason('notWhileLateFog'),
  },
  // Skipping on, the step on what is empty is held at one sample in the view.
  {
    fields: ['cloudStepOnEmpty'],
    when: off('cloudEmptySpaceSkipping'),
    reason: reason('notWhileEmptySpaceSkipping'),
  },
  // A debug view of the clouds reads none of these.
  {
    fields: [
      'cloudHighQualityAerial',
      'cloudLocalLights',
      'cloudSampleLightShadowMap',
      'cloudUpsampling',
      'cloudFogLate',
      'cloudFogLateOnTranslucent',
      'cloudSoftBlendingDistanceOnTranslucent',
    ],
    when: equals('cloudDebugView', 'none'),
    reason: reason('notWhileDebugView'),
  },

  // Asked by a light of the air, a sun or a lamp: `shaftOcclusion`, or `shaftBloom`.
  {
    fields: ['lightShafts'],
    when: any(
      airLight({ shaftOcclusion: { equals: true } }),
      airLight({ shaftBloom: { equals: true } }),
    ),
    reason: reason('sunShafts'),
  },
  {
    fields: [
      'lightShaftDownsample',
      'lightShaftTemporalFilter',
      'lightShaftSmoothPasses',
      'lightShaftFirstStepDistance',
    ],
    when: on('lightShafts'),
    reason: reason('lightShafts'),
  },
  // Only the blur pass reads it.
  {
    fields: ['lightShaftFirstStepDistance'],
    when: above('lightShaftSmoothPasses', 0),
    reason: reason('lightShaftSmoothPasses'),
  },
  // Only a temporal pass filters them.
  {
    fields: ['lightShaftTemporalFilter'],
    when: TAA_ON,
    reason: reason('temporalAntialiasing'),
  },
]
