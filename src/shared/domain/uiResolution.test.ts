import { describe, expect, it } from 'vitest'
import { DESIGN_RESOLUTION } from './ui'
import { isUiResolutionPreset, uiResolutionOf } from './uiResolution'

describe('the canvases an interface is drawn at', () => {
  it('names the preset a document is at, and calls anything else free', () => {
    expect(uiResolutionOf(DESIGN_RESOLUTION)).toBe('desktopHd')
    expect(uiResolutionOf({ width: 1280, height: 720 })).toBe('desktop720')
    expect(uiResolutionOf({ width: 1234, height: 567 })).toBe('free')
  })

  /** `free` measures nothing: what a canvas already is, never one to go to. */
  it('turns away free and an id read back from somewhere else', () => {
    expect(isUiResolutionPreset('desktopHd')).toBe(true)
    expect(isUiResolutionPreset('free')).toBe(false)
    expect(isUiResolutionPreset('retina')).toBe(false)
  })
})
