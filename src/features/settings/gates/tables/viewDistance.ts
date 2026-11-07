import {
  above,
  any,
  below,
  compiler,
  differs,
  equals,
  not,
  off,
  on,
  resolutionDynamic,
  skyPart,
} from '../conditions'
import { reasonIn, type Gate } from '../gate'
import { BOUNCE_ON, TAA_ON } from './facts'

/**
 * `viewDistance`, Rendering › View Distance: the culling, the streaming, the Hi-Z occlusion, the
 * cut and its scale, and what hangs from the compiler and the world. Paths are under
 * `.engine/packages/` unless they start with `src/`.
 */

const reason = reasonIn('viewDistance')

const DYNAMIC_RESOLUTION = [
  'dynamicResolutionFrameTimeBudgetMs',
  'dynamicResolutionThrottlingMaxPercent',
  'dynamicResolutionHeadroomPercent',
  'dynamicResolutionOverBudgetHeadroomPercent',
  'dynamicResolutionHistorySize',
  'dynamicResolutionFrameWeightExponent',
  'dynamicResolutionChangePeriod',
  'dynamicResolutionIncreaseAmortization',
  'dynamicResolutionChangePercentThreshold',
  'dynamicResolutionMaxOverBudgetFrames',
  'dynamicResolutionUseCpuTimeLogic',
  'cutEdgeScaleBudgetMs',
  'cutEdgeScaleMinPercent',
] as const

