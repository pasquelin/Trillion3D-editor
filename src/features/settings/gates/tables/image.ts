import { above, all, any, atLeast, below, differs, equals, not, off, on, post } from '../conditions'
import { reasonIn, type Gate } from '../gate'
import { BOUNCE_ON, RAY_TRACING_ON, TAA_ON } from './facts'

/**
 * Image and post-process: ambient occlusion, edge smoothing's temporal anti-aliasing, film, exposure,
 * color grading, bloom, motion blur and depth of field. A master on the world options is on the
 * World screen, the others on a Rendering screen; `post(...)` reads the level's post-process. Paths
 * are under `.engine/packages/`.
 */

const reason = reasonIn('image')

export const IMAGE_GATES: readonly Gate[] = [
  // Ambient occlusion, Rendering › Image Effects.
  // `sdk-core/src/contracts/ambientOcclusionOptions.ts`: `if (!bounce) return 'scene'`; `sdk-browser/src/session/world/settings.ts`: `bounce: flag(true, 'indirectLight'),`.
  {
    fields: [
      'ambientOcclusion',
      'ambientOcclusionIntensity',
      'ambientOcclusionStaticShare',
      'ambientOcclusionRadius',
      'ambientOcclusionRadiusInWorldSpace',
      'ambientOcclusionFadeDistance',
      'ambientOcclusionFadeRadius',
      'ambientOcclusionPower',
      'ambientOcclusionBias',
      'ambientOcclusionQuality',
      'ambientOcclusionMipBlend',
      'ambientOcclusionMipScale',
      'ambientOcclusionMipThreshold',
      'ambientOcclusionPassCount',
      'ambientOcclusionQualityCap',
      'ambientOcclusionCoarseLevelBias',
      'ambientOcclusionRadiusFactor',
      'ambientOcclusionAsCompute',
      'ambientOcclusionAsComputeSoftening',
      'ambientOcclusionAlgorithm',
      'ambientOcclusionHorizonNormals',
      'ambientOcclusionHorizonFilterWidth',
      'ambientOcclusionHorizonThickness',
      'ambientOcclusionHorizonRadius',
      'ambientOcclusionHorizonAngles',
      'ambientOcclusionHorizonPauseJitter',
      'ambientOcclusionHorizonDownsample',
      'ambientOcclusionHorizonTemporal',
      'ambientOcclusionHorizonSpatial',
      'ambientOcclusionHorizonBlend',
      'rayTracedAmbientOcclusion',
      'rayTracedAmbientOcclusionAllowed',
      'rayTracedAmbientOcclusionEnabled',
      'rayTracedAmbientOcclusionSamplesPerPixel',
      'rayTracedAmbientOcclusionPostProcessSamplesPerPixel',
      'rayTracedAmbientOcclusionRadius',
      'rayTracedAmbientOcclusionIntensity',
      'rayTracedAmbientOcclusionTwoSidedGeometry',
      'rayTracedAmbientOcclusionMaterials',
      'rayTracedAmbientOcclusionDenoiser',
      'rayTracedAmbientOcclusionDenoiserReconstructionSamples',
      'rayTracedAmbientOcclusionDenoiserPreConvolution',
      'rayTracedAmbientOcclusionDenoiserKernelSpreadFactor',
      'rayTracedAmbientOcclusionDenoiserTemporalAccumulation',
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionSamples',
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionKernelSpreadFactor',
    ],
    when: off('bounce'),
    reason: reason('aoBounceOff'),
  },
  // `sdk-core/src/contracts/ambientOcclusionOptions.ts`: `if (!bounce) return 'scene'` (bounce off, this setting is no longer read).
  { fields: ['ambientOcclusionWithViewProbes'], when: BOUNCE_ON, reason: reason('bounceOn') },
  // `sdk-core/src/contracts/ambientOcclusionOptions.ts`: `return settings.withViewProbes && !nearOcclusion ? 'probes' : 'none'`.
  {
    fields: ['ambientOcclusionWithViewProbes'],
    when: off('viewProbeNearOcclusion'),
    reason: reason('nearOcclusionOff'),
  },
  // `sdk-core/src/contracts/ambientOcclusionOptions.ts`: `if (!settings.enabled) return 'none'`.
  {
    fields: ['ambientOcclusionWithViewProbes'],
    when: on('ambientOcclusion'),
    reason: reason('aoOn'),
  },
  // `sdk-browser/src/lighting/ao/frame.ts`: `const method = traced ? state.rayTraced : state.method`; `sdk-core/src/contracts/ambientOcclusionOptions.ts`: `if (settings.rayTraced?.wanted) return bounce ? 'none' : 'scene'`.
  {
    fields: [
      'ambientOcclusion',
      'ambientOcclusionIntensity',
      'ambientOcclusionStaticShare',
      'ambientOcclusionRadius',
      'ambientOcclusionRadiusInWorldSpace',
      'ambientOcclusionFadeDistance',
      'ambientOcclusionFadeRadius',
      'ambientOcclusionPower',
      'ambientOcclusionBias',
      'ambientOcclusionQuality',
      'ambientOcclusionMipBlend',
      'ambientOcclusionMipScale',
      'ambientOcclusionMipThreshold',
      'ambientOcclusionPassCount',
      'ambientOcclusionQualityCap',
      'ambientOcclusionCoarseLevelBias',
      'ambientOcclusionRadiusFactor',
      'ambientOcclusionWithViewProbes',
      'ambientOcclusionAsCompute',
      'ambientOcclusionAsComputeSoftening',
      'ambientOcclusionAlgorithm',
      'ambientOcclusionHorizonNormals',
      'ambientOcclusionHorizonFilterWidth',
      'ambientOcclusionHorizonThickness',
      'ambientOcclusionHorizonRadius',
      'ambientOcclusionHorizonAngles',
      'ambientOcclusionHorizonPauseJitter',
      'ambientOcclusionHorizonDownsample',
      'ambientOcclusionHorizonTemporal',
      'ambientOcclusionHorizonSpatial',
      'ambientOcclusionHorizonBlend',
    ],
    when: not(
      all(
        any(
          equals('rayTracedAmbientOcclusion', 'on'),
          all(equals('rayTracedAmbientOcclusion', 'auto'), on('rayTracedAmbientOcclusionEnabled')),
        ),
        on('rayTracedAmbientOcclusionAllowed'),
        above('rayTracedAmbientOcclusionIntensity', 0),
      ),
    ),
    reason: reason('rtOff'),
  },
  // `sdk-core/src/contracts/ambientOcclusionOptions.ts`: `values.ambientOcclusion &&`.
  {
    fields: [
      'ambientOcclusionIntensity',
      'ambientOcclusionStaticShare',
      'ambientOcclusionRadius',
      'ambientOcclusionRadiusInWorldSpace',
      'ambientOcclusionFadeDistance',
      'ambientOcclusionFadeRadius',
      'ambientOcclusionPower',
      'ambientOcclusionBias',
      'ambientOcclusionQuality',
      'ambientOcclusionMipBlend',
      'ambientOcclusionMipScale',
      'ambientOcclusionMipThreshold',
      'ambientOcclusionPassCount',
      'ambientOcclusionQualityCap',
      'ambientOcclusionCoarseLevelBias',
      'ambientOcclusionRadiusFactor',
      'ambientOcclusionWithViewProbes',
      'ambientOcclusionAsCompute',
      'ambientOcclusionAsComputeSoftening',
      'ambientOcclusionAlgorithm',
      'ambientOcclusionHorizonNormals',
      'ambientOcclusionHorizonFilterWidth',
      'ambientOcclusionHorizonThickness',
      'ambientOcclusionHorizonRadius',
      'ambientOcclusionHorizonAngles',
      'ambientOcclusionHorizonPauseJitter',
      'ambientOcclusionHorizonDownsample',
      'ambientOcclusionHorizonTemporal',
      'ambientOcclusionHorizonSpatial',
      'ambientOcclusionHorizonBlend',
    ],
    when: on('ambientOcclusion'),
    reason: reason('aoOn'),
  },
  // `sdk-core/src/contracts/ambientOcclusionOptions.ts`: `values.ambientOcclusionIntensity > 0 &&`.
  {
    fields: [
      'ambientOcclusionStaticShare',
      'ambientOcclusionRadius',
      'ambientOcclusionRadiusInWorldSpace',
      'ambientOcclusionFadeDistance',
      'ambientOcclusionFadeRadius',
      'ambientOcclusionPower',
      'ambientOcclusionBias',
      'ambientOcclusionQuality',
      'ambientOcclusionMipBlend',
      'ambientOcclusionMipScale',
      'ambientOcclusionMipThreshold',
      'ambientOcclusionPassCount',
      'ambientOcclusionQualityCap',
      'ambientOcclusionCoarseLevelBias',
      'ambientOcclusionRadiusFactor',
      'ambientOcclusionWithViewProbes',
      'ambientOcclusionAsCompute',
      'ambientOcclusionAsComputeSoftening',
      'ambientOcclusionAlgorithm',
      'ambientOcclusionHorizonNormals',
      'ambientOcclusionHorizonFilterWidth',
      'ambientOcclusionHorizonThickness',
      'ambientOcclusionHorizonRadius',
      'ambientOcclusionHorizonAngles',
      'ambientOcclusionHorizonPauseJitter',
      'ambientOcclusionHorizonDownsample',
      'ambientOcclusionHorizonTemporal',
      'ambientOcclusionHorizonSpatial',
      'ambientOcclusionHorizonBlend',
    ],
    when: above('ambientOcclusionIntensity', 0),
    reason: reason('aoIntensity'),
  },
  // `sdk-core/src/contracts/rayTracedAmbientOcclusionOptions.ts`: `gatedFlag('rayTracedAmbientOcclusionAllowed', true, 'rayTracingAllowed'),`; `sdk-core/src/contracts/settingRules.ts`: `return rule.kind === 'flag' && rule.gatedBy !== undefined && held[rule.gatedBy] === false`.
  {
    fields: ['rayTracedAmbientOcclusionAllowed'],
    when: RAY_TRACING_ON,
    reason: reason('rtEnable'),
  },
  // `sdk-core/src/contracts/rayTracedAmbientOcclusionOptions.ts`: `const on = mode === 'auto' ? values.rayTracedAmbientOcclusionEnabled : mode === 'on'`.
  {
    fields: ['rayTracedAmbientOcclusionEnabled'],
    when: equals('rayTracedAmbientOcclusion', 'auto'),
    reason: reason('rtModeAuto'),
  },
  // `sdk-core/src/contracts/rayTracedAmbientOcclusionOptions.ts`: `const on = mode === 'auto' ? values.rayTracedAmbientOcclusionEnabled : mode === 'on'`.
  {
    fields: [
      'rayTracedAmbientOcclusionAllowed',
      'rayTracedAmbientOcclusionSamplesPerPixel',
      'rayTracedAmbientOcclusionPostProcessSamplesPerPixel',
      'rayTracedAmbientOcclusionRadius',
      'rayTracedAmbientOcclusionIntensity',
      'rayTracedAmbientOcclusionTwoSidedGeometry',
      'rayTracedAmbientOcclusionMaterials',
      'rayTracedAmbientOcclusionDenoiser',
      'rayTracedAmbientOcclusionDenoiserReconstructionSamples',
      'rayTracedAmbientOcclusionDenoiserPreConvolution',
      'rayTracedAmbientOcclusionDenoiserKernelSpreadFactor',
      'rayTracedAmbientOcclusionDenoiserTemporalAccumulation',
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionSamples',
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionKernelSpreadFactor',
    ],
    when: differs('rayTracedAmbientOcclusion', 'off'),
    reason: reason('rtModeNotOff'),
  },
  // `sdk-core/src/contracts/rayTracedAmbientOcclusionOptions.ts`: `const on = mode === 'auto' ? values.rayTracedAmbientOcclusionEnabled : mode === 'on'`; `sdk-browser/src/lighting/ao/frame.ts`: `const traced = state.settings.rayTraced.wanted ? rayTracedAoStage(rt) : undefined`.
  {
    fields: [
      'rayTracedAmbientOcclusionAllowed',
      'rayTracedAmbientOcclusionSamplesPerPixel',
      'rayTracedAmbientOcclusionPostProcessSamplesPerPixel',
      'rayTracedAmbientOcclusionRadius',
      'rayTracedAmbientOcclusionIntensity',
      'rayTracedAmbientOcclusionTwoSidedGeometry',
      'rayTracedAmbientOcclusionMaterials',
      'rayTracedAmbientOcclusionDenoiser',
      'rayTracedAmbientOcclusionDenoiserReconstructionSamples',
      'rayTracedAmbientOcclusionDenoiserPreConvolution',
      'rayTracedAmbientOcclusionDenoiserKernelSpreadFactor',
      'rayTracedAmbientOcclusionDenoiserTemporalAccumulation',
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionSamples',
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionKernelSpreadFactor',
    ],
    when: any(equals('rayTracedAmbientOcclusion', 'on'), on('rayTracedAmbientOcclusionEnabled')),
    reason: reason('rtOn'),
  },
  // `sdk-core/src/contracts/rayTracedAmbientOcclusionOptions.ts`: `values.rayTracedAmbientOcclusionAllowed && on && values.rayTracedAmbientOcclusionIntensity > 0`.
  {
    fields: [
      'rayTracedAmbientOcclusionSamplesPerPixel',
      'rayTracedAmbientOcclusionPostProcessSamplesPerPixel',
      'rayTracedAmbientOcclusionRadius',
      'rayTracedAmbientOcclusionIntensity',
      'rayTracedAmbientOcclusionTwoSidedGeometry',
      'rayTracedAmbientOcclusionMaterials',
      'rayTracedAmbientOcclusionDenoiser',
      'rayTracedAmbientOcclusionDenoiserReconstructionSamples',
      'rayTracedAmbientOcclusionDenoiserPreConvolution',
      'rayTracedAmbientOcclusionDenoiserKernelSpreadFactor',
      'rayTracedAmbientOcclusionDenoiserTemporalAccumulation',
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionSamples',
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionKernelSpreadFactor',
    ],
    when: on('rayTracedAmbientOcclusionAllowed'),
    reason: reason('rtAllowed'),
  },
  // `sdk-core/src/contracts/rayTracedAmbientOcclusionOptions.ts`: `values.rayTracedAmbientOcclusionAllowed && on && values.rayTracedAmbientOcclusionIntensity > 0`.
  {
    // Not `…Allowed`, which `…Intensity` already waits on: neither could be turned back on.
    fields: [
      'rayTracedAmbientOcclusionSamplesPerPixel',
      'rayTracedAmbientOcclusionPostProcessSamplesPerPixel',
      'rayTracedAmbientOcclusionRadius',
      'rayTracedAmbientOcclusionTwoSidedGeometry',
      'rayTracedAmbientOcclusionMaterials',
      'rayTracedAmbientOcclusionDenoiser',
      'rayTracedAmbientOcclusionDenoiserReconstructionSamples',
      'rayTracedAmbientOcclusionDenoiserPreConvolution',
      'rayTracedAmbientOcclusionDenoiserKernelSpreadFactor',
      'rayTracedAmbientOcclusionDenoiserTemporalAccumulation',
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionSamples',
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionKernelSpreadFactor',
    ],
    when: above('rayTracedAmbientOcclusionIntensity', 0),
    reason: reason('rtIntensity'),
  },
  // `sdk-core/src/contracts/rayTracedAmbientOcclusionOptions.ts`: `values.rayTracedAmbientOcclusionSamplesPerPixel >= 0`.
  {
    fields: ['rayTracedAmbientOcclusionPostProcessSamplesPerPixel'],
    when: below('rayTracedAmbientOcclusionSamplesPerPixel', 0),
    reason: reason('rtSamplesReset'),
  },
  // `sdk-browser/src/lighting/ao/rayTraced/rayTracedAoDenoise.ts`: `if (!options.denoiser || options.samples <= 0) {`.
  {
    fields: [
      'rayTracedAmbientOcclusionDenoiserReconstructionSamples',
      'rayTracedAmbientOcclusionDenoiserPreConvolution',
      'rayTracedAmbientOcclusionDenoiserKernelSpreadFactor',
      'rayTracedAmbientOcclusionDenoiserTemporalAccumulation',
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionSamples',
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionKernelSpreadFactor',
    ],
    when: on('rayTracedAmbientOcclusionDenoiser'),
    reason: reason('rtDenoiserOn'),
  },
  // `sdk-browser/src/lighting/shadows/denoise/shadowDenoiseFrame.ts`: `const convolve = settings.historyConvolutionSamples > 1`.
  {
    fields: ['rayTracedAmbientOcclusionDenoiserHistoryConvolutionKernelSpreadFactor'],
    when: above('rayTracedAmbientOcclusionDenoiserHistoryConvolutionSamples', 1),
    reason: reason('rtHistorySamples'),
  },
  // `sdk-browser/src/lighting/ao/frame.ts`: `settings.method === 'horizon' ? horizonMethod(settings, history) : discMethod(settings)`.
  {
    fields: [
      'ambientOcclusionHorizonNormals',
      'ambientOcclusionHorizonFilterWidth',
      'ambientOcclusionHorizonThickness',
      'ambientOcclusionHorizonRadius',
      'ambientOcclusionHorizonAngles',
      'ambientOcclusionHorizonPauseJitter',
      'ambientOcclusionHorizonDownsample',
      'ambientOcclusionHorizonTemporal',
      'ambientOcclusionHorizonSpatial',
      'ambientOcclusionHorizonBlend',
    ],
    when: equals('ambientOcclusionAlgorithm', 'horizon'),
    reason: reason('aoMethodHorizon'),
  },
  // `sdk-browser/src/lighting/ao/horizon/plan.ts`: `if (settings.spatial)`.
  {
    fields: ['ambientOcclusionHorizonFilterWidth'],
    when: on('ambientOcclusionHorizonSpatial'),
    reason: reason('horizonSpatialOn'),
  },
  // `sdk-browser/src/lighting/ao/horizon/plan.ts`: `if (settings.temporal)`.
  {
    fields: ['ambientOcclusionHorizonBlend'],
    when: on('ambientOcclusionHorizonTemporal'),
    reason: reason('horizonTemporalOn'),
  },
  // `sdk-browser/src/lighting/ao/discFrame.ts`: `writeAoParams(words, pass, settings, image, terms)`, called by `discMethod` only, never by the horizon method.
  {
    fields: [
      'ambientOcclusionBias',
      'ambientOcclusionMipBlend',
      'ambientOcclusionMipScale',
      'ambientOcclusionMipThreshold',
      'ambientOcclusionCoarseLevelBias',
      'ambientOcclusionRadiusInWorldSpace',
      'ambientOcclusionAsCompute',
      'ambientOcclusionAsComputeSoftening',
    ],
    when: equals('ambientOcclusionAlgorithm', 'disc'),
    reason: reason('aoMethodDisc'),
  },
  // `sdk-browser/src/lighting/ao/discFrame.ts`: `const smoothed = settings.compute && settings.computeSmooth ? planOf(settings, true) : plain`.
  {
    fields: ['ambientOcclusionAsComputeSoftening'],
    when: above('ambientOcclusionAsCompute', 0),
    reason: reason('computeOn'),
  },
  // `sdk-browser/src/lighting/ao/discFrame.ts`: `const chosen = (accumulates: boolean) => (accumulates ? plain : smoothed)`; `sdk-browser/src/lighting/ao/frame.ts`: `image.accumulates = !!rt.gpu.temporal?.frame.active`.
  {
    fields: ['ambientOcclusionAsComputeSoftening'],
    when: equals('temporalAntialiasing', 'off'),
    reason: reason('taaOffFirst'),
  },
  // `sdk-browser/src/lighting/ao/plan.ts`: `if (levels <= 1)` (the compute pass draws one resolution).
  {
    fields: [
      'ambientOcclusionMipBlend',
      'ambientOcclusionMipScale',
      'ambientOcclusionMipThreshold',
    ],
    when: equals('ambientOcclusionAsCompute', 0),
    reason: reason('computeZero'),
  },
  // `sdk-browser/src/lighting/ao/plan.ts`: `if (levels <= 1)`; `sdk-core/src/contracts/ambientOcclusionOptions.ts`: `? Math.min(levels < 0 ? 1 : levels, 1)`.
  {
    fields: [
      'ambientOcclusionMipBlend',
      'ambientOcclusionMipScale',
      'ambientOcclusionMipThreshold',
    ],
    when: any(atLeast('ambientOcclusionPassCount', 2), above('ambientOcclusionQuality', 35)),
    reason: reason('levelsTwo'),
  },
  // `sdk-core/src/contracts/ambientOcclusionOptions.ts`: `maxQuality < 0 ? -maxQuality : Math.min(maxQuality, quality)`.
  {
    fields: ['ambientOcclusionQuality'],
    when: atLeast('ambientOcclusionQualityCap', 0),
    reason: reason('maxQualityNotNegative'),
  },

  // Temporal antialiasing, Rendering › Edge Smoothing.
  // `sdk-browser/src/post/taa/frame.ts`: `const active = taaRuns(rt)`; `sdk-browser/src/frame/loop/everyImage.ts`: `if (!taaRuns(rt) || !frame) return false`.
  {
    fields: [
      'temporalResurrection',
      'temporalReprojectionField',
      'temporalShadingRejectionFlickering',
      'temporalShadingRejectionMode',
      'temporalThinGeometry',
      'temporalResurrectionFrames',
      'temporalResurrectionInterval',
      'temporalReprojectionFieldSpeed',
      'temporalWaveOps',
      'temporalWaveSize',
      'temporalHalfPrecision',
      'temporalHistoryValidityBilinear',
      'temporalHistorySampleCount',
      'temporalShadingRejectionSampleCount',
      'temporalVelocityWeightClampingSampleCount',
      'temporalVelocityWeightClampingPixelSpeed',
      'temporalFlickeringPeriod',
      'temporalFlickeringAdjustToFrameRate',
      'temporalFlickeringFrameRateCap',
      'temporalFlickeringMaxParallaxVelocity',
      'temporalShadingExposureOffset',
      'temporalThinGeometryErrorMultiplier',
      'temporalThinGeometryMinKeepLineContrast',
      'temporalThinGeometryLineFadeRate',
      'temporalThinGeometryLineFadeRateInsideRegion',
      'temporalThinGeometryLineWeight',
      'temporalThinGeometryMaxRelaxationWeight',
      'temporalThinGeometryRejectTranslucency',
      'temporalThinGeometryShadingRange',
      'temporalThinGeometryAntiFlickering',
    ],
    when: TAA_ON,
    reason: reason('taaOn'),
  },
  // `sdk-browser/src/post/effects/webgpuMotionBlur.ts`: `input.halfInput = settings.motionBlurHalfResolutionInput && frame.resolved`.
  {
    fields: ['motionBlurHalfResolutionInput'],
    when: TAA_ON,
    reason: reason('taaOn'),
  },
  // `sdk-browser/src/frame/render/effectsFrame.ts`: `const accumulates = before && !!state?.active && !!velocity`.
  {
    fields: [
      'depthOfFieldTemporalQuality',
      'depthOfFieldBilateralStrength',
      'depthOfFieldTemporalCurrentWeight',
    ],
    when: TAA_ON,
    reason: reason('taaOn'),
  },
  // `sdk-browser/src/frame/render/encodeMarkedDepth.ts`: `aheadTaaImage(rt, ahead, offset) && readMarkedDepthSetting(rt, 'markedDepthTemporalAAJitter')`.
  {
    fields: ['markedDepthTemporalAAJitter'],
    when: TAA_ON,
    reason: reason('taaOn'),
  },
  // `sdk-browser/src/frame/render/encodeMarkedDepth.ts`: `const wanted = !!device && mode !== 0 && offsets.askingMarkedDepth().size > 0`.
  {
    fields: ['markedDepthTemporalAAJitter'],
    when: differs('markedDepth', 0),
    reason: reason('markedDepthNotZero'),
  },
  // `sdk-browser/src/post/taa/historyFrames.ts`: `if (!resurrects) return SINGLE_FRAME`.
  {
    fields: ['temporalResurrectionFrames', 'temporalResurrectionInterval'],
    when: differs('temporalResurrection', 'off'),
    reason: reason('resurrectionOn'),
  },
  // `sdk-browser/src/post/taa/view.ts`: `packed[T.fraction + 3] = terms?.field ? 1 : 0`.
  {
    fields: ['temporalReprojectionFieldSpeed'],
    when: differs('temporalReprojectionField', 'off'),
    reason: reason('reprojectionFieldOn'),
  },
  // `sdk-browser/src/post/taa/view.ts`: `knobs.flicker && settings.temporalFlickeringPeriod > 0`.
  {
    fields: [
      'temporalShadingRejectionMode',
      'temporalFlickeringPeriod',
      'temporalFlickeringAdjustToFrameRate',
      'temporalFlickeringFrameRateCap',
      'temporalFlickeringMaxParallaxVelocity',
      'temporalThinGeometryAntiFlickering',
    ],
    when: differs('temporalShadingRejectionFlickering', 'off'),
    reason: reason('flickerOn'),
  },
  // `sdk-browser/src/post/taa/view.ts`: `knobs.flicker && settings.temporalFlickeringPeriod > 0`.
  {
    fields: [
      'temporalFlickeringAdjustToFrameRate',
      'temporalFlickeringFrameRateCap',
      'temporalFlickeringMaxParallaxVelocity',
    ],
    when: above('temporalFlickeringPeriod', 0),
    reason: reason('flickerPeriod'),
  },
  // `sdk-browser/src/post/taa/flickerRates.ts`: `settings.temporalFlickeringAdjustToFrameRate && intervalMs !== null && intervalMs > 0`.
  {
    fields: ['temporalFlickeringFrameRateCap'],
    when: on('temporalFlickeringAdjustToFrameRate'),
    reason: reason('flickerAdjustOn'),
  },
  // `sdk-browser/src/post/taa/waveOps.ts`: `if (!waveOps || !device.features.has('subgroups')) return undefined`.
  { fields: ['temporalWaveSize'], when: on('temporalWaveOps'), reason: reason('waveOpsOn') },
  // `sdk-browser/src/post/taa/analysis.ts`: `if ((name === 'thin' || name === 'relaxation') && !work.thin) continue`.
  {
    fields: [
      'temporalThinGeometryErrorMultiplier',
      'temporalThinGeometryMinKeepLineContrast',
      'temporalThinGeometryLineFadeRate',
      'temporalThinGeometryLineFadeRateInsideRegion',
      'temporalThinGeometryLineWeight',
      'temporalThinGeometryMaxRelaxationWeight',
      'temporalThinGeometryRejectTranslucency',
      'temporalThinGeometryShadingRange',
      'temporalThinGeometryAntiFlickering',
    ],
    when: on('temporalThinGeometry'),
    reason: reason('thinOn'),
  },

  // Film, Rendering › Image Effects.
  // `sdk-browser/src/post/finish/filmParams.ts`: `const strength = film.tonemapperQuality < GRAIN_LEAST_QUALITY ? 0 : film.filmGrainIntensity`.
  {
    fields: [
      'filmGrainIntensity',
      'filmGrainIntensityShadows',
      'filmGrainIntensityMidtones',
      'filmGrainIntensityHighlights',
      'filmGrainShadowsMax',
      'filmGrainHighlightsMin',
      'filmGrainHighlightsMax',
      'filmGrainScaleX',
      'filmGrainScaleY',
      'filmGrainLoopLength',
    ],
    when: atLeast('tonemapperQuality', 4),
    reason: reason('qualityFour'),
  },
  // `sdk-browser/src/post/finish/filmParams.ts`: `if (input.grain) writeGrain(words, input)`.
  {
    fields: [
      'filmGrainIntensityShadows',
      'filmGrainIntensityMidtones',
      'filmGrainIntensityHighlights',
      'filmGrainShadowsMax',
      'filmGrainHighlightsMin',
      'filmGrainHighlightsMax',
      'filmGrainScaleX',
      'filmGrainScaleY',
      'filmGrainLoopLength',
    ],
    when: above('filmGrainIntensity', 0),
    reason: reason('grainAbove'),
  },
  // `sdk-browser/src/post/finish/filmParams.ts`: `film.tonemapperQuality < VIGNETTE_LEAST_QUALITY ? 0 : vignette`.
  {
    fields: [
      'vignetteType',
      'vignetteColorRed',
      'vignetteColorGreen',
      'vignetteColorBlue',
      'vignetteCenterX',
      'vignetteCenterY',
      'vignetteSizeX',
      'vignetteSizeY',
      'vignetteSoftness',
    ],
    when: atLeast('tonemapperQuality', 2),
    reason: reason('qualityTwo'),
  },
  // `sdk-browser/src/post/finish/finishWgsl.ts`: `if(finish.look.x>0.0){value=vec4f(value.rgb*vignetteMask(uv),value.a);}` (the level's `post.vignette` is the strength).
  {
    fields: [
      'vignetteType',
      'vignetteColorRed',
      'vignetteColorGreen',
      'vignetteColorBlue',
      'vignetteCenterX',
      'vignetteCenterY',
      'vignetteSizeX',
      'vignetteSizeY',
      'vignetteSoftness',
    ],
    when: post('vignette', { above: 0 }),
    reason: reason('levelVignetteZero'),
  },
  // `sdk-browser/src/post/finish/finishWgsl.ts`: `if(finish.screen.z==0.0){` (the oval branch).
  {
    fields: ['vignetteSizeX', 'vignetteSizeY', 'vignetteSoftness'],
    when: equals('vignetteType', 'oval'),
    reason: reason('vignetteOval'),
  },
  // `sdk-browser/src/post/finish/filmParams.ts`: `const intensity = film.chromaticAberrationQuality === 'off' ? 0 : film.chromaticAberration`.
  {
    fields: ['chromaticAberration', 'chromaticAberrationStartOffset'],
    when: equals('chromaticAberrationQuality', 'high'),
    reason: reason('caQualityHigh'),
  },
  // `sdk-browser/src/post/finish/filmParams.ts`: `export const fringeOn = (film: FilmValues) => fringeIntensity(film) > FRINGE_LEAST`.
  {
    fields: ['chromaticAberrationStartOffset'],
    when: above('chromaticAberration', 0.01),
    reason: reason('caAbove'),
  },
  // `sdk-core/src/contracts/filmOptions.ts`: `) => film.propagateAlpha && film.primitiveAlphaHoldout`.
  {
    fields: ['primitiveAlphaHoldout', 'translucentHoldoutStage'],
    when: on('propagateAlpha'),
    reason: reason('propagateAlphaOn'),
  },
  // `sdk-browser/src/frame/prepare/alphaHoldout.ts`: `holdoutOn(rt) ||`.
  {
    fields: ['translucentHoldoutStage'],
    when: on('primitiveAlphaHoldout'),
    reason: reason('holdoutOn'),
  },

  // Exposure, Rendering › View Distance. The level's own exposure is set in the level's post-process.
  // `sdk-browser/src/post/exposure/applied.ts`: `return exposure === 'auto'` (a number goes to `fixedExposure`).
  {
    fields: [
      'exposureMethod',
      'exposureBias',
      'exposureApplyPhysicalCamera',
      'exposureCameraShutterSpeed',
      'exposureCameraIso',
      'exposureMinBrightness',
      'exposureMaxBrightness',
      'exposureSpeedUp',
      'exposureSpeedDown',
      'exposureTransitionDistance',
      'exposureBlackBucketWeight',
      'exposureLowPercent',
      'exposureHighPercent',
    ],
    when: post('exposure', { equals: 'auto' }),
    reason: reason('levelExposureFixed'),
  },
  // `sdk-browser/src/post/exposure/frame.ts`: `exposureSettings(rt).exposureMethod !== 'manual'`; `sdk-browser/src/post/exposure/applied.ts`: `? manualExposure(settings, exposureCurveOf(rt), lensApertureOf(rt), held, contrastTablesOf(rt))`.
  {
    fields: ['exposureApplyPhysicalCamera', 'exposureCameraShutterSpeed', 'exposureCameraIso'],
    when: equals('exposureMethod', 'manual'),
    reason: reason('exposureManual'),
  },
  // `sdk-core/src/contracts/exposureManual.ts`: `const ev100 = settings.exposureApplyPhysicalCamera ? cameraEv100(settings, aperture) : 0`.
  {
    fields: ['exposureCameraShutterSpeed', 'exposureCameraIso'],
    when: on('exposureApplyPhysicalCamera'),
    reason: reason('physicalCameraOn'),
  },
  // `sdk-browser/src/post/exposure/frame.ts`: `exposureSettings(rt).exposureMethod !== 'manual'` (the meter is written by `meter.encode` only).
  {
    fields: [
      'exposureMinBrightness',
      'exposureMaxBrightness',
      'exposureSpeedUp',
      'exposureSpeedDown',
      'exposureTransitionDistance',
      'exposureBlackBucketWeight',
    ],
    when: differs('exposureMethod', 'manual'),
    reason: reason('exposureMetered'),
  },
  // `sdk-browser/src/post/exposure/meterWgsl.ts`: `if(basic){mean=basicMean();}else{mean=histogramMean();}`.
  {
    fields: ['exposureLowPercent', 'exposureHighPercent'],
    when: equals('exposureMethod', 'histogram'),
    reason: reason('exposureHistogram'),
  },
  // `sdk-browser/src/post/exposure/meterParams.ts`: `const reading = luminanceReading(settings)`; `sdk-browser/src/post/finish/finishParams.ts`: `const reading = luminanceReading(settings)`.
  {
    fields: ['exposureHistogramLogMin', 'exposureHistogramLogMax', 'exposureLuminanceMethod'],
    when: any(
      all(differs('exposureMethod', 'manual'), post('exposure', { equals: 'auto' })),
      any(
        differs('localExposureHighlightContrast', 1),
        differs('localExposureShadowContrast', 1),
        differs('localExposureDetailStrength', 1),
      ),
    ),
    reason: reason('meteredOrLocal'),
  },
  // `sdk-browser/src/post/exposure/meterParams.ts`: `moved(settings.localExposureHighlightContrast) ||`; `sdk-browser/src/post/finish/frame.ts`: `wanted(rt) && localExposureOn(settings, localCurvesSet(rt)) && localProgramsReady(device)`.
  {
    fields: [
      'localExposureBlurBlend',
      'localExposureBlurSize',
      'localExposureMiddleGreyBias',
      'localExposureHighlightThreshold',
      'localExposureShadowThreshold',
      'localExposureHighlightThresholdStrength',
      'localExposureShadowThresholdStrength',
    ],
    when: any(
      differs('localExposureHighlightContrast', 1),
      differs('localExposureShadowContrast', 1),
      differs('localExposureDetailStrength', 1),
    ),
    reason: reason('localExposureOn'),
  },
  // `sdk-browser/src/post/effects/bloom/bloomGaussian.ts`: `const local = post.local && settings.bloomFollowsLocalExposure`.
  {
    fields: ['bloomFollowsLocalExposure'],
    when: any(
      differs('localExposureHighlightContrast', 1),
      differs('localExposureShadowContrast', 1),
      differs('localExposureDetailStrength', 1),
    ),
    reason: reason('localExposureOn'),
  },
  // `sdk-browser/src/post/finish/frame.ts`: `settings.localExposureBlurBlend > 0,`.
  {
    fields: ['localExposureBlurSize'],
    when: above('localExposureBlurBlend', 0),
    reason: reason('localBlurBlend'),
  },
  // `sdk-browser/src/post/exposure/localLogWgsl.ts`: `return grey+shift+centred*scale;` (at contrast 1 the threshold changes nothing).
  {
    fields: ['localExposureHighlightThreshold'],
    when: differs('localExposureHighlightContrast', 1),
    reason: reason('highlightContrastNotOne'),
  },
  // `sdk-browser/src/post/exposure/localLogWgsl.ts`: `return grey+shift+centred*scale;` (at contrast 1 the threshold changes nothing).
  {
    fields: ['localExposureShadowThreshold'],
    when: differs('localExposureShadowContrast', 1),
    reason: reason('shadowContrastNotOne'),
  },
  // `sdk-browser/src/post/exposure/localLogWgsl.ts`: `let kept=select(min(0.0,centred+threshold),max(0.0,centred-threshold),high);`.
  {
    fields: ['localExposureHighlightThresholdStrength'],
    when: above('localExposureHighlightThreshold', 0),
    reason: reason('highlightThresholdAbove'),
  },
  // `sdk-browser/src/post/exposure/localLogWgsl.ts`: `let kept=select(min(0.0,centred+threshold),max(0.0,centred-threshold),high);`.
  {
    fields: ['localExposureShadowThresholdStrength'],
    when: above('localExposureShadowThreshold', 0),
    reason: reason('shadowThresholdAbove'),
  },
  // `sdk-browser/src/post/exposure/pre.ts`: `if (!settings.preExposure || !litImageShown(rt) || !rt.views.active.overrides.post) return 1`.
  { fields: ['forcedPreExposure'], when: on('preExposure'), reason: reason('preExposureOn') },

  // Color grading, Rendering › Image Effects. The level's display curve is set in the level's post-process.
  // `sdk-browser/src/lighting/toneBakeParams.ts`: `values.applyColorGrading ? values : Object.assign(defaulted, values, SWITCHED)`.
  {
    fields: [
      'tonemappingMethod',
      'filmSlope',
      'filmToe',
      'filmShoulder',
      'filmBlackClip',
      'filmWhiteClip',
      'blueCorrection',
      'expandGamut',
      'toneCurveAmount',
      'temperatureType',
      'whiteTemperature',
      'whiteTint',
      'colorCorrectionShadowsMax',
      'colorCorrectionHighlightsMin',
      'colorCorrectionHighlightsMax',
      'colorSaturationRed',
      'colorSaturationGreen',
      'colorSaturationBlue',
      'colorSaturationMaster',
      'colorContrastRed',
      'colorContrastGreen',
      'colorContrastBlue',
      'colorContrastMaster',
      'colorGammaRed',
      'colorGammaGreen',
      'colorGammaBlue',
      'colorGammaMaster',
      'colorGainRed',
      'colorGainGreen',
      'colorGainBlue',
      'colorGainMaster',
      'colorOffsetRed',
      'colorOffsetGreen',
      'colorOffsetBlue',
      'colorOffsetMaster',
      'colorSaturationShadowsRed',
      'colorSaturationShadowsGreen',
      'colorSaturationShadowsBlue',
      'colorSaturationShadowsMaster',
      'colorContrastShadowsRed',
      'colorContrastShadowsGreen',
      'colorContrastShadowsBlue',
      'colorContrastShadowsMaster',
      'colorGammaShadowsRed',
      'colorGammaShadowsGreen',
      'colorGammaShadowsBlue',
      'colorGammaShadowsMaster',
      'colorGainShadowsRed',
      'colorGainShadowsGreen',
      'colorGainShadowsBlue',
      'colorGainShadowsMaster',
      'colorOffsetShadowsRed',
      'colorOffsetShadowsGreen',
      'colorOffsetShadowsBlue',
      'colorOffsetShadowsMaster',
      'colorSaturationMidtonesRed',
      'colorSaturationMidtonesGreen',
      'colorSaturationMidtonesBlue',
      'colorSaturationMidtonesMaster',
      'colorContrastMidtonesRed',
      'colorContrastMidtonesGreen',
      'colorContrastMidtonesBlue',
      'colorContrastMidtonesMaster',
      'colorGammaMidtonesRed',
      'colorGammaMidtonesGreen',
      'colorGammaMidtonesBlue',
      'colorGammaMidtonesMaster',
      'colorGainMidtonesRed',
      'colorGainMidtonesGreen',
      'colorGainMidtonesBlue',
      'colorGainMidtonesMaster',
      'colorOffsetMidtonesRed',
      'colorOffsetMidtonesGreen',
      'colorOffsetMidtonesBlue',
      'colorOffsetMidtonesMaster',
      'colorSaturationHighlightsRed',
      'colorSaturationHighlightsGreen',
      'colorSaturationHighlightsBlue',
      'colorSaturationHighlightsMaster',
      'colorContrastHighlightsRed',
      'colorContrastHighlightsGreen',
      'colorContrastHighlightsBlue',
      'colorContrastHighlightsMaster',
      'colorGammaHighlightsRed',
      'colorGammaHighlightsGreen',
      'colorGammaHighlightsBlue',
      'colorGammaHighlightsMaster',
      'colorGainHighlightsRed',
      'colorGainHighlightsGreen',
      'colorGainHighlightsBlue',
      'colorGainHighlightsMaster',
      'colorOffsetHighlightsRed',
      'colorOffsetHighlightsGreen',
      'colorOffsetHighlightsBlue',
      'colorOffsetHighlightsMaster',
    ],
    when: on('applyColorGrading'),
    reason: reason('gradingOn'),
  },
  // `sdk-browser/src/lighting/toneBakeWgsl.ts`: `if(rank==${TONE_MAPPING_RANK.filmic}u){` (the level's `post.toneMapping` is the curve).
  {
    fields: [
      'tonemappingMethod',
      'acesSceneColourGain',
      'acesVersion',
      'acesGamutCompression',
      'filmSlope',
      'filmToe',
      'filmShoulder',
      'filmBlackClip',
      'filmWhiteClip',
      'blueCorrection',
      'expandGamut',
      'toneCurveAmount',
      'colorMin',
      'colorMid',
      'colorMax',
      'displayGamma',
    ],
    when: post('toneMapping', { equals: 'filmic' }),
    reason: reason('levelCurveNone'),
  },
  // `sdk-browser/src/lighting/toneBakeWgsl.ts`: `if(b.aces.x!=0.0){` (under ACES the filmic branch does not run).
  {
    fields: [
      'filmSlope',
      'filmToe',
      'filmShoulder',
      'filmBlackClip',
      'filmWhiteClip',
      'blueCorrection',
      'toneCurveAmount',
      'colorMin',
      'colorMid',
      'colorMax',
      'displayGamma',
    ],
    when: equals('tonemappingMethod', 'filmic'),
    reason: reason('methodFilmic'),
  },
  // `sdk-browser/src/lighting/toneBakeParams.ts`: `values.applyColorGrading ? values : Object.assign(defaulted, values, SWITCHED)`.
  {
    fields: ['acesSceneColourGain', 'acesVersion', 'acesGamutCompression'],
    when: on('applyColorGrading'),
    reason: reason('gradingOn'),
  },
  // `sdk-browser/src/lighting/toneBakeParams.ts`: `rank === TONE_MAPPING_RANK.filmic && v.tonemappingMethod === 'standardAces'`.
  {
    fields: ['acesSceneColourGain', 'acesVersion', 'acesGamutCompression'],
    when: equals('tonemappingMethod', 'standardAces'),
    reason: reason('methodAces'),
  },
  // `sdk-browser/src/lighting/toneBakeParams.ts`: `first ? v.acesGamutCompression : 0,`.
  {
    fields: ['acesGamutCompression'],
    when: equals('acesVersion', 1),
    reason: reason('acesVersionOne'),
  },
  // `sdk-browser/src/lighting/toneBakeWgsl.ts`: `if(b.device.z!=0.0){value=pow(shown,vec3f(b.device.x));}`; `toneBakeParams.ts`: `v.tonemapperGamma > 0 ? 1 : 0,`.
  { fields: ['sdrInverseEotf'], when: equals('tonemapperGamma', 0), reason: reason('gammaZero') },
  // `sdk-browser/src/lighting/whiteBalance.ts`: `Math.abs(temperature - NEUTRAL_TEMPERATURE) > NEUTRAL_EPSILON ||`.
  {
    fields: ['temperatureType'],
    when: any(differs('whiteTemperature', 6500), differs('whiteTint', 0)),
    reason: reason('whiteBalanceMoved'),
  },

  // Bloom, Rendering › Image Effects. The level's bloom is set in the level's post-process.
  // `sdk-core/src/world/effect/bloom.ts`: `intensity <= 0 || (method === 'convolution' ? convolution.intensity : gaussianIntensity) <= 0`.
  {
    fields: [
      'bloomQuality',
      'bloomCross',
      'bloomResolutionShare',
      'bloomFollowsLocalExposure',
      'bloomKeptKernel',
    ],
    when: post('bloom.intensity', { above: 0 }),
    reason: reason('levelBloomZero'),
  },
  // `sdk-browser/src/post/effects/kindRules.ts`: `off: (values) => values.bloomQuality === 'off',`.
  {
    fields: ['bloomCross', 'bloomResolutionShare', 'bloomFollowsLocalExposure', 'bloomKeptKernel'],
    when: differs('bloomQuality', 'off'),
    reason: reason('bloomQualityOn'),
  },
  // `sdk-browser/src/post/effects/bloom/bloomAsk.ts`: `if (bloom.method !== 'convolution') return`.
  {
    fields: ['bloomResolutionShare', 'bloomKeptKernel'],
    when: post('bloom.method', { among: ['convolution', null] }),
    reason: reason('levelBloomConvolution'),
  },
  // `sdk-browser/src/post/effects/bloom/bloomSet.ts`: `if (bloom.method !== 'convolution') {` (`writeBlur`, which reads the cross, is the gaussian path).
  {
    fields: ['bloomCross'],
    when: post('bloom.method', { among: ['gaussian', null] }),
    reason: reason('levelBloomGaussian'),
  },
  // `sdk-browser/src/post/effects/bloom/bloomSet.ts`: `if (bloom.method !== 'convolution') {`; `sdk-browser/src/post/finish/frame.ts`: `blurSettings(rt),`.
  {
    fields: ['gaussianFastBlurThreshold', 'gaussianSampleScale', 'gaussianLoopMode'],
    when: any(
      all(differs('bloomQuality', 'off'), post('bloom.method', { among: ['gaussian', null] })),
      all(
        above('localExposureBlurBlend', 0),
        any(
          differs('localExposureHighlightContrast', 1),
          differs('localExposureShadowContrast', 1),
          differs('localExposureDetailStrength', 1),
        ),
      ),
    ),
    reason: reason('gaussianBlurNeeded'),
  },

  // Motion blur and depth of field, Rendering › Image Effects.
  // `sdk-browser/src/post/effects/kindRules.ts`: `off: (values) => values.motionBlurQuality === 'off',`.
  {
    fields: [
      'motionBlurHalfResolutionGather',
      'motionBlurHalfResolutionInput',
      'motionBlurTwoPass',
      'motionBlurSplat',
      'motionBlurDirectionCount',
      'motionBlurScale',
      'motionBlurAmountOverride',
      'motionBlurMaxOverride',
      'motionBlurTargetFpsOverride',
    ],
    when: differs('motionBlurQuality', 'off'),
    reason: reason('motionBlurOn'),
  },
  // `sdk-core/src/contracts/motionBlurOptions.ts`: `values.motionBlurAmountOverride >= 0` then `: blur.amount * values.motionBlurScale`.
  {
    fields: ['motionBlurScale'],
    when: below('motionBlurAmountOverride', 0),
    reason: reason('blurAmountReset'),
  },
  // `sdk-browser/src/post/effects/kindRules.ts`: `off: (values) => values.depthOfFieldQuality === 'off',`.
  {
    fields: [
      'depthOfFieldGatherDivisor',
      'depthOfFieldAccumulator',
      'depthOfFieldDistinctionLimit',
      'depthOfFieldGatherBokeh',
      'depthOfFieldPostfilter',
      'depthOfFieldRingCount',
      'depthOfFieldMaxMips',
      'depthOfFieldForegroundScatter',
      'depthOfFieldBackgroundScatter',
      'depthOfFieldScatterBokeh',
      'depthOfFieldScatterMinRadius',
      'depthOfFieldScatterMaxRatio',
      'depthOfFieldScatterNeighborColor',
      'depthOfFieldRecombine',
      'depthOfFieldRecombineBokeh',
      'depthOfFieldRecombineMinBlur',
      'depthOfFieldMaxForegroundRadius',
      'depthOfFieldMaxBackgroundRadius',
      'depthOfFieldSlightFocusRejection',
      'depthOfFieldTemporalQuality',
      'depthOfFieldBilateralStrength',
      'depthOfFieldTemporalCurrentWeight',
    ],
    when: equals('depthOfFieldQuality', 'on'),
    reason: reason('dofOn'),
  },
  // `sdk-browser/src/post/effects/depthOfField/dofReduceWgsl.ts`: `if(SCATTER_FG||SCATTER_BG){color=scatterPass(texel,lane,color,coc);}`.
  {
    fields: [
      'depthOfFieldScatterBokeh',
      'depthOfFieldScatterMinRadius',
      'depthOfFieldScatterMaxRatio',
      'depthOfFieldScatterNeighborColor',
      'depthOfFieldDistinctionLimit',
    ],
    when: any(
      differs('depthOfFieldForegroundScatter', 'off'),
      differs('depthOfFieldBackgroundScatter', 'off'),
    ),
    reason: reason('scatterNeeded'),
  },
  // `sdk-browser/src/post/effects/depthOfField/dofPlan.ts`: `const slight = shaped && recombine > 0 && settings.depthOfFieldRecombineBokeh`.
  {
    fields: [
      'depthOfFieldRecombineBokeh',
      'depthOfFieldRecombineMinBlur',
      'depthOfFieldSlightFocusRejection',
    ],
    when: differs('depthOfFieldRecombine', 'off'),
    reason: reason('recombineOn'),
  },

  // Closures, cube captures, translucency, post-process materials, diagnostics.
  // `sdk-browser/src/lighting/manyLightsSampled/frame.ts`: `if (!values.sampledLights) {`.
  {
    fields: ['stochasticClosureLighting'],
    when: on('sampledLights'),
    reason: reason('sampledLightsOn'),
  },
  // `sdk-browser/src/frame/render/encodeCubeCapture.ts`: `if (!settings?.cubeCaptures) {`.
  {
    fields: [
      'cubeCaptureResolution',
      'cubeCaptureSupersample',
      'cubeCaptureNearPlane',
      'cubeCaptureLightPatterns',
      'cubeCaptureDiffuse',
      'cubeCaptureDiffuseReference',
    ],
    when: on('cubeCaptures'),
    reason: reason('captureOn'),
  },
  // `sdk-browser/src/lighting/cubeCapture/capture.ts`: `run.settings.cubeCaptureDiffuse &&`.
  {
    fields: ['cubeCaptureDiffuseReference'],
    when: on('cubeCaptureDiffuse'),
    reason: reason('captureDiffuseOn'),
  },
  // `sdk-browser/src/blend/translucencyScale.ts`: `mode > 0 && Math.abs(ratio - 0.5) <= 1e-8`.
  {
    fields: ['translucencyUpsampleMode'],
    when: equals('translucencyScreenPercentage', 50),
    reason: reason('translucencyHalf'),
  },
  // `sdk-browser/src/frame/render/encodeBlendables.ts`: `!readPostProcessMaterialSetting(rt, 'postProcessDisableMaterials')`.
  {
    fields: ['postProcessMaterials', 'postProcessPermitStencilTest', 'postProcessPermitBlendModes'],
    when: off('postProcessDisableMaterials'),
    reason: reason('materialsKept'),
  },
  // `sdk-browser/src/frame/render/encodeBlendables.ts`: `readPostProcessMaterialSetting(rt, 'postProcessMaterials') &&`.
  {
    fields: ['postProcessPermitStencilTest', 'postProcessPermitBlendModes'],
    when: on('postProcessMaterials'),
    reason: reason('materialsOn'),
  },
  // `sdk-core/src/contracts/markedDepthOptions.ts`: `export const markedDepthWritesStencil = (mode: number) => mode === 3`.
  {
    fields: ['postProcessPermitStencilTest'],
    when: equals('markedDepth', 3),
    reason: reason('markedDepthThree'),
  },
  // `sdk-browser/src/lighting/deferred/furnaceFrame.ts`: `!readShadingSetting(rt, 'shadingFurnaceTestEnableForProject')`.
  {
    fields: ['shadingFurnaceTest', 'shadingFurnaceTestSampleCount'],
    when: on('shadingFurnaceTestEnableForProject'),
    reason: reason('furnaceAvailable'),
  },
  // `sdk-browser/src/lighting/deferred/furnaceFrame.ts`: `!readShadingSetting(rt, 'shadingFurnaceTest') ||`.
  {
    fields: ['shadingFurnaceTestSampleCount'],
    when: on('shadingFurnaceTest'),
    reason: reason('furnaceOn'),
  },
]
