import { describe, expect, it } from 'vitest'
import type { VehicleSettings } from '@/model/level'
import { aeroForces, axesOf, liftCoefficient, movedThrottle } from './aerodynamics'
import { DEG, rotate } from '@shared/vec3'
import { axisMotor, carSpecOf, jointFrame, MOTOR_SPIN, pedalsOf, spinBetween } from './machines'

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

  it('damps a spin by `damping × ω`, which the torque splits out', () => {
    const spin = { x: 0, y: 0, z: 1 }
    const aero = aeroForces(
      PLANE,
      { throttle: 0, pitch: 0, roll: 0, yaw: 0 },
      axesOf(LEVEL),
      {
        x: 0,
        y: 0,
        z: -50,
      },
      spin,
    )
    near(aero.torque.z, aero.control.z - aero.damping)
    expect(aero.damping).toBeGreaterThan(0)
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

describe('the torque motors', () => {
  const X = { x: 1, y: 0, z: 0 }

  it('push the flight model’s torque in full far from the spin it settles at', () => {
    const motor = axisMotor({ x: 300, y: 0, z: 0 }, 100, { x: 0, y: 0, z: 0 }, X)
    expect(motor).toEqual({ target: 3, maxForce: 300 })
    const back = axisMotor({ x: 300, y: 0, z: 0 }, 100, { x: 5, y: 0, z: 0 }, X)
    expect(back).toEqual({ target: 3, maxForce: 200 })
  })

  it('let the axis go when nothing is to be applied, and never ask past their spin', () => {
    expect(axisMotor({ x: 300, y: 0, z: 0 }, 100, { x: 3, y: 0, z: 0 }, X)).toBeNull()
    expect(axisMotor({ x: 300, y: 0, z: 0 }, 0, { x: 0, y: 0, z: 0 }, X)?.target).toBe(MOTOR_SPIN)
    expect(
      axisMotor({ x: 0, y: 0, z: -9e6 }, 1, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }),
    ).toMatchObject({ target: -MOTOR_SPIN })
  })

  it('take a level airframe’s own axes as their frame, as the engine’s six-DOF does', () => {
    const [x, y, z] = jointFrame({ x: 1, y: 0, z: 0 }, LEVEL)
    expect([x, y, z]).toEqual([
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 0, y: 0, z: 1 },
    ])
  })

  it('keep that frame on the body as it turns', () => {
    const yawed = { x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) }
    const [x] = jointFrame(rotate({ x: 1, y: 0, z: 0 }, yawed), yawed)
    const local = x ?? { x: 0, y: 0, z: 0 }
    near(local.x, 1)
    near(local.z, 0)
    const world = rotate(local, yawed)
    near(world.z, -1)
  })

  it('read a spin from two poses', () => {
    const half = 0.05
    const turned = { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }
    const spin = spinBetween(LEVEL, turned, 0.1)
    near(spin.y, 1)
    near(spin.x, 0)
  })
})
