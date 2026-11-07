import { describe, expect, it } from 'vitest'
import { attenuationOf } from '@/model/sound'
import { airCutoff, attenuationGain, curveAt, listenerAxes, turned, type Pose } from './attenuation'

const AT_ORIGIN: Pose = { position: [0, 0, 0], quaternion: { x: 0, y: 0, z: 0, w: 1 } }
/** A quarter turn about +Y: the actor's forward (-Z) now points along -X. */
const QUARTER = Math.SQRT1_2
const TURNED: Pose = { position: [0, 0, 0], quaternion: { x: 0, y: QUARTER, z: 0, w: QUARTER } }

describe('the attenuation curves', () => {
  it('falls in a straight line, whole at the shape and silent at the end of the falloff', () => {
    expect(curveAt('linear', 0, 10)).toBe(1)
    expect(curveAt('linear', 5, 10)).toBeCloseTo(0.5)
    expect(curveAt('linear', 12, 10)).toBe(0)
  })

  it('falls fast then slowly along the logarithmic and inverse curves', () => {
    expect(curveAt('logarithmic', 5, 10)).toBeCloseTo(0.5 * -Math.log(0.5))
    expect(curveAt('logarithmic', 0.1, 10)).toBe(1)
    expect(curveAt('inverse', 5, 10)).toBeCloseTo(0.04)
  })

  it('falls slowly then fast along the reversed logarithm', () => {
    expect(curveAt('logReverse', 5, 10)).toBeCloseTo(1 + 0.5 * Math.log(0.5))
    expect(curveAt('logReverse', 11, 10)).toBe(0)
  })

  it('loses its decibels at the end of a natural sound, then keeps falling, holds or goes silent', () => {
    expect(curveAt('naturalSound', 10, 10, { dbAtMax: -20, mode: 'continues' })).toBeCloseTo(0.1)
    expect(curveAt('naturalSound', 20, 10, { dbAtMax: -20, mode: 'continues' })).toBeCloseTo(0.01)
    expect(curveAt('naturalSound', 20, 10, { dbAtMax: -20, mode: 'hold' })).toBeCloseTo(0.1)
    expect(curveAt('naturalSound', 20, 10, { dbAtMax: -20, mode: 'silent' })).toBe(0)
  })
})

describe('the shapes a sound is heard from', () => {
  it('is whole inside the sphere, and falls over the falloff past it', () => {
    const settings = attenuationOf({ radius: 4, falloffDistance: 36 })
    expect(attenuationGain(settings, AT_ORIGIN, [3, 0, 0])).toBe(1)
    expect(attenuationGain(settings, AT_ORIGIN, [0, 0, 22])).toBeCloseTo(0.5)
    expect(attenuationGain(settings, AT_ORIGIN, [40, 0, 0])).toBe(0)
  })

  it('is heard the same everywhere when it does not attenuate', () => {
    expect(attenuationGain(attenuationOf({ attenuate: false }), AT_ORIGIN, [500, 0, 0])).toBe(1)
  })

  it('measures a box from its sides, in its own turned frame', () => {
    const settings = attenuationOf({ shape: 'box', extent: [10, 1, 1], falloffDistance: 10 })
    expect(attenuationGain(settings, AT_ORIGIN, [9, 0, 0])).toBe(1)
    expect(attenuationGain(settings, AT_ORIGIN, [0, 0, 6])).toBeCloseTo(0.5)
    // Turned a quarter, its long side runs along Z.
    expect(attenuationGain(settings, TURNED, [0, 0, 9])).toBe(1)
  })

  it('stands a capsule along the actor’s up', () => {
    const settings = attenuationOf({
      shape: 'capsule',
      radius: 1,
      halfHeight: 5,
      falloffDistance: 10,
    })
    expect(attenuationGain(settings, AT_ORIGIN, [0, 4.5, 0])).toBe(1)
    expect(attenuationGain(settings, AT_ORIGIN, [6, 0, 0])).toBeCloseTo(0.5)
  })

  it('hears a cone ahead of the actor (-Z), and fades it off its axis', () => {
    const settings = attenuationOf({
      shape: 'cone',
      radius: 10,
      coneAngle: 30,
      coneFalloffAngle: 30,
      falloffDistance: 10,
    })
    expect(attenuationGain(settings, AT_ORIGIN, [0, 0, -5])).toBe(1)
    // 45° off: halfway through the angular falloff.
    expect(attenuationGain(settings, AT_ORIGIN, [3, 0, -3])).toBeCloseTo(0.5)
    expect(attenuationGain(settings, AT_ORIGIN, [0, 0, 5])).toBe(0)
    // Turned a quarter, the cone looks down -X.
    expect(attenuationGain(settings, TURNED, [-5, 0, 0])).toBe(1)
  })
})

describe('air absorption', () => {
  it('maps the distance past the radius onto the two cutoffs, open when off', () => {
    const settings = attenuationOf({
      airAbsorption: true,
      radius: 0,
      lpfDistanceMin: 10,
      lpfDistanceMax: 30,
      lpfFrequencyAtMin: 20000,
      lpfFrequencyAtMax: 2000,
    })
    expect(airCutoff(settings, AT_ORIGIN, [5, 0, 0])).toBe(20000)
    expect(airCutoff(settings, AT_ORIGIN, [20, 0, 0])).toBeCloseTo(11000)
    expect(airCutoff(settings, AT_ORIGIN, [50, 0, 0])).toBe(2000)
    expect(airCutoff(attenuationOf({}), AT_ORIGIN, [50, 0, 0])).toBe(20000)
  })
})

describe('the listener', () => {
  it('faces where the camera looks, its up its up', () => {
    expect(listenerAxes(AT_ORIGIN.quaternion)).toEqual({ forward: [0, 0, -1], up: [0, 1, 0] })
    const { forward } = listenerAxes(TURNED.quaternion)
    expect(forward[0]).toBeCloseTo(-1)
    expect(forward[2]).toBeCloseTo(0)
  })

  it('turns a vector by a rotation', () => {
    const [x, , z] = turned([1, 0, 0], TURNED.quaternion)
    expect(x).toBeCloseTo(0)
    expect(z).toBeCloseTo(-1)
  })
})
