import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CANVAS,
  layerAdjustment,
  pixelLayer,
  type CanvasState,
  type Layer,
} from './canvasState'
import { composedRule, mergeRule } from './paintRule'

const inverted = (id: string, visible = true) => ({
  ...pixelLayer(id, id),
  visible,
  adjustments: [layerAdjustment(`${id}-inv`, 'invert')],
})

const stacked = (...layers: CanvasState['layers']): CanvasState => ({ ...DEFAULT_CANVAS, layers })

/** Read on the stack each apply is handed: the same as the edit is asked, at a redo, at a jump. */
describe('the rule of a merge', () => {
  it('lets a plain merge run, and refuses a lower layer that is gone', () => {
    const state = stacked(pixelLayer('below', 'Below'), pixelLayer('above', 'Above'))

    expect(mergeRule(state, 'below', ['above'], true)).toBeNull()
    expect(mergeRule(state, 'gone', ['above'], true)).toBe('noLayer')
  })

  // Crushed onto a line, the lower layer has no way back into its pixels; an upper one crushed
  // simply draws nothing, which is what it shows.
  it('refuses a lower layer scaled to nothing, never an upper one', () => {
    const below = pixelLayer('below', 'Below')
    const above = pixelLayer('above', 'Above')
    const flat = { ...below.transform, scaleX: 0 }

    expect(mergeRule(stacked({ ...below, transform: flat }, above), 'below', ['above'], true)).toBe(
      'paintCrushed',
    )
    expect(mergeRule(stacked(below, { ...above, transform: flat }), 'below', ['above'], true)).toBe(
      null,
    )
  })

  // The merge, and the bake of its look, both write into its pixels.
  it('refuses a lower layer whose pixels are locked', () => {
    const below = pixelLayer('below', 'Below')
    const locked: Layer = { ...below, locked: { ...below.locked, pixels: true } }
    expect(mergeRule(stacked(locked, pixelLayer('above', 'Above')), 'below', ['above'], true)).toBe(
      'paintLocked',
    )
  })

  // Its look depends on what is under it, which the pixels it is baked into cannot keep.
  it('refuses a lower layer in another blend than normal', () => {
    const below: Layer = { ...pixelLayer('below', 'Below'), blend: 'multiply' }
    expect(mergeRule(stacked(below, pixelLayer('above', 'Above')), 'below', ['above'], true)).toBe(
      'mergeBlend',
    )
  })

  // Its passes are GLSL ES 3.00: baked on WebGL 1, the layer would be written wrong.
  it('refuses a grading the page cannot compile', () => {
    const graded = stacked(pixelLayer('below', 'Below'), inverted('above'))

    expect(mergeRule(graded, 'below', ['above'], false)).toBe('gradeNoWebGL')
    expect(mergeRule(graded, 'below', ['above'], true)).toBeNull()
  })
})

describe('the rule of the picture composed', () => {
  it('refuses a shown grading the page cannot compile, a hidden one never', () => {
    expect(composedRule(stacked(inverted('a')), false)).toBe('gradeNoWebGL')
    expect(composedRule(stacked(inverted('a')), true)).toBeNull()
    expect(composedRule(stacked(inverted('a', false), pixelLayer('b', 'B')), false)).toBeNull()
  })
})
