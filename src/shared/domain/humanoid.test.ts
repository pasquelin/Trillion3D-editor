import { describe, expect, it } from 'vitest'
import {
  HUMANOID_FINGER_JOINTS,
  HUMANOID_FINGER_ROLES,
  HUMANOID_ROLES,
  isFingerRole,
  isHumanoidRole,
  type HumanoidFingerJoint,
} from './humanoid'

/**
 * The finger joints are numbers, listed by hand beside their union, so they need the record that
 * ties the two — a member added without being listed would simply never be walked, and the gap
 * reads as coverage. The sides, the fingers and the body need none: their unions are read off
 * their lists.
 */
describe('the list that stands for a humanoid union', () => {
  it('names every finger joint', () => {
    const all: Record<HumanoidFingerJoint, true> = { 1: true, 2: true, 3: true }

    expect([...HUMANOID_FINGER_JOINTS].sort()).toEqual(Object.keys(all).map(Number).sort())
  })
})

describe('the humanoid standard', () => {
  it('covers every hand joint of both hands', () => {
    expect(HUMANOID_FINGER_ROLES).toHaveLength(30)
    expect(HUMANOID_FINGER_ROLES).toContain('LeftThumb1')
    expect(HUMANOID_FINGER_ROLES).toContain('RightLittle3')
  })

  it('holds the fifty-two of the vrm humanoid, body first', () => {
    expect(HUMANOID_ROLES).toHaveLength(52)
    expect(HUMANOID_ROLES[0]).toBe('Hips')
  })

  // The names are VRM's, not Mixamo's, and a bone name matches a role only by accident. What
  // reads a provider convention is `boneRoles.ts`, in the retargeting phase.
  it('does not answer to the way mixamo spells the same joints', () => {
    expect(isHumanoidRole('LeftForeArm')).toBe(false)
    expect(isHumanoidRole('LeftUpLeg')).toBe(false)
    expect(isHumanoidRole('LeftToeBase')).toBe(false)
  })

  it('holds no name twice', () => {
    expect(new Set(HUMANOID_ROLES).size).toBe(HUMANOID_ROLES.length)
  })

  it('recognises a role, and refuses a bone that merely looks like one', () => {
    expect(isHumanoidRole('LeftHand')).toBe(true)
    expect(isHumanoidRole('mixamorig:LeftHand')).toBe(false)
    expect(isHumanoidRole('L_ThighTwist01')).toBe(false)
    expect(isHumanoidRole(null)).toBe(false)
  })

  // The hand itself is body: a rig that stops at the wrists still HAS wrists.
  it('tells a finger from the body it hangs off', () => {
    expect(isFingerRole('LeftThumb1')).toBe(true)
    expect(isFingerRole('RightLittle3')).toBe(true)
    expect(isFingerRole('LeftHand')).toBe(false)
    expect(isFingerRole('Hips')).toBe(false)
  })
})
