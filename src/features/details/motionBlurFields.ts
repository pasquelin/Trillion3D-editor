import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import type { SettingInForce } from '@/features/settings/gates/useSettingInForce'
import { passFields, passValue } from './passFields'

/** The engine's effect pass the scene's motion blur sets (`effect.motionBlur`). */
const PASS = 'MotionBlur'

const STEPS: Readonly<Record<string, number>> = { amount: 0.01, max: 0.5 }

/** The engine's own least (`MOTION_BLUR_LEAST`): a strength or a streak under it draws nothing. */
const LEAST = 0.001

/** Every field of the pass, from the engine's schema. */
export const motionBlurFields = (schema: EngineSchema): Record<string, FieldSchema> =>
  passFields(schema, PASS, STEPS)

/** What to turn on first, by field that waits: said by the row's tooltip. */
const NEEDS = {
  quality: 'engineFields.gates.image.motionBlurOn',
  amountReset: 'engineFields.gates.image.blurAmountReset',
  maxReset: 'details.post.needs.blurMaxReset',
  frameRateReset: 'details.post.needs.blurFrameRateReset',
  scale: 'details.post.needs.blurScale',
  amount: 'details.post.needs.blurAmount',
  max: 'details.post.needs.blurMax',
}

/**
 * The motion blur's fields that change nothing as `values` stand, each with the key of what to
 * turn on first. The engine's settings may impose a value over the pass's for the whole view
 * (`contracts/motionBlurOptions.ts`: `effectiveAmount`, `effectiveMax`, `effectiveTargetFps`).
 */
export function motionBlurWaits(
  schema: EngineSchema,
  values: Readonly<Record<string, unknown>>,
  inForce: SettingInForce,
): Record<string, string> {
  // `modules/effects/world/kindSwitches.ts`: `off: (values) => values.motionBlurQuality === 'off'`.
  if (inForce('motionBlurQuality') === 'off')
    return Object.fromEntries(
      Object.keys(motionBlurFields(schema)).map(one => [one, NEEDS.quality]),
    )
  const held = (name: string) => Number(passValue(schema, PASS, values, name))
  const imposed = (name: string) => Number(inForce(name)) >= 0
  const waits: Record<string, string> = {}
  const grey = (names: readonly string[], need: string) => {
    for (const name of names) waits[name] ??= need
  }
  const scale = Number(inForce('motionBlurScale'))
  // `motionBlurAmountOverride >= 0 ? motionBlurAmountOverride : blur.amount * motionBlurScale`.
  if (imposed('motionBlurAmountOverride')) grey(['amount'], NEEDS.amountReset)
  else if (scale <= 0) grey(['amount'], NEEDS.scale)
  if (imposed('motionBlurMaxOverride')) grey(['max'], NEEDS.maxReset)
  if (imposed('motionBlurTargetFpsOverride'))
    grey(['motionBlurTargetFrameRate'], NEEDS.frameRateReset)
  // `motionBlurIdle`: neither the strength nor the longest streak is at the least. The strength
  // stays free where the streak alone is: one of the two must be there to raise.
  const strength = imposed('motionBlurAmountOverride')
    ? Number(inForce('motionBlurAmountOverride'))
    : held('amount') * scale
  const streak = imposed('motionBlurMaxOverride')
    ? Number(inForce('motionBlurMaxOverride'))
    : held('max')
  if (strength <= LEAST)
    grey(['max', 'motionBlurTargetFrameRate', 'cameraMotion'], waits.amount ?? NEEDS.amount)
  if (streak <= LEAST) grey(['motionBlurTargetFrameRate', 'cameraMotion'], waits.max ?? NEEDS.max)
  return waits
}
