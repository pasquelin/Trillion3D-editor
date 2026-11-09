import { describe, expect, it } from 'vitest'
import { groupLayer, pixelLayer, type LayerStyle, type LayerStyles } from './canvasState'
import {
  blurPlan,
  defaultStyle,
  distanceReach,
  drawOrder,
  drawnStyles,
  hasStyles,
  jumpSteps,
  matteOf,
  readStyles,
  shadowOffset,
  STYLE_KINDS,
  STYLE_RANGE,
  styleMargin,
  strokeBand,
  styleWith,
  stylesWithout,
} from './layerStyles'

const every = (enabled = true): LayerStyles =>
  Object.fromEntries(STYLE_KINDS.map(kind => [kind, { ...defaultStyle(kind), enabled }]))

describe('where a shadow falls', () => {
  it('is cast away from the light, Photoshop’s way: 90 lights from above, y down', () => {
    const below = shadowOffset(90, 10)
    expect(below.x).toBeCloseTo(0)
    expect(below.y).toBeCloseTo(10)

    const left = shadowOffset(0, 10)
    expect(left.x).toBeCloseTo(-10)
    expect(left.y).toBeCloseTo(0)

    // The default light, from the top left: the shadow goes down and right.
    const usual = shadowOffset(120, 10)
    expect(usual.x).toBeCloseTo(5)
    expect(usual.y).toBeCloseTo(8.660254)
  })
})

describe('a matte', () => {
  it('grows the spread’s share of the size hard and blurs the rest, half of it a deviation', () => {
    expect(matteOf({ size: 10, spread: 0 })).toEqual({ dilate: 0, sigma: 5 })
    expect(matteOf({ size: 10, spread: 0.5 })).toEqual({ dilate: 5, sigma: 2.5 })
    expect(matteOf({ size: 10, spread: 1 })).toEqual({ dilate: 10, sigma: 0 })
  })

  it('blurs small at full size, wide on a halved picture', () => {
    expect(blurPlan(0)).toEqual({ level: 0, sigma: 0, reach: 0 })
    expect(blurPlan(2.5)).toEqual({ level: 0, sigma: 2.5, reach: 8 })
    expect(blurPlan(4).level).toBe(0)
    expect(blurPlan(4.5).level).toBe(1)
    expect(blurPlan(125).level).toBe(5)
  })

  // What halving and growing back blur already is taken off: the whole spreads as asked.
  it('keeps the whole blur at the deviation asked, whatever the level', () => {
    for (const sigma of [4.5, 9, 30, 125]) {
      const { level, sigma: left } = blurPlan(sigma)
      const scale = 2 ** level
      const already = (4 ** level - 1) / 12 + (scale * scale) / 6
      expect(level).toBeGreaterThan(0)
      expect(Math.sqrt((left * scale) ** 2 + already)).toBeCloseTo(sigma, 6)
    }
  })

  // A blur whose taps are spread wider than a pixel combs: none is, at any size a style takes.
  it('never takes more than a dozen taps a side, a pixel apart', () => {
    for (let size = 0; size <= STYLE_RANGE.size.max; size += 1) {
      expect(blurPlan(matteOf({ size, spread: 0 }).sigma).reach).toBeLessThanOrEqual(12)
    }
  })
})

describe('the order styles are drawn in', () => {
  it('is Photoshop’s, bottom first: shadows and glow under the pixels, the stroke on top', () => {
    expect(drawOrder(every()).map(([kind]) => kind)).toEqual([
      'dropShadow',
      'outerGlow',
      'colorOverlay',
      'innerGlow',
      'innerShadow',
      'stroke',
    ])
  })

  it('leaves out what is switched off', () => {
    const styles = { ...every(false), stroke: defaultStyle('stroke') }
    expect(drawOrder(styles).map(([kind]) => kind)).toEqual(['stroke'])
    expect(drawOrder(undefined)).toEqual([])
  })

  it('is drawn on a layer with pixels of its own, one style on at least', () => {
    expect(hasStyles({ ...pixelLayer('a', 'A'), styles: every() })).toBe(true)
    expect(hasStyles({ ...pixelLayer('a', 'A'), styles: every(false) })).toBe(false)
    expect(hasStyles({ ...groupLayer('g', 'G', []), styles: every() })).toBe(false)
  })
})

