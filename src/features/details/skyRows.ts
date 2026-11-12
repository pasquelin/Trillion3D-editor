import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import { kept } from '@/helpers/format'
import { cachedOn } from '@/engines/core/cachedOn'
import { SKY_PARTS, type Sky, type SkyPartName } from '@/model/level'
import { skyPartWaitsOn } from '@/model/skyDrawn'
import { fieldsOf, partsOf } from '@/model/skyParts'
import { boundedFields } from './engineFieldBounds'
import type { WorldFacts } from './engineWorld'
import type { Need, NeededName } from './fieldNeeds'

/**
 * How the scene's Details lay out each part of the engine's sky: the rows people touch first, the
 * rest in folded groups, and what leaves a row with nothing to change. The fields themselves come
 * from `public/engine/schema.json`: one this table does not place is drawn among the first rows.
 *
 * A row's `idle` entries are alternatives, any one of which leaves it greyed, saying what to turn on
 * (`fieldNeeds.ts`); everything inside an entry must hold at once. Its `absent` entries read the same
 * and leave it out: a mode where it means nothing, or what no row of the panel can reach. Each was
 * read in the engine (`modules/sky/`, `scene/`, `lighting/`). Their keys: a field of the same part,
 * `name[1]` for one number of it, `sky.<part>` (off or on), `sky.<part>.<field>` (`null`: absent, which
 * no row sets), `engine.<setting>`. A value of `'<= 0'` or `'>= 1'` compares.
 */

type Held = string | number | boolean | null
type PartRows = {
  rows: readonly string[]
  /** What no state of the engine reads: never drawn. */
  never: readonly string[]
  groups: readonly { id: string; fields: readonly string[] }[]
  idle: Readonly<Record<string, Entries>>
  absent?: Readonly<Record<string, Entries>>
}
type Entries = readonly Readonly<Record<string, Held>>[]

/**
 * What needs a fog's volume, which no row of the panel sets — the engine's schema does not publish
 * it (`ecarts-moteur.md`): a template alone gives one.
 */
const NO_VOLUME: Entries = [{ 'sky.heightFog.volumetric': null }]

