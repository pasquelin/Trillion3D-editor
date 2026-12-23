import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import schemaText from '../../../public/engine/schema.json?raw'
import type { SettingInForce } from '@/features/settings/gates/useSettingInForce'
import type { KernelReading } from '@/runtime/bloomKernel'
import { bloomForms, bloomWaits } from './bloomFields'

const schema: EngineSchema = JSON.parse(schemaText)
const drawn: SettingInForce = name => (name === 'bloomQuality' ? 'highest' : undefined)
const waits = (
  values: Record<string, unknown>,
  kernel: KernelReading | null = null,
  inForce = drawn,
) => bloomWaits(schema, values, kernel, inForce)
const CONVOLUTION = [
  'intensity',
  'scatterDispersion',
  'size',
  'preFilterMin',
  'preFilterMax',
  'preFilterMult',
  'bufferScale',
]
const need = (name: string) => `details.post.needs.${name}`

describe("the scene's bloom, from the engine's schema", () => {
  it('draws the method, the Gaussian strength and every setting of the convolution', () => {
    const forms = bloomForms(schema)

    expect(forms.method.method).toMatchObject({ default: 'gaussian' })
    expect(forms.gaussian.gaussianIntensity).toMatchObject({ minimum: 0, default: 1 })
    expect(Object.keys(forms.convolution)).toEqual(CONVOLUTION)
    expect(forms.convolution.bufferScale).toMatchObject({ minimum: 0, default: 0.133 })
  })

  it('takes the bounds and the defaults of the rows of its own from the engine', () => {
    expect(bloomForms(schema).own).toMatchObject({
      intensity: { minimum: 0, default: 0.675 },
      threshold: { minimum: -1, default: -1 },
      sizeScale: { minimum: 0, default: 4 },
    })
  })

  it('greys the convolution alone while the Gaussian blurs draw', () => {
    const { pass, convolution } = waits({}, 'read')

    expect(pass).toEqual({ kernel: need('bloomConvolution') })
    expect(convolution).toEqual(
      Object.fromEntries(CONVOLUTION.map(name => [name, need('bloomConvolution')])),
    )
  })

  it('leaves the Gaussian blurs live until the convolution has its kernel', () => {
    const asked = { method: 'convolution' }

    expect(waits(asked).pass).toEqual({})
    expect(waits(asked).convolution.size).toBe(need('bloomKernel'))
    expect(waits(asked, 'reading')).toEqual({ pass: {}, convolution: {} })
    expect(waits(asked, 'failed').pass).toEqual({})
    expect(waits(asked, 'failed').convolution.size).toBe(need('bloomKernelUnread'))
    expect(waits(asked, 'read').pass).toEqual({
      gaussianIntensity: need('bloomGaussian'),
      threshold: need('bloomGaussian'),
      sizeScale: need('bloomGaussian'),
    })
    expect(waits(asked, 'read').convolution).toEqual({})
  })

  it('greys what a share of 0, or a ceiling under the threshold, leaves without effect', () => {
    const of = (convolution: Record<string, number>) =>
      waits({ method: 'convolution', convolution }, 'read').convolution

    expect(of({ preFilterMax: 2 })).toEqual({ preFilterMult: need('bloomBoost') })
    const off = of({ intensity: 0 })
    expect(off.intensity).toBeUndefined()
    expect(off.scatterDispersion).toBeUndefined()
    expect(off.size).toBe(need('bloomSpread'))
  })

  it('says the outermost cause: the quality, then the intensity', () => {
    const off = waits({ intensity: 0 }, null, () => 'off')
    expect(off.pass.intensity).toBe('engineFields.gates.image.bloomQualityOn')
    expect(off.pass.method).toBe('engineFields.gates.image.bloomQualityOn')
    const none = waits({ intensity: 0 })
    expect(none.pass.intensity).toBeUndefined()
    expect(none.pass.method).toBe(need('bloomIntensity'))
    expect(none.convolution.size).toBe(need('bloomIntensity'))
  })
})