describe('the room and the distances a style needs', () => {
  it('draws room around the picture for what can reach back in, rounded up and capped', () => {
    expect(styleMargin(undefined)).toBe(0)
    // 5 cast, 3 deviations of 2.5, 2 more: 14.5, rounded up to 16.
    expect(styleMargin({ dropShadow: defaultStyle('dropShadow') })).toBe(16)
    const far = { ...defaultStyle('dropShadow'), distance: 1000, size: 250 }
    // Past 512, what lies outside the frame casts nothing into it.
    expect(styleMargin({ dropShadow: far })).toBe(512)
    // An overlay reaches nowhere.
    expect(styleMargin({ colorOverlay: defaultStyle('colorOverlay') })).toBe(0)
  })

  it('knows distances only as far as a stroke or a grown matte reads them', () => {
    expect(distanceReach({ dropShadow: defaultStyle('dropShadow') })).toBe(0)
    expect(distanceReach({ stroke: { ...defaultStyle('stroke'), size: 10 } })).toBe(12)
    const centred: LayerStyle = { ...defaultStyle('stroke'), size: 10, position: 'center' }
    expect(distanceReach({ stroke: centred })).toBe(7)
    const grown = { ...defaultStyle('outerGlow'), size: 20, spread: 0.5 }
    expect(distanceReach({ outerGlow: grown })).toBe(12)
  })

  it('floods from the power of two past the reach down to one, then once more', () => {
    expect(jumpSteps(0)).toEqual([])
    expect(jumpSteps(3)).toEqual([2, 1, 1])
    expect(jumpSteps(252)).toEqual([128, 64, 32, 16, 8, 4, 2, 1, 1])
  })

  it('runs a stroke outside, inside or astride the edge', () => {
    expect(strokeBand({ size: 6, position: 'outside' })).toEqual({ outside: 6, inside: 0 })
    expect(strokeBand({ size: 6, position: 'inside' })).toEqual({ outside: 0, inside: 6 })
    expect(strokeBand({ size: 6, position: 'center' })).toEqual({ outside: 3, inside: 3 })
  })
})

describe('reading and setting styles', () => {
  it('holds every field to its range, a stroke to a pixel at least', () => {
    const read = readStyles({
      stroke: {
        enabled: false,
        color: 0x123456,
        opacity: 3,
        angle: -400,
        size: 0,
        position: 'sideways',
        blend: 'multiply',
      },
    })?.stroke
    expect(read).toMatchObject({
      enabled: false,
      color: 0x123456,
      opacity: 1,
      angle: -180,
      size: 1,
      position: 'outside',
      blend: 'multiply',
    })
  })

  it('reads nothing back from nothing worth reading', () => {
    expect(readStyles(undefined)).toBeUndefined()
    expect(readStyles({ sparkle: {} })).toBeUndefined()
    expect(readStyles({ stroke: { size: 4 } })?.stroke?.size).toBe(4)
  })

  it('adds a style at its defaults, then lays what is given over what it holds', () => {
    const added = styleWith(undefined, 'dropShadow', { distance: 12 })
    expect(added.dropShadow).toEqual({ ...defaultStyle('dropShadow'), distance: 12 })
    const set = styleWith(added, 'dropShadow', { opacity: 0.5 })
    expect(set.dropShadow).toMatchObject({ distance: 12, opacity: 0.5 })
  })

  it('draws none on a layer with no pixels of its own, whatever a file gave it', () => {
    const stroke = { stroke: defaultStyle('stroke') }
    expect(drawnStyles({ ...pixelLayer('a', 'A'), styles: stroke }).map(([kind]) => kind)).toEqual([
      'stroke',
    ])
    expect(drawnStyles({ ...groupLayer('g', 'G', []), styles: stroke })).toEqual([])
  })

  it('takes styles away, and leaves nothing once none is left', () => {
    const styles = { stroke: defaultStyle('stroke'), colorOverlay: defaultStyle('colorOverlay') }
    const kept = stylesWithout(styles, 'stroke')
    expect(kept).toEqual({ colorOverlay: styles.colorOverlay })
    expect(stylesWithout(kept, 'colorOverlay')).toBeUndefined()
  })
})
