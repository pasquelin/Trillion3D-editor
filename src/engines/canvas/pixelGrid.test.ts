import { describe, expect, it } from 'vitest'
import { gridIsLegible, onWholePixels } from './pixelGrid'

describe('gridIsLegible', () => {
  it('gives up before the lines close into a wash', () => {
    expect(gridIsLegible(6)).toBe(true)
    expect(gridIsLegible(4)).toBe(false)
  })
})

describe('onWholePixels', () => {
  it('rounds a corner to the nearest pixel on both axes', () => {
    expect(onWholePixels({ x: 3.4, y: -1.6 })).toEqual({ x: 3, y: -2 })
  })
})