/** The table's order is what a row quotes: a root comes before what hangs from it. */
export const VIEW_DISTANCE_GATES: readonly Gate[] = [
  // `sdk-browser/src/frame/scale/scaleTick.ts`: `if (!steered || !w.bounds.auto || !w.timed || !(scale > 0)) return`; `renderScaleOption.ts`: `return { auto: false, min: fixed, max: fixed }` without “Adaptive”.
  { fields: DYNAMIC_RESOLUTION, when: resolutionDynamic, reason: reason('resolutionDynamic') },
  // `sdk-browser/src/frame/scale/scaleWindow.ts`: `return budgetMs > 0 ? w[name] : 1`.
  {
    fields: ['cutEdgeScaleMinPercent'],
    when: above('cutEdgeScaleBudgetMs', 0),
    reason: reason('edgeScaleBudget'),
  },
  // `sdk-browser/src/visibility/hzbOcclusion/hzbOcclusion.ts`: `) => (grown ? readHizSetting(rt, field) : 0)`: at 0 the hardware-query passes read the growths as 0.
  {
    fields: [
      'hzbOcclusionExpandAmount',
      'hzbOcclusionExpandNewlyAmount',
      'hzbOcclusionExpandScreenSpace',
      'hzbOcclusionExpandNewlyScreenSpace',
      'hzbOcclusionFramesNotTestedToExpand',
      'hzbOcclusionFramesToExpandNewly',
    ],
    when: above('hzbOcclusion', 0),
    reason: reason('hzbOcclusion'),
  },
  // `sdk-browser/src/visibility/hzbOcclusion/hzbOcclusion.ts`: `(readHizSetting(rt, 'hzbOcclusion') === 0 && !readHizSetting(rt, 'occlusionQueries'))` returns first; the distance is written for both modes.
  {
    fields: ['hzbOcclusionNeverTestDistance'],
    when: any(above('hzbOcclusion', 0), on('occlusionQueries')),
    reason: reason('hzbOrQueries'),
  },
  // `sdk-browser/src/visibility/hzbOcclusion/hzbOcclusion.ts`: `const growsNewly = (newly > 0 || screenNewly > 0) && framesFor > 0 && framesNot > 0`.
  {
    fields: ['hzbOcclusionFramesNotTestedToExpand', 'hzbOcclusionFramesToExpandNewly'],
    when: any(
      above('hzbOcclusionExpandNewlyAmount', 0),
      above('hzbOcclusionExpandNewlyScreenSpace', 0),
    ),
    reason: reason('hzbExpandNewly'),
  },
  // `sdk-browser/src/visibility/hzbOcclusion/hzbOcclusion.ts`: `if (pyramid) occlusion.encode(encoder, rt.run.hizPyramidFresh)`; the setting is read in the queries' branch only.
  {
    fields: ['downsampledOcclusionQueries'],
    when: on('occlusionQueries'),
    reason: reason('occlusionQueries'),
  },
  // `sdk-browser/src/visibility/hzbOcclusion/hzbOcclusion.ts`: same branch, `readHizSetting(rt, 'downsampledOcclusionQueries')`, where `hzbOcclusion` is 0.
  {
    fields: ['downsampledOcclusionQueries'],
    when: equals('hzbOcclusion', 0),
    reason: reason('hzbOcclusionZero'),
  },
  // `sdk-browser/src/frame/render/gpuCut.ts`: `cutSetting(rt, 'cutTwoPassOcclusion') &&`; `if (asked) primeHizFrame(rt, cam, pyramidStands)`.
  {
    fields: [
      'hizPrime',
      'hizPrimeSizeBias',
      'hizPrimeDepthBias',
      'hizPrimeErrorScale',
      'hizPrimeFarFieldOnly',
    ],
    when: on('cutTwoPassOcclusion'),
    reason: reason('cutTwoPass'),
  },
  // `sdk-browser/src/frame/render/gpuCut.ts`: `cutSetting(rt, 'cutOcclusionCulling') &&`; `if (asked) primeHizFrame(rt, cam, pyramidStands)`.
  {
    fields: [
      'hizPrime',
      'hizPrimeSizeBias',
      'hizPrimeDepthBias',
      'hizPrimeErrorScale',
      'hizPrimeFarFieldOnly',
    ],
    when: on('cutOcclusionCulling'),
    reason: reason('cutOcclusion'),
  },
  // `sdk-browser/src/frame/render/primeHiz.ts`: `readHizSetting(rt, 'hizPrime') !== 'off' && rt.views.active === rt.views.main`.
  {
    fields: ['hizPrimeSizeBias', 'hizPrimeDepthBias', 'hizPrimeErrorScale', 'hizPrimeFarFieldOnly'],
    when: differs('hizPrime', 'off'),
    reason: reason('hizPrime'),
  },
  // `sdk-core/src/contracts/cutOptions.ts`: `(readCutSetting(runtime, 'cutViewDistanceApplySecondaryScale') ? readCutSetting(runtime, 'cutViewDistanceSecondaryScale')`.
  {
    fields: ['cutViewDistanceSecondaryScale'],
    when: on('cutViewDistanceApplySecondaryScale'),
    reason: reason('secondaryScale'),
  },
  // `sdk-browser/src/frame/render/viewClip.ts`: `plane = clips ? cam.viewSet.clipPlane : NO_CLIP_PLANE`, with `clips` needing `rt.setup.clipping`.
  { fields: ['cutClipPlaneCulling'], when: on('cutClipPlane'), reason: reason('clipPlane') },
  // `sdk-browser/src/geometry/partition/sourceShape.ts`: `streaming.sector ? Math.min(streaming.sectorAngle + streaming.extraAngle, 360) : 360`.
  {
    fields: ['worldStreamingSectorAngle', 'worldStreamingExtraAngle'],
    when: on('worldStreamingSector'),
    reason: reason('sector'),
  },
  // `sdk-browser/src/geometry/partition/source.ts`: `if (!loose && streaming.zCulling && beyondHeight(bounds, at, radius)) return false`; `return loose ? rank.loose(...) : rank.square(...)`: `loose` is the `hashSet` grid.
  {
    fields: [
      'worldStreamingZCulling',
      'worldStreamingAngleWeight',
      'worldStreamingSortByExtent',
      'worldStreamingSortByPriority',
    ],
    when: compiler('partitionScheme', { equals: 'spatialHash' }),
    reason: reason('spatialHash'),
  },
  // `sdk-browser/src/geometry/partition/sourceRank.ts`: `const push = streaming.useVelocity ? CENTIMETRES_PER_METRE : 0`, read by `rank.loose` only (the `hashSet` grid).
  {
    fields: ['worldStreamingUseVelocity', 'worldStreamingForce2D'],
    when: not(compiler('partitionScheme', { equals: 'spatialHash' })),
    reason: reason('hashSet'),
  },
  // `sdk-browser/src/geometry/partition/source.ts`: `const solid = (flat: boolean) => loose && !flat && !streaming.force2D`.
  {
    fields: ['worldStreamingForce2D'],
    when: compiler('partitionGrid.flat', { equals: false }),
    reason: reason('flatFalse'),
  },
  // `sdk-browser/src/geometry/partition/framePlanning.ts`: `activatesCells(streaming) ? main : NOT_ACTIVATED,`: with `loaded` the list of cells to wait for is empty.
  {
    fields: ['worldStreamingBlockOnSlowStreaming', 'worldStreamingBlockOnSlowStreamingRatio'],
    when: equals('worldStreamingTargetState', 'activated'),
    reason: reason('targetActivated'),
  },
  // `sdk-browser/src/geometry/partition/slowStreaming.ts`: `const blocking = grids.some(({ main, blocks }) => main && blocks)`.
  {
    fields: ['worldStreamingBlockOnSlowStreaming', 'worldStreamingBlockOnSlowStreamingRatio'],
    when: compiler('partitionGrid.blockOnSlowStreaming', { equals: true }),
    reason: reason('blockOnSlow'),
  },
  // `sdk-browser/src/geometry/partition/slowStreaming.ts`: `if (initial || !blocking || !streaming.blockOnSlowStreaming) return waits`.
  {
    fields: ['worldStreamingBlockOnSlowStreamingRatio'],
    when: on('worldStreamingBlockOnSlowStreaming'),
    reason: reason('blockOnSlowSetting'),
  },
  // `sdk-browser/src/geometry/partition/streamingUpdate.ts`: `streaming.updateOptimization &&`.
  {
    fields: [
      'worldStreamingLocationQuantization',
      'worldStreamingRotationQuantization',
      'worldStreamingForceUpdateFrameCount',
    ],
    when: on('worldStreamingUpdateOptimization'),
    reason: reason('updateOptimization'),
  },
  // `sdk-browser/src/geometry/partition/source.ts`: `(streaming.useGridRange ? range * streaming.rangeScale : streaming.radius) +`: one or the other.
  {
    fields: ['worldStreamingRadius'],
    when: off('worldStreamingUseGridRange'),
    reason: reason('gridRangeOff'),
  },
  // `sdk-browser/src/geometry/partition/source.ts`: `(streaming.useGridRange ? range * streaming.rangeScale : streaming.radius) +`.
  {
    fields: ['worldStreamingRangeScale'],
    when: on('worldStreamingUseGridRange'),
    reason: reason('gridRangeOn'),
  },
  // `sdk-browser/src/geometry/dag/worlds/worldWarm.ts`: `if (!warmth || initial || blocking.on || !hlod.on) return true`.
  {
    fields: [
      'hlodWarmup',
      'hlodWarmupFrames',
      'hlodWarmupGeometry',
      'hlodWarmupTextures',
      'hlodWarmupTextureScale',
      'hlodWarmupTextureClamp',
    ],
    when: on('hlodEnabled'),
    reason: reason('hlodEnabled'),
  },
  // `sdk-browser/src/frame/prepare/hlodWarm.ts`: `if (!enabled || frames === 0 || !(geometry || textures)) {`.
  {
    fields: [
      'hlodWarmupFrames',
      'hlodWarmupGeometry',
      'hlodWarmupTextures',
      'hlodWarmupTextureScale',
      'hlodWarmupTextureClamp',
    ],
    when: on('hlodWarmup'),
    reason: reason('hlodWarmup'),
  },
  // `sdk-browser/src/frame/prepare/hlodWarm.ts`: `if (!settings.textures || !own) continue`.
  {
    fields: ['hlodWarmupTextureScale', 'hlodWarmupTextureClamp'],
    when: on('hlodWarmupTextures'),
    reason: reason('hlodWarmupTextures'),
  },
  // `sdk-browser/src/geometry/residency/poolPressure.ts`: `scale = clamp(scale, marks.minScale, 1)`: at 1 the scale is brought back to 1 at every update.
  {
    fields: ['streamingQualityMinPoolPercent', 'streamingQualityMaxPoolPercent'],
    when: below('streamingQualityMinScale', 1),
    reason: reason('qualityMinScale'),
  },
  // `sdk-browser/src/geometry/dag/shader/visibleWgsl.ts`: `if(cutView.softwareRaster==0u||(flags&FORCE_HARDWARE)!=0u){return true;}`.
  {
    fields: ['hardwareRasterEdgePixels'],
    when: on('softwareRaster'),
    reason: reason('softwareRaster'),
  },
  // `sdk-browser/src/visibility/raster/depthBuckets.ts`: `readRasterSetting(rt, 'depthBucketing') && voxelsPresent(rt)`.
  {
    fields: ['depthBucketsMinZ', 'depthBucketsMaxZ'],
    when: on('depthBucketing'),
    reason: reason('depthBucketing'),
  },
  // `sdk-browser/src/visibility/tessellation/wanted.ts`: `readTessellationSetting(rt, 'tessellation') && rt.vis.materialTable.displaced.count > 0`.
  {
    fields: [
      'tessellationDicingRate',
      'tessellationMaxPatchesPerGroup',
      'tessellationMaxCandidatePatches',
      'tessellationMaxVisiblePatches',
      'tessellationShadowsDirectional',
      'tessellationShadowsLocal',
    ],
    when: on('tessellation'),
    reason: reason('tessellation'),
  },
  // `sdk-browser/src/frame/render/gpuCut.ts`: `if (!gpu.temporal?.frame.active || !cutSetting(rt, 'cutLodBiasFollowsUpscale')) return 1`; `post/taa/frame.ts`: `const active = taaRuns(rt)`.
  {
    fields: ['cutLodBiasFollowsUpscale', 'cutLodBiasOffset', 'cutLodBiasMin'],
    when: TAA_ON,
    reason: reason('taa'),
  },
  // `sdk-browser/src/frame/render/gpuCut.ts`: `if (!gpu.temporal?.frame.active || !cutSetting(rt, 'cutLodBiasFollowsUpscale')) return 1`.
  {
    fields: ['cutLodBiasOffset', 'cutLodBiasMin'],
    when: on('cutLodBiasFollowsUpscale'),
    reason: reason('lodBiasUpscale'),
  },
  // `sdk-browser/src/camera/world.ts`: `if (readSetting(CUT_RULES, context, 'cutViewOrthoAutoPlanes')) {`.
  {
    fields: [
      'cutViewOrthoAutoPlanesHalfFloat',
      'cutViewOrthoAutoPlanesScaleUnits',
      'cutViewOrthoAutoPlanesDepthScale',
      'cutViewOrthoAutoPlanesShift',
    ],
    when: on('cutViewOrthoAutoPlanes'),
    reason: reason('orthoAutoPlanes'),
  },
  // `math/src/projection/camera.ts`: `const scaled = scaleUnits && halfFloatDepth,`; `if (halfFloatDepth && height > 0 && ...) { far = clampCompare(depth * pixel, depth, maxDepth)`.
  {
    fields: ['cutViewOrthoAutoPlanesScaleUnits', 'cutViewOrthoAutoPlanesDepthScale'],
    when: on('cutViewOrthoAutoPlanesHalfFloat'),
    reason: reason('orthoHalfFloat'),
  },
  // `sdk-browser/src/camera/world.ts`: `if (!readSetting(CUT_RULES, context, 'cutViewOrthoNearPlaneCorrection')) return`.
  {
    fields: ['cutViewOrthoCameraHeightAsViewTarget', 'cutViewOrthoNearPlane'],
    when: on('cutViewOrthoNearPlaneCorrection'),
    reason: reason('orthoNearPlane'),
  },
  // `sdk-browser/src/visibility/hiz/gpu/screenMarch.ts`: `if(hizTracePlanes()){return screenMarchPlanes(o,d,end,pixels,slab,cap);}`: the `planes` march is not given `full`.
  {
    fields: ['hizFullResDepth'],
    when: equals('hizTrace', 'reference'),
    reason: reason('hizTraceReference'),
  },
  // `sdk-browser/src/lighting/bounce/screen/cast.ts`: `rt.bounce.wanted && wantsContractLighting(rt) && drawsLit(rt.run.diagnostic) && levelDraws(rt)`; `frame.ts`: `fullResDepth: readHizSetting(rt, 'hizFullResDepth'),` is read by the screen probes.
  { fields: ['hizFullResDepth'], when: BOUNCE_ON, reason: reason('bounce') },
  // `sdk-core/src/modules/sky/descriptor.ts`: `...(clouds && quality.cloudsOn && { clouds: cloudPartAt(clouds, quality) })`: the only read of the setting is the clouds' (`frame/render/encodeCloudsSky.ts`).
  { fields: ['textureMaxAnisotropy'], when: skyPart('clouds'), reason: reason('cloudsPart') },
  // `sdk-core/src/modules/sky/descriptor.ts`: `...(clouds && quality.cloudsOn && { clouds: ... })`.
  { fields: ['textureMaxAnisotropy'], when: on('cloudsOn'), reason: reason('cloudsOn') },
  // `sdk-browser/src/lighting/tiles/debug/gridDebug.ts`: `if (!mode || !tiles?.buffer || !lights.lightsActive || ...)`.
  {
    fields: ['lightGridDebugMaxThreshold', 'lightGridDebugSlice'],
    when: above('lightGridDebug', 0),
    reason: reason('lightGridView'),
  },
  // `asset-compiler-rust/src/compiler/source/select.rs`: `if o.scope == "full" || selected_triangles + triangles <= o.triangle_budget {`.
  {
    source: 'compiler',
    fields: ['triangleBudget'],
    when: compiler('scope', { equals: 'slice' }),
    reason: reason('sliceScope'),
  },
  // `asset-compiler-rust/src/compiler/tables/partition/candidates.rs`: `if !grid.streams {`; with `partitionGrid: false` the table is empty (`partition.rs`: `if placed.is_empty() {`), so no cell and no HLOD.
  {
    source: 'compiler',
    fields: ['hlod', 'partitionScheme'],
    when: not(compiler('partitionGrid', { equals: false })),
    reason: reason('gridOff'),
  },
  // `sdk-browser/src/frame/prepare/responsiveTarget.ts`: `rt.blendState.blendGpu.length > 0 && rt.blendState.responsive && taaWanted(rt.gpu)`.
  {
    source: 'compiler',
    fields: ['responsive'],
    when: TAA_ON,
    reason: reason('taa'),
  },
]
