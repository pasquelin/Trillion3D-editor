import { describe, expect, it } from 'vitest'
import { frustumHeight, spentZoom } from './mainProjection'

describe('the orthographic box', () => {
  it('is as tall at the target as a 90° field of view is there', () => {
    expect(frustumHeight(90, 5)).toBeCloseTo(10)
  })

  it('grows with the distance to the target', () => {
    expect(frustumHeight(60, 20)).toBeCloseTo(2 * frustumHeight(60, 10))
  })
})

describe('a zoom spent as distance on the way back to perspective', () => {
  const target = { x: 0, y: 0, z: 0 }
  const planes = { near: 0.01, far: 10_000 }

  it('brings the camera closer by the zoom, along the same line', () => {
    expect(spentZoom({ x: 0, y: 0, z: 10 }, target, 2, planes)).toEqual({ x: 0, y: 0, z: 5 })
  })

  it('leaves the camera where it stands without a zoom', () => {
    const at = { x: 3, y: 4, z: 0 }

    expect(spentZoom(at, target, 1, planes)).toBe(at)
  })

  it('keeps the camera half a plane inside the near and far ones', () => {
    expect(spentZoom({ x: 0, y: 0, z: 1 }, target, 1_000, planes).z).toBeCloseTo(0.02)
    expect(spentZoom({ x: 0, y: 0, z: 100 }, target, 0.001, planes).z).toBeCloseTo(5_000)
  })
})
