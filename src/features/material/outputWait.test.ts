import { describe, expect, it } from 'vitest'
import { MaterialProperties, type BlendMode, type MaterialDomain } from '@/model/materialAsset'
import { outputWait, type OutputReading } from './outputWait'

const reading = (
  patch: Partial<MaterialProperties> = {},
  wired: readonly string[] = [],
  more: Partial<OutputReading> = {},
): OutputReading => ({
  properties: MaterialProperties.parse(patch),
  domain: 'surface',
  surface: { kind: 'standard' },
  wired: new Set(wired),
  ...more,
})

describe('what a material’s output waits on', () => {
  // `outputs.ts`: `name === 'refraction'` reads `translucent || water`, `opacity` reads `water`.
  it('keeps Opacity and Refraction on water, which reads both', () => {
    const water = reading({}, ['phaseG'])
    expect(outputWait('opacity', water)).toBeNull()
    expect(outputWait('refraction', water)).toBeNull()
  })

  it('keeps Opacity on thin translucency', () => {
    expect(outputWait('opacity', reading({}, ['surfaceCoverage']))).toBeNull()
  })

  it('keeps Opacity on an opaque surface whose graph picks its shading model', () => {
    const picks = reading({ shadingModel: 'fromMaterialExpression' }, ['shadingModel'])
    expect(outputWait('opacity', picks)).toBeNull()
  })

  it('greys Opacity and Refraction on a plain opaque surface', () => {
    expect(outputWait('opacity', reading())).toBe('blend')
    expect(outputWait('refraction', reading())).toBe('blend')
  })

  it('reads them on a translucent one', () => {
    const glass = reading({ blendMode: 'translucent' })
    expect(outputWait('opacity', glass)).toBeNull()
    expect(outputWait('refraction', glass)).toBeNull()
  })

  // Wiring one of them is what makes the surface water or thin: they cannot wait on themselves.
  it('offers the water and thin outputs before any is wired', () => {
    expect(outputWait('phaseG', reading())).toBeNull()
    expect(outputWait('surfaceCoverage', reading())).toBeNull()
  })

  // `outputs.ts`, `OPAQUE_PASS_OUTPUTS`: read by the opaque and masked passes alone.
  it.each(['cloth', 'displacement', 'clearCoatBottomNormal'])(
    '%s has no effect on a translucent surface',
    output => {
      expect(outputWait(output, reading({ blendMode: 'translucent' }))).toBe('translucent')
      expect(outputWait(output, reading())).toBeNull()
    },
  )

  // `outputs.ts`: a surface that is not lit reads `UNLIT_OUTPUTS` alone.
  it('a surface of the unlit kind reads little', () => {
    const flat = reading({}, [], { surface: { kind: 'basic' } })
    for (const output of ['baseColor', 'metallic', 'normal', 'clearCoat', 'phaseG'])
      expect(outputWait(output, flat)).toBe('unlit')
    for (const output of ['emissive', 'worldPositionOffset', 'pixelDepthOffset'])
      expect(outputWait(output, flat)).toBeNull()
  })

  // `pixelModel.ts`: the unlit model clears the lit flag; `shadingReflects`: no light reaches it.
  it('the unlit shading model leaves out what only light reads, not the colour', () => {
    const model = reading({ shadingModel: 'unlit' })
    for (const output of ['metallic', 'roughness', 'normal', 'specular'])
      expect(outputWait(output, model)).toBe('unlit')
    expect(outputWait('baseColor', model)).toBeNull()
    expect(outputWait('emissive', model)).toBeNull()
  })

  it('the shading model waits on the graph being asked to pick it', () => {
    expect(outputWait('shadingModel', reading())).toBe('model')
    expect(
      outputWait('shadingModel', reading({ shadingModel: 'fromMaterialExpression' })),
    ).toBeNull()
  })

  it('the mask waits on a masked surface', () => {
    expect(outputWait('opacityMask', reading())).toBe('blend')
    expect(outputWait('opacityMask', reading({ blendMode: 'masked' }))).toBeNull()
  })

  it('a post process reads its opacity only when asked to', () => {
    const domain: MaterialDomain = 'postProcess'
    expect(outputWait('opacity', reading({}, [], { domain }))).toBe('blend')
    expect(
      outputWait('opacity', reading({ blendableOutputAlpha: true }, [], { domain })),
    ).toBeNull()
  })

  it('says nothing of the other domains, which read what they list', () => {
    expect(outputWait('emissive', reading({}, [], { domain: 'lightFunction' }))).toBeNull()
  })

  // A shadow catcher is always blended: the Blend Mode row cannot change what waits on a blend.
  const MODES: BlendMode[] = ['masked', 'translucent']
  it.each(MODES)('a shadow catcher %s waits on its surface', mode => {
    const catcher = reading({ blendMode: mode }, [], { surface: { kind: 'shadow' } })
    expect(outputWait('opacityMask', catcher)).toBe('shadow')
    expect(outputWait('cloth', catcher)).toBe('translucent')
    expect(outputWait('opacity', catcher)).toBeNull()
  })
})
