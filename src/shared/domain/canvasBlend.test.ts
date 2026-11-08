import { describe, expect, it } from 'vitest'
import { BLEND_MODES, blendOfComposite, compositeOfBlend } from './canvasBlend'

describe('a blend in an OpenRaster file', () => {
  it('reads back as the very mode it was written as, for every mode', () => {
    for (const mode of BLEND_MODES) expect(blendOfComposite(compositeOfBlend(mode))).toBe(mode)
  })

  it('writes the standard names where the format has them', () => {
    expect(compositeOfBlend('normal')).toBe('svg:src-over')
    expect(compositeOfBlend('multiply')).toBe('svg:multiply')
    expect(compositeOfBlend('linear-dodge')).toBe('svg:plus')
  })

  it('reads a mode it does not know as normal', () => {
    expect(blendOfComposite('svg:dst-in')).toBe('normal')
  })
})
