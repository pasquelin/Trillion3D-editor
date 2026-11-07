import { describe, expect, it } from 'vitest'
import { fitted, stacked } from './flyoutStack'

/** An anchor 20 high in a window 800 high, a gap of 2, and the 8 kept off the window's edges. */
const place = (top: number, height: number, above = false) =>
  stacked({ anchor: { top, bottom: top + 20 }, height, within: 800, gap: 2, above })

describe('a menu hung on its anchor’s edge', () => {
  it('opens under its field while it fits, uncapped', () => {
    expect(place(100, 300)).toEqual({ top: 122 })
  })

  it('opens over a field too low to hold it, rather than running off the window', () => {
    // 70 px under the field, 690 over it: the « Ciel » list low in the scene's Details.
    expect(place(700, 300)).toEqual({ top: 700 - 2 - 300 })
  })

  it('is capped to the room of the side it takes, so it scrolls instead of overflowing', () => {
    // 470 under, 290 over: under, cut to 470.
    expect(place(300, 500)).toEqual({ top: 322, maxHeight: 470 })
    // 270 under, 490 over: over, cut to 490 and reaching down to its anchor.
    expect(place(500, 600)).toEqual({ top: 8, maxHeight: 490 })
  })

  it('keeps its side when the other has no more room', () => {
    expect(place(390, 600)).toEqual({ top: 412, maxHeight: 380 })
  })

  it('mirrors the rule over its anchor', () => {
    expect(place(500, 300, true)).toEqual({ top: 500 - 2 - 300 })
    // 40 over a bar near the top, 720 under it: it opens under.
    expect(place(50, 300, true)).toEqual({ top: 72 })
    expect(place(50, 900, true)).toEqual({ top: 72, maxHeight: 720 })
  })
})

// A context menu at the pointer: moved into the window as an OS menu is, cut only when taller.
describe('a menu set at a point', () => {
  it('moves up to show every row when it fits the window but not below the point', () => {
    expect(fitted(400, 450, 800)).toEqual({ top: 342 })
  })

  it('stays at the point when it fits below it', () => {
    expect(fitted(100, 450, 800)).toEqual({ top: 100 })
  })

  it('is capped to the window, and scrolls, only when taller than it', () => {
    expect(fitted(400, 900, 800)).toEqual({ top: 8, maxHeight: 784 })
  })
})
