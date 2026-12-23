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

/** What the depth of field starts on when the scene adds it, and what a row's reset puts back: the
 *  editor's own focus, the engine's 0 drawing no blur. */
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

/** The focus and the aperture, whose rows are the editor's own: their bounds from the engine. */
export const focusFields = (schema: EngineSchema): Record<string, FieldSchema> =>
  passFields(schema, PASS, STEPS, name => name in FOCUS_DEFAULTS)

/** What to turn on first, by lens field that waits: said by the row's tooltip. */
const NEEDS = {
  quality: 'engineFields.gates.image.dofOn',
  stoppedDown: 'details.post.needs.lensStoppedDown',
  depthBlur: 'details.post.needs.depthBlur',
  swirl: 'details.post.needs.swirl',
  swirlBox: 'details.post.needs.swirlBox',
  barrel: 'details.post.needs.barrel',
  bladesDrawn: 'details.post.needs.lensBladesDrawn',
  swirlDrawn: 'details.post.needs.lensSwirlDrawn',
  barrelDrawn: 'details.post.needs.lensBarrelDrawn',
  barrelShare: 'details.post.needs.lensBarrelShare',
}

/** What shapes the swirl once there is one. */
const SWIRL = ['petzvalFalloff', 'petzvalExclusionBox', 'petzvalExclusionRadius']

/** Whether a matte box holds a flag of some length: it clips the blur as the barrel does. */
const hasFlag = (box: unknown): boolean =>
  Array.isArray(box) && box.some(flag => isRecord(flag) && Number(flag.length) > 0)

/**
 * What of the lens the passes in force draw, by the settings that choose them: a quality level may
 * leave the diaphragm's shape, the swirl or the barrel to none.
 */
function drawnBy(inForce: SettingInForce) {
  const scatter = (side: 'Foreground' | 'Background') => inForce(`depthOfField${side}Scatter`)
  // `dofPlan.ts`: `mode !== 'off' && radius > least && ratio > 0`.
  const spends = Number(inForce('depthOfFieldScatterMaxRatio')) > 0
  const foreground = spends && scatter('Foreground') !== 'off'
  const background = spends && scatter('Background') !== 'off'
  const recombines = inForce('depthOfFieldRecombine') !== 'off'
  // `dofConvolutions.ts`: the foreground's quality is above the low one by the accumulator, the
  // background's where its scatter occludes it (`backgroundQuality`).
  const fineForeground = inForce('depthOfFieldAccumulator') !== 'low'
  const fineBackground = background && scatter('Background') === 'occlusion'
  return {
    spends,
    // `dofPlan.ts`, `bokehOf`: the gather, the slight out of focus part, the sprites.
    blades:
      inForce('depthOfFieldGatherBokeh') === true ||
      (recombines && inForce('depthOfFieldRecombineBokeh') === true) ||
      ((foreground || background) && inForce('depthOfFieldScatterBokeh') === true),
    // `dofGatherKernelWgsl.ts`: `if(QUALITY>=1u&&view.petzval.x!=0.0)`, the recombine's gathers
    // always at the high quality.
    swirl: fineForeground || fineBackground || recombines,
    // `dofScatterWgsl.ts`: `if(HIGH&&view.barrel.y>=0.0)`, its only reader.
    barrel: (foreground && fineForeground) || fineBackground,
  }
}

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
  const grey = (names: readonly string[], need: string) => {
    for (const name of names) waits[name] = need
  }
  // `bokehModel.ts`: `if (aperture <= widest) return { ...CIRCLE, squeeze }`.
  if (number('aperture') <= number('minAperture')) waits.bladeCount = NEEDS.stoppedDown
  // `cocModel.ts`: `blur = (1 - 2 ** (-depth * model.depthBlurExponent)) * model.depthBlurRadius`.
  if (number('depthBlurRadius') <= 0) waits.blurByDepthAmount = NEEDS.depthBlur
  // `dofScatterWgsl.ts`: `radius=view.petzvalMore.x*min(extents.x,extents.y)`.
  const box = held('petzvalExclusionBox')
  if (!Array.isArray(box) || box.some(side => Number(side) <= 0))
    waits.petzvalExclusionRadius = NEEDS.swirlBox
  // `dofGatherKernelWgsl.ts` and `dofScatterWgsl.ts`: `view.petzval.x!=0.0`.
  if (number('petzvalBokeh') === 0) grey(SWIRL, NEEDS.swirl)
  // `dofParams.ts`: `coc.barrelLength > 0 || matte ? coc.barrelLength : -1`, no barrel at -1.
  if (number('barrelLength') <= 0 && !hasFlag(values.matteBox)) waits.barrelRadius = NEEDS.barrel
  // The outermost cause: no pass in force draws it.
  const drawn = drawnBy(inForce)
  if (!drawn.blades) grey(['minAperture', 'bladeCount'], NEEDS.bladesDrawn)
  if (!drawn.swirl) grey(['petzvalBokeh', ...SWIRL], NEEDS.swirlDrawn)
  // Nothing scattered with a share of 0, whatever the scatter's method.
  if (!drawn.barrel)
    grey(['barrelRadius', 'barrelLength'], drawn.spends ? NEEDS.barrelDrawn : NEEDS.barrelShare)
  return waits
}
