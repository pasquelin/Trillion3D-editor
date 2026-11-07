import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, GIZMO_SIZE } from '@shared/domain/settings'
import source from './viewport.ts?raw'

/**
 * Ported from AI Desktop Studio's `sceneRendererGizmoSize.test.ts`. That the handle size reaches
 * the gizmo at all, read as text: the viewport needs a WebGPU world to exist.
 */
describe('the viewport and the size of its handles', () => {
  it('gives the handles a size CAPPED to what they hold, never the setting raw', () => {
    expect(source).toContain('gizmoSizeFor(handleSize,')
    expect(source).not.toContain('setSize(handleSize')
  })

  /**
   * Three calls. On attach, so handles put on an object do not come up at the engine's default;
   * on a change of the setting, so it is seen without waiting for the next selection; and on every
   * FRAME, because the cap reads the distance and the distance moves on every notch of the wheel.
   */
  it('applies it on attach, on a change of the setting AND on every frame', () => {
    expect(source.match(/fitHandleSize\(one\)/g)).toHaveLength(3)
  })
})

describe('what the handle size is allowed to be', () => {
  // Three quarters of what the object measures: the handles read as belonging to it without
  // tracing its outline, which is what wrapping it exactly ended up looking like.
  it('opens at three quarters of what it holds', () => {
    expect(DEFAULT_SETTINGS.three.gizmoSize).toBe(0.75)
  })

  /**
   * The studio opens at the bottom of the range — handles that wrap the object exactly — and the
   * range reaches TWICE that: a small part is easier to work on with the handles standing clear
   * of its outline than hugging it. The library's own default of 1 sits inside either way.
   */
  it('opens at the floor of a range that reaches twice the object', () => {
    expect(GIZMO_SIZE.min).toBe(DEFAULT_SETTINGS.three.gizmoSize)
    expect(GIZMO_SIZE.max).toBe(2)
  })
})