const LAYOUT: Record<SkyPartName, PartRows> = {
  atmosphere: {
    rows: [
      'aerialPerspectiveDistanceScale',
      'aerialPerspectiveStartDepth',
      'skyLuminanceFactor',
      'skyAndAerialPerspectiveLuminanceFactor',
      'heightFogContribution',
      'minSunElevation',
      'mieAnisotropy',
      'groundAlbedo',
    ],
    never: [],
    groups: [
      {
        id: 'air',
        fields: [
          'rayleighScattering',
          'rayleighScaleHeight',
          'mieScattering',
          'mieAbsorption',
          'mieScaleHeight',
          'ozoneAbsorption',
          'ozoneLayer',
          'multiScatteringFactor',
        ],
      },
      { id: 'planet', fields: ['planetRadius', 'height', 'groundHeight', 'groundPosition'] },
      { id: 'render', fields: ['sampleCountScale', 'inMainView', 'holdout'] },
    ],
    idle: {
      // `atmosphere.ts`: the layer only shapes where the ozone absorbs.
      ozoneLayer: [{ 'ozoneAbsorption[0]': 0, 'ozoneAbsorption[1]': 0, 'ozoneAbsorption[2]': 0 }],
      aerialPerspectiveDistanceScale: [{ inMainView: false }],
      aerialPerspectiveStartDepth: [{ inMainView: false }],
      heightFogContribution: [{ 'sky.heightFog': false }],
      holdout: [
        { 'engine.propagateAlpha': false },
        { 'engine.primitiveAlphaHoldout': false },
        { inMainView: false },
      ],
    },
  },
  sun: {
    rows: [
      'rotation',
      'intensity',
      'useTemperature',
      'temperatureKelvin',
      'color',
      'angle',
      'castShadow',
      'sunDiskTint',
      'shadowsAir',
      'shadowsFog',
    ],
    never: [],
    groups: [
      {
        id: 'shafts',
        fields: [
          'shaftBloom',
          'shaftBloomScale',
          'shaftBloomThreshold',
          'shaftBloomMaxBrightness',
          'shaftBloomTint',
          'shaftOcclusion',
          'shaftOcclusionDarkness',
          'shaftOcclusionDepthRange',
          'shaftOverrideDirection',
        ],
      },
      {
        id: 'clouds',
        fields: [
          'castCloudShadows',
          'cloudShadowStrength',
          'cloudShadowOnSurfaceStrength',
          'cloudShadowOnAtmosphereStrength',
          'cloudShadowExtentKm',
          'cloudShadowResolutionScale',
          'cloudShadowRaySamplesScale',
          'cloudShadowDepthBiasKm',
          'shadowsClouds',
          'cloudScatteredLuminanceScale',
        ],
      },
      {
        id: 'advanced',
        fields: [
          'fogScattering',
          'transmittancePerPixel',
          'atmosphereSunIndex',
          'forwardShadingPriority',
          'shadowDistance',
          'distanceFieldShadows',
          'distanceFieldShadowDistance',
        ],
      },
    ],
    absent: { shadowsFog: NO_VOLUME, fogScattering: NO_VOLUME },
    idle: {
      temperatureKelvin: [{ useTemperature: false }],
      sunDiskTint: [{ 'sky.atmosphere': false }, { 'sky.atmosphere.inMainView': false }],
      shadowsAir: [
        { castShadow: false },
        { 'sky.atmosphere': false },
        { 'engine.atmosphereSampleLightShadowMap': false },
      ],
      shadowsFog: [{ castShadow: false, castCloudShadows: false }, { 'sky.heightFog': false }],
      fogScattering: [{ 'sky.heightFog': false }],
      transmittancePerPixel: [{ 'sky.atmosphere': false }],
      // `lightShadowSchema.ts`: the cascades a classic shadow draws reach that far.
      shadowDistance: [{ castShadow: false }, { 'engine.shadowVirtualEnable': true }],
      distanceFieldShadows: [{ castShadow: false }, { 'engine.shadowVirtualEnable': true }],
      distanceFieldShadowDistance: [
        { distanceFieldShadows: false },
        { castShadow: false },
        { 'engine.shadowVirtualEnable': true },
      ],
      shaftBloom: [{ 'engine.lightShafts': false }],
      shaftBloomScale: [{ shaftBloom: false }],
      shaftBloomThreshold: [{ shaftBloom: false }],
      shaftBloomMaxBrightness: [{ shaftBloom: false }],
      shaftBloomTint: [{ shaftBloom: false }],
      shaftOcclusion: [
        { 'sky.atmosphere': false, 'sky.heightFog': false },
        { 'engine.lightShafts': false },
      ],
      shaftOcclusionDarkness: [{ shaftOcclusion: false }],
      shaftOcclusionDepthRange: [{ shaftOcclusion: false }],
      shaftOverrideDirection: [{ shaftOcclusion: false, shaftBloom: false }],
      castCloudShadows: [{ 'sky.clouds': false }, { 'engine.cloudShadowMap': false }],
      cloudShadowStrength: [{ castCloudShadows: false }, { 'sky.clouds': false }],
      cloudShadowOnAtmosphereStrength: [
        { castCloudShadows: false },
        { 'sky.clouds': false },
        { cloudShadowStrength: 0 },
        { 'sky.atmosphere': false },
      ],
      cloudShadowOnSurfaceStrength: [
        { castCloudShadows: false },
        { 'sky.clouds': false },
        { cloudShadowStrength: 0 },
      ],
      cloudShadowExtentKm: [
        { castCloudShadows: false },
        { 'sky.clouds': false },
        { cloudShadowStrength: 0 },
      ],
      cloudShadowResolutionScale: [
        { castCloudShadows: false },
        { 'sky.clouds': false },
        { cloudShadowStrength: 0 },
      ],
      cloudShadowRaySamplesScale: [
        { castCloudShadows: false },
        { 'sky.clouds': false },
        { cloudShadowStrength: 0 },
      ],
      cloudShadowDepthBiasKm: [
        { castCloudShadows: false },
        { 'sky.clouds': false },
        { cloudShadowStrength: 0 },
      ],
      shadowsClouds: [
        { castShadow: false },
        { atmosphereSunIndex: 1 },
        { 'sky.clouds': false },
        { 'engine.cloudSampleLightShadowMap': false },
      ],
      cloudScatteredLuminanceScale: [{ 'sky.clouds': false }],
    },
  },
  skyLight: {
    rows: [
      'intensity',
      'color',
      'lowerHemisphereIsSolidColor',
      'lowerHemisphereColor',
      'lowerHemisphereCoverage',
      'realTimeCapture',
      'cubemapResolution',
      'volumetricScatteringIntensity',
    ],
    never: [],
    groups: [
      {
        id: 'source',
        fields: [
          'mobility',
          'sourceType',
          'sourceCubemapAngle',
          'skyDistanceThreshold',
          'captureEmissiveOnly',
          'affectsWorld',
        ],
      },
      {
        id: 'occlusion',
        fields: [
          'castShadows',
          'occlusionMaxDistance',
          'contrast',
          'occlusionExponent',
          'minOcclusion',
          'occlusionTint',
          'occlusionCombineMode',
          'castVolumetricShadow',
        ],
      },
      {
        id: 'clouds',
        fields: [
          'cloudAmbientOcclusion',
          'cloudAmbientOcclusionStrength',
          'cloudAmbientOcclusionExtentKm',
          'cloudAmbientOcclusionMapResolutionScale',
          'cloudAmbientOcclusionApertureScale',
        ],
      },
      { id: 'rays', fields: ['castRayTracedShadow', 'samplesPerPixel', 'transmission'] },
    ],
    absent: {
      volumetricScatteringIntensity: NO_VOLUME,
      castVolumetricShadow: NO_VOLUME,
      // A cubemap's turn means nothing for a captured scene, a capture's limits nothing for a
      // cubemap; and no row of the panel can give the part a cubemap.
      sourceCubemapAngle: [{ sourceType: 'capturedScene' }, { 'sky.skyLight.cubemap': null }],
      skyDistanceThreshold: [{ sourceType: 'specifiedCubemap' }],
      captureEmissiveOnly: [{ sourceType: 'specifiedCubemap' }],
    },
    idle: {
      intensity: [
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      color: [
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      volumetricScatteringIntensity: [
        { 'sky.heightFog': false },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      lowerHemisphereIsSolidColor: [
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      lowerHemisphereColor: [
        { lowerHemisphereIsSolidColor: false },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      lowerHemisphereCoverage: [
        { lowerHemisphereIsSolidColor: false },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      realTimeCapture: [
        { mobility: 'static' },
        { 'engine.skyLightRealTimeCapture': false },
        { affectsWorld: false },
      ],
      cubemapResolution: [
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      mobility: [{ affectsWorld: false }],
      sourceType: [
        { realTimeCapture: true, mobility: 'movable' },
        { realTimeCapture: true, mobility: 'stationary' },
        { affectsWorld: false },
      ],
      sourceCubemapAngle: [
        { realTimeCapture: true, mobility: 'movable' },
        { realTimeCapture: true, mobility: 'stationary' },
        { affectsWorld: false },
      ],
      skyDistanceThreshold: [
        { realTimeCapture: true, mobility: 'movable' },
        { realTimeCapture: true, mobility: 'stationary' },
        { mobility: 'static' },
        { affectsWorld: false },
      ],
      captureEmissiveOnly: [
        { realTimeCapture: true, mobility: 'movable' },
        { realTimeCapture: true, mobility: 'stationary' },
        { mobility: 'static' },
        { affectsWorld: false },
      ],
      castShadows: [
        { mobility: 'stationary' },
        { mobility: 'static' },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      occlusionMaxDistance: [
        { mobility: 'stationary' },
        { mobility: 'static' },
        { castShadows: false },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      contrast: [
        { mobility: 'stationary' },
        { mobility: 'static' },
        { castShadows: false },
        { 'engine.bounce': true },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      occlusionExponent: [
        { mobility: 'stationary' },
        { mobility: 'static' },
        { castShadows: false },
        { 'engine.bounce': true },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      minOcclusion: [
        { mobility: 'stationary' },
        { mobility: 'static' },
        { castShadows: false },
        { 'engine.bounce': true },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      occlusionTint: [
        { 'engine.bounce': true },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      occlusionCombineMode: [
        { mobility: 'stationary' },
        { mobility: 'static' },
        { castShadows: false },
        { 'engine.bounce': true },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      castVolumetricShadow: [
        { mobility: 'stationary' },
        { mobility: 'static' },
        { castShadows: false },
        { 'sky.heightFog': false },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      cloudAmbientOcclusion: [
        { 'sky.clouds': false },
        { 'sky.atmosphere': false },
        { 'engine.cloudSkyAO': false },
        { affectsWorld: false },
      ],
      cloudAmbientOcclusionStrength: [
        { cloudAmbientOcclusion: false },
        { 'sky.clouds': false },
        { 'sky.atmosphere': false },
        { affectsWorld: false },
      ],
      cloudAmbientOcclusionExtentKm: [
        { cloudAmbientOcclusion: false },
        { 'sky.clouds': false },
        { 'sky.atmosphere': false },
        { affectsWorld: false },
      ],
      cloudAmbientOcclusionMapResolutionScale: [
        { cloudAmbientOcclusion: false },
        { 'sky.clouds': false },
        { 'sky.atmosphere': false },
        { affectsWorld: false },
      ],
      cloudAmbientOcclusionApertureScale: [
        { cloudAmbientOcclusion: false },
        { 'sky.clouds': false },
        { 'sky.atmosphere': false },
        { affectsWorld: false },
      ],
      castRayTracedShadow: [
        { 'engine.bounce': true },
        { 'engine.rayTracedSkyLightAllowed': false },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      samplesPerPixel: [
        { castRayTracedShadow: 'disabled' },
        { castRayTracedShadow: 'useProjectSetting', 'engine.rayTracedSkyLight': false },
        { 'engine.bounce': true },
        { 'engine.rayTracedSkyLightSamplesPerPixel': '>= 0' },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
      transmission: [
        { castRayTracedShadow: 'disabled' },
        { castRayTracedShadow: 'useProjectSetting', 'engine.rayTracedSkyLight': false },
        { 'engine.bounce': true },
        { mobility: 'static', sourceType: 'capturedScene' },
        { sourceType: 'specifiedCubemap', realTimeCapture: false, 'sky.skyLight.cubemap': null },
        { affectsWorld: false },
      ],
    },
  },
  heightFog: {
    rows: ['baseDensity', 'color', 'falloff', 'baseHeight', 'maxOpacity', 'startDistance'],
    never: [],
    groups: [
      { id: 'light', fields: ['directional', 'skyLightScattering'] },
      { id: 'reach', fields: ['cutoffDistance', 'horizontalLimit', 'skyContribution'] },
      { id: 'views', fields: ['inMainView', 'inSkyCapture', 'inReflectionCaptures', 'holdout'] },
    ],
    idle: {
      // `fogHeight.ts:144`: the sky light's capture, read only where the run lets the fog read it.
      skyLightScattering: [{ 'sky.skyLight': false }, { 'engine.fogReadsSkyLight': false }],
      skyContribution: [{ 'sky.atmosphere': false }],
      inSkyCapture: [
        { 'sky.skyLight': false },
        { 'sky.skyLight.realTimeCapture': false },
        { 'sky.skyLight.mobility': 'static' },
        { 'sky.skyLight.affectsWorld': false },
      ],
      inReflectionCaptures: [
        { 'sky.skyLight': false },
        { 'sky.skyLight.realTimeCapture': true },
        { 'sky.skyLight.sourceType': 'specifiedCubemap' },
        { 'sky.skyLight.mobility': 'static' },
      ],
      holdout: [{ 'engine.propagateAlpha': false }, { 'engine.primitiveAlphaHoldout': false }],
    },
  },
  clouds: {
    rows: [
      'coverageBias',
      'densityPerMetre',
      'baseAltitudeKm',
      'thicknessKm',
      'layoutRepeatKm',
      'wind',
      'albedo',
      'ambientOcclusion',
      'stormAmount',
    ],
    // `clouds.ts:35`: the planet's radius is read only with no atmosphere to give one, and clouds
    // without an atmosphere are not drawn (`skyDrawn.ts`).
    never: ['planetRadiusKm'],
    groups: [
      {
        id: 'storm',
        fields: [
          'stormAlbedo',
          'stormOcclusionFactor',
          'lightningMasks',
          'lightningColor',
          'lightningTextureScale',
          'lightningAnimation',
          'lightningSource',
        ],
      },
      {
        id: 'layout',
        fields: ['placement', 'typeWeights', 'typePatternScale', 'maskTypeWeights'],
      },
      {
        id: 'shape',
        fields: [
          'erosionNoise',
          'distortionNoise',
          'noiseStrength',
          'noiseBias',
          'thirdNoise',
          'detailNoise',
          'detailNoiseMultiplier',
        ],
      },
      {
        id: 'light',
        fields: [
          'rayMarchVolumeShadow',
          'multiScatterOctaves',
          'multiScatterContribution',
          'multiScatterOcclusion',
          'multiScatterEccentricity',
          'phaseForwardAnisotropy',
          'phaseSecondAnisotropy',
          'phaseBlend',
          'groundContribution',
          'groundAlbedo',
          'sunTintPerSample',
        ],
      },
      {
        id: 'reach',
        fields: [
          'viewSamplesScale',
          'shadowSamplesScale',
          'shadowRayLengthKm',
          'marchLengthKm',
          'marchLengthFrom',
          'farthestEntryKm',
          'nearestStartKm',
          'opaqueBelow',
          'reflectionSamplesScale',
          'reflectionShadowSamplesScale',
        ],
      },
      {
        id: 'haze',
        fields: ['hazeMieStartKm', 'hazeMieFadeKm', 'hazeRayleighStartKm', 'hazeRayleighFadeKm'],
      },
      { id: 'visibility', fields: ['inMainView', 'inSkyCapture', 'alphaHole'] },
    ],
    idle: {
      coverageBias: [{ 'noiseStrength[0]': 0, thirdNoise: false }],
      wind: [{ 'erosionNoise[3]': 0, 'distortionNoise[3]': 0 }],
      albedo: [{ inMainView: false, inSkyCapture: false }],
      ambientOcclusion: [
        { inMainView: false, inSkyCapture: false },
        { 'engine.cloudDistantSkyLight': false },
      ],
      stormAlbedo: [{ stormAmount: 0 }, { inMainView: false, inSkyCapture: false }],
      stormOcclusionFactor: [{ stormAmount: 0 }, { inMainView: false, inSkyCapture: false }],
      lightningMasks: [{ stormAmount: 0 }, { inMainView: false, inSkyCapture: false }],
      lightningColor: [
        { stormAmount: 0 },
        { 'lightningMasks[0]': '>= 1' },
        { 'lightningMasks[1]': '<= 0' },
        { inMainView: false, inSkyCapture: false },
      ],
      lightningTextureScale: [
        { stormAmount: 0 },
        { 'lightningMasks[0]': '>= 1' },
        { 'lightningMasks[1]': '<= 0' },
        { inMainView: false, inSkyCapture: false },
      ],
      lightningAnimation: [
        { stormAmount: 0 },
        { 'lightningMasks[0]': '>= 1' },
        { 'lightningMasks[1]': '<= 0' },
        { inMainView: false, inSkyCapture: false },
      ],
      lightningSource: [
        { stormAmount: 0 },
        { 'lightningMasks[0]': '>= 1' },
        { 'lightningMasks[1]': '<= 0' },
        { inMainView: false, inSkyCapture: false },
      ],
      typeWeights: [{ stormAmount: 0 }],
      typePatternScale: [{ stormAmount: 0 }],
      erosionNoise: [{ 'noiseStrength[0]': 0, thirdNoise: false }, { 'wind[3]': 0 }],
      distortionNoise: [{ 'noiseStrength[1]': 0 }, { 'wind[3]': 0 }],
      noiseBias: [{ thirdNoise: false }, { 'noiseStrength[1]': 0 }],
      noiseStrength: [{ thirdNoise: false }, { stormAmount: 0 }],
      detailNoise: [{ thirdNoise: false }],
      detailNoiseMultiplier: [{ thirdNoise: false }, { stormAmount: 1 }],
      rayMarchVolumeShadow: [{ inMainView: false, inSkyCapture: false }],
      multiScatterOctaves: [{ inMainView: false, inSkyCapture: false }],
      multiScatterContribution: [
        { multiScatterOctaves: 0 },
        { inMainView: false, inSkyCapture: false },
      ],
      multiScatterOcclusion: [
        { multiScatterOctaves: 0 },
        { inMainView: false, inSkyCapture: false },
        { multiScatterContribution: 0, stormAmount: 0 },
      ],
      multiScatterEccentricity: [
        { multiScatterOctaves: 0 },
        { inMainView: false, inSkyCapture: false },
        { multiScatterContribution: 0 },
      ],
      phaseForwardAnisotropy: [
        { phaseBlend: 1 },
        { inMainView: false, inSkyCapture: false },
        { 'engine.cloudAtmosphericLights': false },
      ],
      phaseSecondAnisotropy: [
        { phaseBlend: 0 },
        { inMainView: false, inSkyCapture: false },
        { 'engine.cloudAtmosphericLights': false },
      ],
      phaseBlend: [
        { inMainView: false, inSkyCapture: false },
        { 'engine.cloudAtmosphericLights': false },
      ],
      groundContribution: [{ inMainView: false, inSkyCapture: false }],
      groundAlbedo: [{ groundContribution: false }, { inMainView: false, inSkyCapture: false }],
      sunTintPerSample: [{ 'sky.atmosphere': false }, { inMainView: false, inSkyCapture: false }],
      viewSamplesScale: [{ inMainView: false }],
      shadowSamplesScale: [
        { rayMarchVolumeShadow: false },
        { inMainView: false, inSkyCapture: false },
      ],
      shadowRayLengthKm: [
        { rayMarchVolumeShadow: false },
        { inMainView: false, inSkyCapture: false },
      ],
      marchLengthFrom: [{ inMainView: false, inSkyCapture: false }],
      marchLengthKm: [{ inMainView: false, inSkyCapture: false }],
      farthestEntryKm: [{ inMainView: false, inSkyCapture: false }],
      nearestStartKm: [{ inMainView: false, inSkyCapture: false }],
      opaqueBelow: [{ inMainView: false, inSkyCapture: false }],
      reflectionSamplesScale: [
        { inSkyCapture: false },
        { 'sky.skyLight': false },
        { 'sky.skyLight.realTimeCapture': false },
      ],
      reflectionShadowSamplesScale: [
        { inSkyCapture: false },
        { 'sky.skyLight': false },
        { 'sky.skyLight.realTimeCapture': false },
        { rayMarchVolumeShadow: false },
      ],
      hazeMieStartKm: [
        { 'sky.atmosphere': false },
        { 'engine.cloudAerialPerspective': false },
        { 'engine.cloudHighQualityAerial': true },
        { inMainView: false, inSkyCapture: false },
      ],
      hazeMieFadeKm: [
        { hazeRayleighStartKm: 0, hazeMieStartKm: 0 },
        { 'sky.atmosphere': false },
        { 'engine.cloudAerialPerspective': false },
        { 'engine.cloudHighQualityAerial': true },
        { inMainView: false, inSkyCapture: false },
      ],
      hazeRayleighStartKm: [
        { 'sky.atmosphere': false },
        { 'engine.cloudAerialPerspective': false },
        { 'engine.cloudHighQualityAerial': true },
        { inMainView: false, inSkyCapture: false },
      ],
      hazeRayleighFadeKm: [
        { hazeRayleighStartKm: 0, hazeMieStartKm: 0 },
        { 'sky.atmosphere': false },
        { 'engine.cloudAerialPerspective': false },
        { 'engine.cloudHighQualityAerial': true },
        { inMainView: false, inSkyCapture: false },
      ],
      inSkyCapture: [{ 'sky.skyLight': false }, { 'sky.skyLight.realTimeCapture': false }],
      alphaHole: [
        { 'engine.propagateAlpha': false, 'engine.primitiveAlphaHoldout': false },
        { inMainView: false },
      ],
    },
  },
}

/** The folded groups of each part, by id: the words each is read under. */
export const SKY_GROUPS = SKY_PARTS.flatMap(part =>
  LAYOUT[part].groups.map(group => ({ part, id: group.id })),
)

const partFields = (sky: Sky, part: SkyPartName): Record<string, unknown> =>
  fieldsOf(partsOf(sky)[part])

/** Whether one number stands where a condition asks: equal, or on the side of `'<= 0'`, `'>= 1'`. */
function matches(value: unknown, wanted: Held): boolean {
  if (typeof wanted === 'string') {
    const compare = /^(<=|>=) (-?[\d.]+)$/.exec(wanted)
    if (compare) {
      const edge = Number(compare[2])
      return typeof value === 'number' && (compare[1] === '<=' ? value <= edge : value >= edge)
    }
  }
  return wanted === null ? value === undefined || value === null : value === wanted
}

/** A field's value as the engine reads it: set, else its default; `name[1]` one number of it. */
function fieldValue(
  values: Record<string, unknown>,
  fields: Record<string, FieldSchema>,
  key: string,
) {
  const [name = key, index] = key.replace(']', '').split('[')
  const whole = values[name] ?? fields[name]?.default
  return index === undefined ? whole : Array.isArray(whole) ? whole[Number(index)] : undefined
}

type Reading = { schema: EngineSchema; sky: Sky; world: WorldFacts }

function conditionHolds(
  { schema, sky, world }: Reading,
  part: SkyPartName,
  key: string,
  wanted: Held,
): boolean {
  const [head, second, third] = key.split('.')
  if (head === 'engine' && second) return matches(world.setting(second), wanted)
  if (head === 'sky' && second) {
    const other = SKY_PARTS.find(one => one === second)
    if (!other) return false
    if (third === undefined) return world.skyHas(other) === wanted
    return matches(
      fieldValue(partFields(sky, other), boundedFields(`sky.${other}`, schema.sky[other]), third),
      wanted,
    )
  }
  return matches(
    fieldValue(partFields(sky, part), boundedFields(`sky.${part}`, schema.sky[part]), key),
    wanted,
  )
}

const entryHolds = (reading: Reading, part: SkyPartName, entry: Entries[number]) =>
  Object.entries(entry).every(([key, wanted]) => conditionHolds(reading, part, key, wanted))

/** The rows of a part that mean something as the sky and its modes stand, in order. */
function meaning(reading: Reading, part: SkyPartName, names: readonly string[]): string[] {
  const absent = LAYOUT[part].absent
  return names.filter(name => !absent?.[name]?.some(entry => entryHolds(reading, part, entry)))
}

const COMPARED = /^(<=|>=) (-?[\d.]+)$/

/** An entry's key as a name for the sentence: another part's row says whose it is. */
function neededName(part: SkyPartName, key: string): NeededName {
  const [head, second, third] = key.split('.')
  if (head === 'engine' && second) return { setting: second }
  const other = head === 'sky' ? SKY_PARTS.find(one => one === second) : undefined
  if (other && !third) return { key: `details.settings.skyParts.${other}` }
  const [field = key, index] = (other ? (third ?? key) : key).replace(']', '').split('[')
  return {
    field,
    scope: `sky.${other ?? part}`,
    ...(index === undefined ? undefined : { index: Number(index) }),
    ...(other && other !== part ? { part: other } : undefined),
  }
}

/** What frees a row an entry holds back: what every key of it asks, any one of them being enough. */
function needOf(sky: Sky, part: SkyPartName, entry: Entries[number]): Need {
  // A key at `null` waits on what no row sets, and an entry names what the person can do instead.
  const clauses = Object.entries(entry).filter(([, wanted]) => wanted !== null)
  const onlyParts = clauses.every(([key]) => key.split('.').length === 2 && key.startsWith('sky.'))
  if (onlyParts)
    return {
      parts: clauses.flatMap(([key]) => {
        const named = SKY_PARTS.find(one => one === key.split('.')[1])
        if (!named) return []
        // The part it depends on first: the switch of this one is greyed until then.
        return [skyPartWaitsOn(sky, named) ?? named]
      }),
    }
  const names = clauses.map(([key]) => neededName(part, key))
  const wanted = clauses.map(([, value]) => value)
  if (wanted.every(value => value === false)) return { turn: 'on', names }
  if (wanted.every(value => value === true)) return { turn: 'off', names }
  if (wanted.every(value => value === 0)) return { turn: 'raise', names, past: 0 }
  const [name] = names
  const [value] = wanted
  if (names.length === 1 && name) {
    const compared = typeof value === 'string' ? COMPARED.exec(value) : null
    if (compared)
      return { turn: compared[1] === '<=' ? 'raise' : 'lower', names, past: Number(compared[2]) }
    if (typeof value === 'number') return { turn: 'lower', names, past: value }
    if (typeof value === 'string') return { turn: 'away', names: [name], from: value }
  }
  return { turn: 'change', names }
}

/** The fewest steps first: a part of the sky, then a setting, then a row of this part. */
const stepOrder = (entry: Entries[number]) => {
  const keys = Object.keys(entry)
  if (keys.some(key => key.startsWith('sky.'))) return 0
  return keys.some(key => key.startsWith('engine.')) ? 1 : 2
}

/** What a row of a part waits on as things stand, none where it acts. */
function waitingOn(reading: Reading, part: SkyPartName, name: string): Need | undefined {
  const { idle } = LAYOUT[part]
  const holding = (fields: string) =>
    (idle[fields] ?? []).filter(entry => entryHolds(reading, part, entry))
  const entries = holding(name)
  // Never send the reader to a row that is itself greyed, while another way out is open.
  const open = entries.filter(entry =>
    Object.keys(entry).every(key => {
      const [own = key] = key.split('[')
      return key.includes('.') || holding(own).length === 0
    }),
  )
  const [first] = (open.length ? open : entries).toSorted((a, b) => stepOrder(a) - stepOrder(b))
  return first && needOf(reading.sky, part, first)
}

type SkyLayout = {
  rows: Record<string, FieldSchema>
  groups: { id: string; fields: Record<string, FieldSchema> }[]
  /** The rows that wait on something the person can turn on, each with what it waits on. */
  blocked: Readonly<Record<string, Need>>
}

const answered = new WeakMap<EngineSchema, Map<string, SkyLayout>>()

/**
 * What a part draws now. The same object for the same rows: a memoised form handed a new one at
 * each step of a scrub would redraw whole.
 */
export function skyLayout(
  schema: EngineSchema,
  part: SkyPartName,
  sky: Sky,
  world: WorldFacts,
): SkyLayout {
  const known = schema.sky[part]
  const layout = LAYOUT[part]
  const placed = new Set([
    ...layout.rows,
    ...layout.never,
    ...layout.groups.flatMap(group => group.fields),
  ])
  const reading = { schema, sky, world }
  // A field a newer engine adds has a row at once, as in the engine's own order.
  const rows = meaning(reading, part, [
    ...layout.rows,
    ...Object.keys(known).filter(name => !placed.has(name)),
  ]).filter(name => name in known)
  const groups = layout.groups.map(group => ({
    id: group.id,
    names: meaning(reading, part, group.fields).filter(name => name in known),
  }))
  const blocked = Object.fromEntries(
    [...rows, ...groups.flatMap(group => group.names)].flatMap(name => {
      const need = waitingOn(reading, part, name)
      return need ? [[name, need]] : []
    }),
  )
  const key = JSON.stringify([part, rows, groups, blocked])
  const pick = (names: readonly string[]) =>
    boundedFields(`sky.${part}`, Object.fromEntries(names.map(name => [name, known[name] ?? {}])))
  return kept(
    cachedOn(answered, schema, () => new Map()),
    key,
    () => ({
      rows: pick(rows),
      groups: groups
        .filter(group => group.names.length > 0)
        .map(group => ({ id: group.id, fields: pick(group.names) })),
      blocked,
    }),
  )
}
