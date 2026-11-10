import { describe, expect, it } from 'vitest'
import type { VehicleSettings } from '@/model/level'
import { aeroForces, axesOf, liftCoefficient, movedThrottle } from './aerodynamics'
import { DEG } from '@shared/vec3'
import { carSpecOf, pedalsOf } from './machines'

const LEVEL = { x: 0, y: 0, z: 0, w: 1 }
const PLANE = { maxThrust: 16_000, wingArea: 20, stallAngle: 16, agility: 1.2, drag: 0.04 }
const near = (value: number, expected: number) => expect(value).toBeCloseTo(expected, 6)

describe('the car', () => {
  const settings: VehicleSettings = {
    wheels: [],
    wheelRadius: 0.35,
    wheelWidth: 0.25,
    suspensionLength: 0.4,
    maxSteerAngle: 30,
    maxTorque: 500,
    drive: 'all',
  }

  it('hands ADS’s lock, torque and wheels to the engine as they are', () => {
    const spec = carSpecOf(settings, { x: 1, y: 1 })
    near(spec.maxSteerAngle ?? 0, 30 * DEG)
    expect(spec.turnRadius).toBeUndefined()
    expect(spec).toMatchObject({
      drive: 'all',
      suspensionTravel: 0.4,
      maxTorque: 500,
      wheelRadius: 0.35,
      wheelWidth: 0.25,
      gears: [2.66, 1.78, 1.3, 1, 0.74],
    })
  })

  it('sizes the wheels on the body’s scale, and drives nothing at no torque', () => {
    const spec = carSpecOf({ ...settings, maxTorque: 0, maxSteerAngle: 0 }, { x: 2, y: 3 })
    near(spec.wheelRadius, 0.35 * 3)
    near(spec.wheelWidth, 0.25 * 2)
    expect(spec.maxTorque).toBe(0)
    // No lock: the engine's angle refuses 0, a radius no turn reaches stands for it.
    expect(spec.maxSteerAngle).toBeUndefined()
  })

  it('splits ADS’s one pedal into the engine’s accelerator and brake; the hand brake cuts the throttle', () => {
    expect(pedalsOf(0.5, -2, false)).toEqual({
      throttle: 0.5,
      brake: 0,
      steer: -1,
      handbrake: false,
    })
    expect(pedalsOf(-1, 0, false)).toEqual({ throttle: 0, brake: 1, steer: 0, handbrake: false })
    expect(pedalsOf(1, 0, true)).toEqual({ throttle: 0, brake: 0, steer: 0, handbrake: true })
    expect(pedalsOf(Number.NaN, 0, false).throttle).toBe(0)
  })
})

describe('the aeroplane', () => {
  it('pushes along its nose standing still, and answers no stick without air', () => {
    const aero = aeroForces(
      PLANE,
      { throttle: 1, pitch: 1, roll: 1, yaw: 1 },
      axesOf(LEVEL),
      {
        x: 0,
        y: 0,
        z: 0,
      },
      { x: 0, y: 0, z: 0 },
    )
    near(aero.force.x, 0)
    near(aero.force.y, 0)
    near(aero.force.z, -16_000)
    expect(aero.torque).toEqual({ x: 0, y: 0, z: 0 })
  })

  it('lifts in level flight, and pulls the nose up on a stick pulled back', () => {
    const fast = { x: 0, y: 0, z: -50 }
    const pulled = aeroForces(
      PLANE,
      { throttle: 0, pitch: 1, roll: 0, yaw: 0 },
      axesOf(LEVEL),
      fast,
      {
        x: 0,
        y: 0,
        z: 0,
      },
    )
    expect(pulled.force.y).toBeGreaterThan(0)
    // Nose up is a positive turn about the airframe's right (+X).
    expect(pulled.torque.x).toBeGreaterThan(0)
  })

  it('meets a spin with a torque against it, the airframe’s damping', () => {
    const torqueAt = (spin: { x: number; y: number; z: number }) =>
      aeroForces(
        PLANE,
        { throttle: 0, pitch: 0, roll: 0, yaw: 0 },
        axesOf(LEVEL),
        { x: 0, y: 0, z: -50 },
        spin,
      ).torque
    expect(torqueAt({ x: 0, y: 0, z: 1 }).z).toBeLessThan(torqueAt({ x: 0, y: 0, z: 0 }).z)
  })

  it('stalls past its angle, lift falling to nothing at twice it', () => {
    const stall = 16 * DEG
    expect(liftCoefficient(stall * 2, stall)).toBe(0)
    expect(liftCoefficient(stall, stall)).toBeGreaterThan(liftCoefficient(stall * 0.5, stall))
  })

  it('moves the throttle lever at a quarter a second, held between 0 and 1', () => {
    near(movedThrottle(0.6, 1, 1), 0.85)
    expect(movedThrottle(0.9, 1, 1)).toBe(1)
    expect(movedThrottle(0.1, -1, 1)).toBe(0)
  })
})
