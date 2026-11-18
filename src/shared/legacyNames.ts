import {
  RENAMED,
  RENAMED_VALUES as ENGINE_RENAMED_VALUES,
} from '#engine/packages/sdk-core/src/contracts/renamedNames.ts'
import { isPlainRecord } from './guards'

/**
 * The names a project file was saved under before the engine and the editor gave them their own
 * words. A file saved now writes the new names; a file saved before is read as if it had, so a
 * project laid down earlier opens whole, and what it saves next carries the new names.
 */

/**
 * Keys: the engine's renamed settings, object fields, families and modules, read from its own
 * table in its checkout as it publishes none (docs/fr/ecarts-moteur.md « Les anciens noms des
 * réglages »), then the rows that table has not: the reasons a setting is greyed (`…On`), the
 * editor's own words, a name a setting held between two of the engine's.
 */
const RENAMED_KEYS: Readonly<Record<string, string>> = {
  ...RENAMED.key,
  ...RENAMED.family,
  ...RENAMED.module,
  allowSimpleLightsOn: 'allowCheapLightsOn',
  ambientOcclusionComputeSoftening: 'ambientOcclusionAsComputeSoftening',
  capsuleDirectShadowsOn: 'bodyDirectShadowsOn',
  capsuleIndirectShadowsOn: 'bodyIndirectShadowsOn',
  distanceFieldShadowingOn: 'fieldShadowingOn',
  finalGatherMethodIsDiffuseGrid: 'finalGatherAlgorithmIsDiffuseGrid',
  finalGatherMethodIsReservoirs: 'finalGatherAlgorithmIsReservoirs',
  fogScreenSpaceScatteringMaxLuminance: 'fogScatterInScreenSpaceMaxLuminance',
  fogScreenSpaceScatteringOn: 'fogScatterInScreenSpaceOn',
  fogScreenSpaceScatteringTemporal: 'fogScatterInScreenSpaceTemporal',
  fogScreenSpaceScatteringTemporalOn: 'fogScatterInScreenSpaceTemporalOn',
  fogScreenSpaceScatteringTemporalWeight: 'fogScatterInScreenSpaceTemporalWeight',
  lightGridDebugSlice: 'lightGridHeatmapSlice',
  oitSortedPixelsEnableOn: 'sortedTranslucentPixelsEnabledOn',
  oitSortedPixelsOn: 'sortedTranslucentPixelsOn',
  pathTracingAdaptiveSamplingOn: 'pathTracingNoiseDrivenSamplingOn',
  pathTracingDenoiserOn: 'pathTracingDenoiseKindOn',
  pathTracingDenoiserOutputVarianceTexture: 'pathTracingDenoiseKindOutputVarianceTexture',
  pathTracingDenoiserRankedLuminanceVariance: 'pathTracingDenoiseKindRankedLuminanceVariance',
  pathTracingDenoiserVarianceType: 'pathTracingDenoiseKindVarianceType',
  pathTracingEnableReferenceCloudsOn: 'pathTracingExactCloudsOn',
  pathTracingExperimentalOn: 'pathTracingUnstableFeaturesOn',
  pathTracingSpatialDenoiserOn: 'pathTracingNeighbourDenoiseOn',
  pathTracingTemporalDenoiserOn: 'pathTracingHistoryDenoiseOn',
  pathTracingTemporalDenoiserSubPixelOffset: 'pathTracingHistoryDenoiseSubPixelOffset',
  pathTracingTemporalDenoiserSubPixelOffsetOn: 'pathTracingHistoryDenoiseSubPixelOffsetOn',
  pathTracingTemporalDenoiserVisualizeWarp: 'pathTracingHistoryDenoiseVisualizeWarp',
  pawns: 'avatars',
  rayTracingEnableOn: 'rayTracingAllowedOn',
  rectLightAtlasDebugClear: 'rectLightAtlasViewClear',
  rectLightAtlasDebugOn: 'rectLightAtlasViewOn',
  rectLightAtlasResetOnChangeOn: 'rectLightAtlasClearOnChangeOn',
  renderCurveOn: 'curveDrawingOn',
  renderCurveSwRasterOn: 'curveDrawingSoftwareRasterOn',
  shadowCsmCachingOn: 'shadowCascadeCachingOn',
  stochasticLightingFixedStateFrameIndexOff: 'randomLightingFrozenFrameOff',
}

/** Values, by the key that holds them (the new name of that key when the key was renamed too): the
 *  engine's, its tables under the editor's names for the fields that hold them, the editor's own. */
const RENAMED_VALUES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  ...ENGINE_RENAMED_VALUES,
  kind: {
    springArm: 'armCamera',
    pawn: 'avatar',
  },
  domain: RENAMED.materialDomain,
  format: {
    'trillion3d-pawn': 'trillion3d-avatar',
  },
  profile: RENAMED.collisionProfile,
  diagnosticView: RENAMED.diagnosticMode,
}

/** Each field's names before, by its name now (`RENAMED_KEYS` read backwards). */
export const FORMER_NAMES: ReadonlyMap<string, readonly string[]> = (() => {
  const formers = new Map<string, string[]>()
  for (const [old, name] of Object.entries(RENAMED_KEYS)) {
    const known = formers.get(name)
    if (known) known.push(old)
    else formers.set(name, [old])
  }
  return formers
})()

const own = (table: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(table, key)

/**
 * `value`, a parsed project file, with every name an earlier version wrote renamed; never mutated.
 * A key written under both names keeps the value of its new one, wherever each stands.
 */
export function withCurrentNames(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withCurrentNames)
  if (!isPlainRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const [key, held] of Object.entries(value)) {
    const name = own(RENAMED_KEYS, key) ? RENAMED_KEYS[key]! : key
    if (name !== key && own(value, name)) continue
    const values = own(RENAMED_VALUES, name) ? RENAMED_VALUES[name] : undefined
    out[name] =
      typeof held === 'string' && values && own(values, held)
        ? values[held]
        : withCurrentNames(held)
  }
  return out
}
