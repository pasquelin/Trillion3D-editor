import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import { isRecord } from '@shared/guards'
import type { SettingInForce } from '@/features/settings/gates/useSettingInForce'
import { passFields, passValue } from './passFields'

/** The engine's effect pass the scene's depth of field sets (`effect.depthOfField`). */
const PASS = 'DepthOfField'

/**
 * The pass's fields drawn beside the form: the focus and the aperture have rows of their own, and
 * the pass is there or not (`settings.post.depthOfField`), which its switch would say twice.
 */
const DRAWN_APART: ReadonlySet<string> = new Set(['enabled', 'focusDistance', 'aperture'])

/** What the depth of field starts on when the scene adds it, and what a row's reset puts back. */
export const FOCUS_DEFAULTS = { focusDistance: 10, aperture: 4 }

/** The notch of the fields whose range says nothing of the scale they are set at. */
const STEPS: Readonly<Record<string, number>> = {
  minAperture: 0.1,
  aspectRatioScalar: 0.05,
  blurByDepthAmount: 0.05,
  petzvalFalloff: 0.1,
  barrelRadius: 0.5,
  barrelLength: 0.5,
}

/**
 * The rest of the lens of the scene's depth of field: every field of the engine's pass its schema
 * lists, with its bounds and what a fresh pass holds; none it only reads (`idle`).
 */
export const lensFields = (schema: EngineSchema): Record<string, FieldSchema> =>
  passFields(schema, PASS, STEPS, name => !DRAWN_APART.has(name))

/** What to turn on first, by lens field that waits: said by the row's tooltip. */
const NEEDS = {
  quality: 'engineFields.gates.image.dofOn',
  stoppedDown: 'details.post.needs.lensStoppedDown',
  depthBlur: 'details.post.needs.depthBlur',
  swirl: 'details.post.needs.swirl',
  swirlBox: 'details.post.needs.swirlBox',
  barrel: 'details.post.needs.barrel',
}

/** Whether a matte box holds a flag of some length: it clips the blur as the barrel does. */
const hasFlag = (box: unknown): boolean =>
  Array.isArray(box) && box.some(flag => isRecord(flag) && Number(flag.length) > 0)

/**
 * The lens fields that change nothing as `values` stand — what the scene sets, over what a fresh
 * pass holds —, each with the key of what to turn on first; every one, the focus and the aperture
 * included, while the quality in force draws none. Paths are under the engine's
 * `modules/effects/depthOfField/`.
 */
export function lensWaits(
  schema: EngineSchema,
  values: Readonly<Record<string, unknown>>,
  inForce: SettingInForce,
): Record<string, string> {
  // `modules/effects/world/kindSwitches.ts`: `off: (values) => values.depthOfFieldQuality === 'off'`.
  if (inForce('depthOfFieldQuality') === 'off')
    return Object.fromEntries(
      ['focusDistance', 'aperture', ...Object.keys(lensFields(schema))].map(name => [
        name,
        NEEDS.quality,
      ]),
    )
  const held = (name: string) => passValue(schema, PASS, values, name)
  const number = (name: string) => Number(held(name))
  const waits: Record<string, string> = {}
  // `bokehModel.ts`: `if (aperture <= widest) return { ...CIRCLE, squeeze }`.
  if (number('aperture') <= number('minAperture')) waits.bladeCount = NEEDS.stoppedDown
  // `cocModel.ts`: `blur = (1 - 2 ** (-depth * model.depthBlurExponent)) * model.depthBlurRadius`.
  if (number('depthBlurRadius') <= 0) waits.blurByDepthAmount = NEEDS.depthBlur
  // `dofScatterWgsl.ts`: `radius=view.petzvalMore.x*min(extents.x,extents.y)`.
  const box = held('petzvalExclusionBox')
  if (!Array.isArray(box) || box.some(side => Number(side) <= 0))
    waits.petzvalExclusionRadius = NEEDS.swirlBox
  // `dofGatherKernelWgsl.ts` and `dofScatterWgsl.ts`: `view.petzval.x!=0.0`.
  if (number('petzvalBokeh') === 0)
    for (const name of ['petzvalFalloff', 'petzvalExclusionBox', 'petzvalExclusionRadius'])
      waits[name] = NEEDS.swirl
  // `dofParams.ts`: `coc.barrelLength > 0 || matte ? coc.barrelLength : -1`, no barrel at -1.
  if (number('barrelLength') <= 0 && !hasFlag(values.matteBox)) waits.barrelRadius = NEEDS.barrel
  return waits
}
