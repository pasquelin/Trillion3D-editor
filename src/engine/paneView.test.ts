import { describe, expect, it } from 'vitest'
import { isCameraView, sideViewHeight } from './paneView'

describe('how tall a side view sees', () => {
  it('holds the level whole, with room around it', () => {
    expect(sideViewHeight({ x: 40, y: 4, z: 30 })).toBeCloseTo(56)
  })

  // A frustum for a fifty-metre set shows a two-metre character as a dot, and the other way round.
  it('keeps a floor under a tiny level, and a height for an empty one', () => {
    expect(sideViewHeight({ x: 0.2, y: 0.2, z: 0.2 })).toBeCloseTo(1.5 * 1.4)
    expect(sideViewHeight(null)).toBe(6)
  })
})

describe('a view locked onto a camera', () => {
  it('is told apart from a side and from the free view', () => {
    expect(isCameraView({ kind: 'camera', nodeId: 'cam' })).toBe(true)
    expect(isCameraView('top')).toBe(false)
    expect(isCameraView('free')).toBe(false)
  })
})
