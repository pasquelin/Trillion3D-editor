import { describe, expect, it } from 'vitest'
import { BLEND_MODES } from '@shared/domain/canvasBlend'
import { blendIndex, STYLE_FRAGMENTS, STYLE_PASSES } from './styleShaders'

describe('the fragments of the layer styles', () => {
  // Without it Pixi compiles a filter as GLSL ES 1.00, where `texelFetch` and a loop bounded by a
  // uniform do not exist: on a real GPU the pass fails, and a styled layer would vanish.
  it.each(Object.entries(STYLE_FRAGMENTS))('%s is GLSL ES 3.00 from its first line', (_, glsl) => {
    expect(glsl.startsWith('#version 300 es\n')).toBe(true)
    expect(glsl).toContain('precision highp float;')
    expect(glsl).toContain('out vec4 finalColor;')
    expect(glsl).not.toMatch(/gl_FragColor|texture2D|varying/)
  })

  it('are every pass the styles draw through, and no other', () => {
    expect([...STYLE_PASSES].sort()).toEqual(Object.keys(STYLE_FRAGMENTS).sort())
  })

  it('offer the colour overlay every blend mode a layer has, each its own case', () => {
    expect(BLEND_MODES.map(blendIndex)).toEqual(BLEND_MODES.map((_, at) => at))
    for (let mode = 1; mode < BLEND_MODES.length; mode += 1)
      expect(STYLE_FRAGMENTS.composite).toContain(`case ${mode}:`)
  })
})
