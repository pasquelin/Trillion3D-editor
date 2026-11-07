import { describe, expect, it } from 'vitest'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { jointOptionsOf } from './joints'

const constraint = (patch: Partial<ActorOf<'constraint'>>): ActorOf<'constraint'> => {
  const made = createActor('constraint')
  if (made.kind !== 'constraint') throw new Error('a constraint actor')
  return { ...made, actorA: 'door', ...patch }
}

const AT: [number, number, number] = [1, 2, 3]
const UP: [number, number, number] = [0, 1, 0]

describe('a Physics Constraint as the engine’s joint', () => {
  it('stands where the actor stands, its axis the actor’s up', () => {
    expect(jointOptionsOf(constraint({}), AT, UP)).toEqual({ anchor: AT, axis: UP })
  })

  it('turns a hinge’s degrees into the engine’s radians, a slider’s metres kept', () => {
    const hinge = jointOptionsOf(constraint({ limitMin: -90, limitMax: 45 }), AT, UP)
    const slider = jointOptionsOf(
      constraint({ joint: 'slider', limitMin: -0.5, limitMax: 1 }),
      AT,
      UP,
    )

    expect(hinge.limits?.min).toBeCloseTo(-Math.PI / 2)
    expect(hinge.limits?.max).toBeCloseTo(Math.PI / 4)
    expect(slider.limits).toEqual({ min: -0.5, max: 1 })
  })

  it('gives a cone its half angle as its max, a swing-twist as its swing', () => {
    expect(
      jointOptionsOf(constraint({ joint: 'cone', swing: 30 }), AT, UP).limits?.max,
    ).toBeCloseTo(Math.PI / 6)
    expect(
      jointOptionsOf(constraint({ joint: 'swingTwist', swing: 30 }), AT, UP).limits?.swing,
    ).toBeCloseTo(Math.PI / 6)
  })

  it('frees the six-DOF axes asked for, and leaves the others locked', () => {
    const options = jointOptionsOf(
      constraint({ joint: 'sixDof', axes: { turnY: 'free', x: 'locked' } }),
      AT,
      UP,
    )
    expect(options.axes).toEqual({ turnY: 'free' })
  })

  it('drives a motor, springs past the limits and breaks under its loads', () => {
    const options = jointOptionsOf(
      constraint({
        motor: 'velocity',
        motorTarget: 180,
        motorMaxForce: 50,
        springFrequency: 2,
        springDamping: 0.5,
        breakForce: 1000,
      }),
      AT,
      UP,
    )
    expect(options.motor?.target).toBeCloseTo(Math.PI)
    expect(options).toMatchObject({
      motor: { mode: 'velocity', maxForce: 50 },
      spring: { frequency: 2, damping: 0.5 },
      breakForce: 1000,
    })
  })
})
