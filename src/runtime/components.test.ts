import { describe, expect, it } from 'vitest'
import { createComponent } from '@/model/factory'
import {
  bodySamples,
  distanceToBody,
  insideBox,
  oscillate,
  oscillatorOf,
  rotatorSpeed,
  spin,
} from './components'

describe('rotator', () => {
  it('turns by speed × dt degrees on each axis', () => {
    expect(spin([0, 10, 0], [0, 90, 0], 0.5)).toEqual([0, 55, 0])
  })

  it('wraps the angles to stay within a half turn', () => {
    const [, y] = spin([0, 170, 0], [0, 90, 0], 1)
    expect(y).toBeCloseTo(-100)
  })

  it('reads a vector speed, a bare number as a turn around Y, and falls back on bad props', () => {
    expect(rotatorSpeed(createComponent('rotator', { speed: [10, 20, 30] }))).toEqual([10, 20, 30])
    expect(rotatorSpeed(createComponent('rotator', { speed: 45 }))).toEqual([0, 45, 0])
    expect(rotatorSpeed(createComponent('rotator', { speed: 'fast' }))).toEqual([0, 90, 0])
  })
})

describe('oscillator', () => {
  it('swings around its start by offset × sin(2πt / period)', () => {
    expect(oscillate([1, 2, 3], [0, 1, 0], 4, 0)).toEqual([1, 2, 3])
    expect(oscillate([1, 2, 3], [0, 1, 0], 4, 1)[1]).toBeCloseTo(3)
    expect(oscillate([1, 2, 3], [2, 0, 0], 4, 3)[0]).toBeCloseTo(-1)
    expect(oscillate([1, 2, 3], [0, 1, 0], 4, 4)[1]).toBeCloseTo(2)
  })

  it('refuses a period that is not positive', () => {
    expect(oscillatorOf(createComponent('oscillator', { offset: [3, 0, 0], period: 0 }))).toEqual({
      offset: [3, 0, 0],
      period: 2,
    })
  })
})

describe('trigger containment', () => {
  it('holds a point within the half sizes, borders included', () => {
    expect(insideBox([0.5, -1, 1.5], [1.5, 1, 1.5])).toBe(true)
    expect(insideBox([1.6, 0, 0], [1.5, 1, 1.5])).toBe(false)
    expect(insideBox([0, 1.01, 0], [1.5, 1, 1.5])).toBe(false)
  })

  it('finds a body standing on the floor inside a box that starts at the floor', () => {
    const extent: [number, number, number] = [1.5, 1, 1.5]
    const centre: [number, number, number] = [6, 1, -7]
    const samples = bodySamples([6.4, 0, -7.2], 1.76)
    const local = samples.map(([x, y, z]): [number, number, number] => [
      x - centre[0],
      y - centre[1],
      z - centre[2],
    ])
    expect(local.some(point => insideBox(point, extent))).toBe(true)
  })

  it('measures from a point to the body, not to its feet', () => {
    expect(distanceToBody([0, 1, 0.5], [0, 0, 0], 1.76)).toBeCloseTo(0.5)
    expect(distanceToBody([0, 3, 0], [0, 0, 0], 1.76)).toBeCloseTo(1.24)
    expect(distanceToBody([0, -1, 0], [0, 0, 0], 1.76)).toBeCloseTo(1)
  })
})
