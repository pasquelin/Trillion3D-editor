import { describe, expect, it } from 'vitest'
import { hexToLinear } from './color'
import { colourFromLinearRgb } from './domain/color'

describe('colour vectors', () => {
  it('reads a picker colour as linear light and gives it back unchanged', () => {
    expect(hexToLinear('#808080')[0]).toBe(0.2159)
    expect(colourFromLinearRgb(hexToLinear('#3a7fd2'))).toBe('#3a7fd2')
  })

  it('shows an HDR tint past 1 at full', () => {
    expect(colourFromLinearRgb([4, 0, 0.5])).toBe('#ff00bc')
  })
})
