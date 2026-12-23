import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import type { SettingInForce } from '@/features/settings/gates/useSettingInForce'
import type { KernelReading } from '@/runtime/bloomKernel'
import { isRecord } from '@shared/guards'
import { passFields, passValue, stepped } from './passFields'

/** The engine's effect pass the scene's bloom sets (`effect.bloom`). */
const PASS = 'Bloom'

/** The notch of the fields whose range says nothing of the scale they are set at. */
const STEPS: Readonly<Record<string, number>> = {
  gaussianIntensity: 0.05,
  intensity: 0.05,
  scatterDispersion: 0.05,
  size: 0.05,
  preFilterMin: 0.5,
  preFilterMax: 100,
  preFilterMult: 0.5,
  bufferScale: 0.01,
}

/** The pass's own fields `names`, as a form or their rows draw them. */
const only = (schema: EngineSchema, ...names: string[]) =>
  passFields(schema, PASS, STEPS, one => names.includes(one))

/** The bloom's fields the editor draws from the engine's schema, by the form that draws them. */
export type BloomForms = {
  /** The fields with a row of their own (`BloomRows`): their bounds and what a fresh pass holds. */
  own: Record<string, FieldSchema>
  method: Record<string, FieldSchema>
  /** What the Gaussian blurs alone read, beside the threshold and the size. */
  gaussian: Record<string, FieldSchema>
  /** The convolution's settings; its kernel is a picture, a slot of its own. */
  convolution: Record<string, FieldSchema>
}

export const bloomForms = (schema: EngineSchema): BloomForms => ({
  own: only(schema, 'intensity', 'threshold', 'sizeScale'),
  method: only(schema, 'method'),
  gaussian: only(schema, 'gaussianIntensity'),
  convolution: Object.fromEntries(
    Object.entries(schema.objectDefaults?.fields?.[PASS]?.convolution?.properties ?? {}).map(
      ([name, field]) => [name, stepped(STEPS, name, field)],
    ),
  ),
})

/** What to turn on first, by bloom field that waits: said by the row's tooltip. */
const NEEDS = {
  quality: 'engineFields.gates.image.bloomQualityOn',
  intensity: 'details.post.needs.bloomIntensity',
  gaussian: 'details.post.needs.bloomGaussian',
  gaussianIntensity: 'details.post.needs.bloomGaussianIntensity',
  convolution: 'details.post.needs.bloomConvolution',
  kernel: 'details.post.needs.bloomKernel',
  kernelUnread: 'details.post.needs.bloomKernelUnread',
  spread: 'details.post.needs.bloomSpread',
  boost: 'details.post.needs.bloomBoost',
}

/** The keys of what a bloom's fields wait on: the pass's own, and its convolution's. */
export type BloomWaits = {
  pass: Record<string, string>
  convolution: Record<string, string>
}

/**
 * The bloom's fields that change nothing as `values` stand, each with the key of what to turn on
 * first, the outermost cause said. `kernel`: where the reading of the scene's kernel picture is,
 * null where it names none; the engine refuses the convolution without it and draws the Gaussian
 * blurs. While it is read, both methods' fields stay live: one draws, the other is about to. Paths
 * are under the engine's `modules/effects/bloom/`.
 */
export function bloomWaits(
  schema: EngineSchema,
  values: Readonly<Record<string, unknown>>,
  kernel: KernelReading | null,
  inForce: SettingInForce,
): BloomWaits {
  const waits: BloomWaits = { pass: {}, convolution: {} }
  const forms = bloomForms(schema)
  const held = (name: string) => passValue(schema, PASS, values, name)
  const written = isRecord(values.convolution) ? values.convolution : {}
  const spread = (name: string) => Number(written[name] ?? forms.convolution[name]?.default)
  const greyPass = (names: readonly string[], need: string) => {
    for (const name of names) waits.pass[name] = need
  }
  const greyConvolution = (names: readonly string[], need: string) => {
    for (const name of names) waits.convolution[name] = need
  }
  const all = Object.keys(forms.convolution)
  // `convolution/convolutionSet.ts`: `const lifts = boost.preFilterMin < boost.preFilterMax`.
  if (spread('preFilterMin') >= spread('preFilterMax'))
    greyConvolution(['preFilterMult'], NEEDS.boost)
  // `convolution/convolutionSet.ts`: `scatterDispersion * bloom.intensity * conv.intensity`.
  const shares = ['intensity', 'scatterDispersion']
  if (shares.some(name => spread(name) <= 0))
    greyConvolution(
      all.filter(name => !shares.includes(name)),
      NEEDS.spread,
    )
  // `world/effect/bloom.ts`: `: gaussianIntensity) <= 0`, the pass then idle.
  if (Number(held('gaussianIntensity')) <= 0)
    greyPass(['threshold', 'sizeScale'], NEEDS.gaussianIntensity)
  // `bloomSet.ts`: `if (bloom.method !== 'convolution') {`, the Gaussian blurs; a method the engine
  // refuses without a kernel (`refuseKernelless`) leaves them drawn.
  const convolves = held('method') === 'convolution'
  if (!kernel) greyConvolution(all, NEEDS.kernel)
  else if (kernel === 'failed') greyConvolution(all, NEEDS.kernelUnread)
  if (!convolves) {
    greyPass(['kernel'], NEEDS.convolution)
    greyConvolution(all, NEEDS.convolution)
  } else if (kernel === 'read')
    greyPass(['gaussianIntensity', 'threshold', 'sizeScale'], NEEDS.gaussian)
  const rest = ['method', 'kernel', 'gaussianIntensity', 'threshold', 'sizeScale']
  // `world/effect/bloom.ts`: `intensity <= 0 ||`, the pass then idle.
  if (Number(held('intensity')) <= 0) {
    greyPass(rest, NEEDS.intensity)
    greyConvolution(all, NEEDS.intensity)
  }
  // `world/kindSwitches.ts`: `off: (values) => values.bloomQuality === 'off'`.
  if (inForce('bloomQuality') === 'off') {
    greyPass(['intensity', ...rest], NEEDS.quality)
    greyConvolution(all, NEEDS.quality)
  }
  return waits
}
