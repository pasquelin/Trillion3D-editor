import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import type { SettingInForce } from '@/features/settings/gates/useSettingInForce'
import { isRecord } from '@shared/guards'
import { engineDefault } from './engineDefaults'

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

const stepped = (name: string, field: FieldSchema): FieldSchema =>
  STEPS[name] === undefined ? field : { ...field, step: STEPS[name] }

/** The pass's own field `name` as a form of one row draws it; none until the schema names it. */
function passField(schema: EngineSchema, name: string): Record<string, FieldSchema> {
  const table = schema.objectDefaults
  const field = table?.fields?.[PASS]?.[name]
  if (!table || !field) return {}
  return { [name]: { ...stepped(name, field), default: engineDefault(table, PASS, null, name) } }
}

/** The bloom's fields the editor draws from the engine's schema, by the form that draws them. */
export type BloomForms = {
  method: Record<string, FieldSchema>
  /** What the Gaussian blurs alone read, beside the threshold and the size. */
  gaussian: Record<string, FieldSchema>
  /** The convolution's settings; its kernel is a picture, a slot of its own. */
  convolution: Record<string, FieldSchema>
}

export const bloomForms = (schema: EngineSchema): BloomForms => ({
  method: passField(schema, 'method'),
  gaussian: passField(schema, 'gaussianIntensity'),
  convolution: Object.fromEntries(
    Object.entries(schema.objectDefaults?.fields?.[PASS]?.convolution?.properties ?? {}).map(
      ([name, field]) => [name, stepped(name, field)],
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
 * first, the outermost cause said. `kernel`: whether the scene names a kernel picture, without
 * which the engine refuses the convolution and draws the Gaussian blurs. Paths are under the
 * engine's `modules/effects/bloom/`.
 */
export function bloomWaits(
  schema: EngineSchema,
  values: Readonly<Record<string, unknown>>,
  kernel: boolean,
  inForce: SettingInForce,
): BloomWaits {
  const waits: BloomWaits = { pass: {}, convolution: {} }
  const table = schema.objectDefaults
  const forms = bloomForms(schema)
  if (!table) return waits
  const held = (name: string) => values[name] ?? engineDefault(table, PASS, null, name)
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
  if (!convolves) {
    greyPass(['kernel'], NEEDS.convolution)
    greyConvolution(all, NEEDS.convolution)
  } else if (kernel) greyPass(['gaussianIntensity', 'threshold', 'sizeScale'], NEEDS.gaussian)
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
