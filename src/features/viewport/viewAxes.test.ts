import { describe, expect, it } from 'vitest'
import { DEG, fromAxisAngle, multiply, type Quat } from '@shared/vec3'
import { axesSeenBy, cameraReading, headingOf, type SeenAxis, type ViewAxis } from './viewAxes'

const AHEAD: Quat = { x: 0, y: 0, z: 0, w: 1 }
/** Turned −90° about X: looking straight down, the screen's top towards −Z (the top view). */
const FROM_ABOVE = fromAxisAngle({ x: 1, y: 0, z: 0 }, -90 * DEG)
/** Turned 90° about Y: looking towards −X. */
const TURNED_LEFT = fromAxisAngle({ x: 0, y: 1, z: 0 }, 90 * DEG)
/** Turned −90° about Y: looking towards +X. */
const TURNED_RIGHT = fromAxisAngle({ x: 0, y: 1, z: 0 }, -90 * DEG)

const seen = (turn: Quat, axis: ViewAxis): SeenAxis => {
  const one = axesSeenBy(turn).find(arm => arm.axis === axis)
  if (!one) throw new Error(`no ${axis} axis`)
  return one
}

const near = (value: number) => expect.closeTo(value, 6)

describe('the tripod', () => {
  it('shows X to the right and Y up to a camera looking down −Z, Z straight at it', () => {
    expect(seen(AHEAD, 'x')).toEqual({ axis: 'x', x: near(1), y: near(0), toward: near(0) })
    // Up the screen is y negative: the tripod is drawn in SVG, whose y runs down.
    expect(seen(AHEAD, 'y')).toEqual({ axis: 'y', x: near(0), y: near(-1), toward: near(0) })
    expect(seen(AHEAD, 'z')).toEqual({ axis: 'z', x: near(0), y: near(0), toward: near(1) })
  })

  it('shows Z down the screen and Y at the eye to a camera from above', () => {
    expect(seen(FROM_ABOVE, 'x')).toMatchObject({ x: near(1), y: near(0) })
    expect(seen(FROM_ABOVE, 'z')).toMatchObject({ x: near(0), y: near(1), toward: near(0) })
    expect(seen(FROM_ABOVE, 'y')).toMatchObject({ x: near(0), y: near(0), toward: near(1) })
  })

  it('shows X pointing away to a camera looking towards +X, Z to its right', () => {
    expect(seen(TURNED_RIGHT, 'x')).toMatchObject({ x: near(0), y: near(0), toward: near(-1) })
    expect(seen(TURNED_RIGHT, 'z')).toMatchObject({ x: near(1), y: near(0) })
    // Turned the other way, X comes at the eye and Z goes to the left.
    expect(seen(TURNED_LEFT, 'x').toward).toBeCloseTo(1)
    expect(seen(TURNED_LEFT, 'z')).toMatchObject({ x: near(-1), y: near(0) })
  })

  it('lists the axes in X, Y, Z order, each with how much it points at the eye', () => {
    expect(axesSeenBy(AHEAD).map(one => one.axis)).toEqual(['x', 'y', 'z'])
    expect(seen(AHEAD, 'z').toward).toBeCloseTo(1)
  })
})

describe('the heading', () => {
  it('reads yaw 0 and pitch 0 looking down −Z', () => {
    expect(headingOf(AHEAD)).toEqual({ yaw: near(0), pitch: near(0) })
  })

  it('reads a turn to the left as a positive yaw', () => {
    expect(headingOf(TURNED_LEFT).yaw).toBeCloseTo(90)
  })

  it('reads straight down as pitch −90, its yaw taken from the camera’s right side', () => {
    expect(headingOf(FROM_ABOVE)).toEqual({ yaw: near(0), pitch: near(-90) })
    // Turned left, then tipped down about its own right side.
    expect(headingOf(multiply(TURNED_LEFT, FROM_ABOVE))).toEqual({
      yaw: near(90),
      pitch: near(-90),
    })
  })
})

describe('the reading', () => {
  it('writes metres to the centimetre and degrees whole, in the reader’s language', () => {
    const pitched = fromAxisAngle({ x: 1, y: 0, z: 0 }, -30.4 * DEG)
    expect(cameraReading({ x: 1.234, y: 1500, z: -7.891 }, pitched, 'fr')).toEqual({
      x: '1,23',
      y: '1 500,00',
      z: '-7,89',
      yaw: '0',
      pitch: '-30',
    })
    expect(cameraReading({ x: 1.234, y: 0, z: 2 }, AHEAD, 'en')).toMatchObject({
      x: '1.23',
      y: '0.00',
      z: '2.00',
    })
  })

  it('never shows a minus on a zero, nor −180 for 180', () => {
    const behind = fromAxisAngle({ x: 0, y: 1, z: 0 }, -179.9 * DEG)
    expect(cameraReading({ x: -0.001, y: -0.004, z: 0 }, behind, 'en')).toMatchObject({
      x: '0.00',
      y: '0.00',
      yaw: '180',
    })
  })
})
