import { describe, expect, it } from 'vitest'
import { profileWithRole } from '@shared/domain/skeletonProfile'
import { eulerOfQuat, quatOfEuler } from './euler'
import {
  libraryBones,
  libraryWalk,
  restTurnOf,
  sameTurn,
  turnAbout,
  turnOf,
} from './motion-fixtures'
import { poseAt, restWorldOf, worldOf, type MotionBone, type MotionClip } from './motion'
import { positionOf, qinv, qmul } from './quat'
import { boneMapping, retargetClip } from './retarget'
import { alignedPose } from './retargetAlign'
import {
  alignedBonesOf,
  detectedProfile,
  profileForBones,
  profilesOf,
  type RetargetProfile,
} from './retargetProfile'

const walk = libraryWalk()
const clip = walk.clips[0]
if (!clip) throw new Error('Walk holds a clip')

describe('an Euler rest pose', () => {
  it('reads back the turn it was written from, in the XYZ order ADS writes', () => {
    const turn = qmul(turnAbout([0, 1, 0], 30), turnAbout([1, 0, 0], -50))
    expect(sameTurn(quatOfEuler(eulerOfQuat(turn)), turn)).toBe(true)
  })
})

describe('a skeleton profile', () => {
  it('is what the names spell until the project saved a correction of that rig', () => {
    const bones = libraryBones()
    const detected = detectedProfile(bones)
    expect(detected.roles.LeftUpperArm).toBe('LeftUpperArm')
    const corrected = profileWithRole(detected, 'LeftHand', null)
    const known = new Map([[corrected.signature, corrected]])
    expect(profileForBones(bones, known).roles.LeftHand).toBeUndefined()
    expect(
      profileForBones(
        libraryBones(name => `x_${name}`),
        known,
      ).signature,
    ).not.toBe(corrected.signature)
  })

  it('is read back from its file through the guard, a mapping that is not one dropped', () => {
    const good = detectedProfile(libraryBones())
    const read = profilesOf({
      [good.signature]: { ...good, chains: { Spine: { start: 'Spine', end: 'Chest' } } },
      bad: { signature: 'bad', roles: { Hips: 'Tail' } },
      misfiled: { ...good, signature: 'other' },
    })
    expect([...read.keys()]).toEqual([good.signature])
  })
})

describe('a pairing corrected by hand', () => {
  // A clavicle whose name spells no role, in no chain: the transfer cannot find it on its own.
  const odd = libraryBones(name => (name === 'LeftShoulder' ? 'bone_017' : name))

  it('leaves a joint whose name spells nothing at rest', () => {
    expect(boneMapping(odd, walk.bones).bone_017).toBeUndefined()
    const adapted = retargetClip({ bones: walk.bones, clip }, odd)
    expect(adapted.tracks.some(track => track.bone === 'bone_017')).toBe(false)
  })

  it('plays it once its role is given, and takes it off the bone that held it', () => {
    const profile = profileWithRole(detectedProfile(odd), 'bone_017', 'LeftShoulder')
    const profiles = { target: profile }
    expect(boneMapping(odd, walk.bones, profiles).bone_017).toBe('LeftShoulder')
    const adapted = retargetClip({ bones: walk.bones, clip }, odd, { profiles })
    const source = qmul(
      turnOf(walk.bones, 'LeftShoulder', clip, 0.3),
      qinv(restTurnOf(walk.bones, 'LeftShoulder')),
    )
    const shown = qmul(turnOf(odd, 'bone_017', adapted, 0.3), qinv(restTurnOf(odd, 'bone_017')))
    expect(sameTurn(source, shown)).toBe(true)
  })

  it('pairs a bone left out by its profile no more, even by its name', () => {
    const profile = profileWithRole(detectedProfile(walk.bones), 'LeftHand', null)
    expect(boneMapping(walk.bones, walk.bones, { target: profile }).LeftHand).toBeUndefined()
  })
})

describe('the reference pose', () => {
  // An A-pose character: its upper arms lowered 60° at rest, under the library's T-pose motion.
  const lowered = libraryBones().map(bone =>
    bone.name === 'LeftUpperArm' ? { ...bone, q: turnAbout([0, 0, 1], -60) } : bone,
  )
  const armOf = (bones: readonly MotionBone[], from: MotionClip, time: number) =>
    turnOf(bones, 'LeftUpperArm', from, time)

  it('without one, an arm the motion leaves alone keeps the character’s own rest', () => {
    const adapted = retargetClip({ bones: walk.bones, clip }, lowered)
    const rest = restWorldOf(lowered).turn[8] ?? [0, 0, 0, 1]
    expect(sameTurn(armOf(lowered, adapted, 0.5), rest)).toBe(true)
  })

  it('aligned to the motion’s, the arm stands as the motion’s stands', () => {
    const target: RetargetProfile = {
      ...detectedProfile(lowered),
      restPose: alignedPose({ bones: lowered }, { bones: walk.bones }),
    }
    const adapted = retargetClip({ bones: walk.bones, clip }, lowered, { profiles: { target } })
    const elbow = (bones: readonly MotionBone[], from: MotionClip) => {
      const world = worldOf(bones, poseAt(bones, from, 0.5)).matrix
      const [shoulder, elbowAt] = [8, 9].map(at => positionOf(world[at] ?? []))
      const along = [0, 1, 2].map(k => (elbowAt?.[k] ?? 0) - (shoulder?.[k] ?? 0))
      const size = Math.hypot(...along)
      return along.map(v => v / size)
    }
    const wanted = elbow(walk.bones, clip)
    const shown = elbow(lowered, adapted)
    for (const k of [0, 1, 2]) expect(shown[k]).toBeCloseTo(wanted[k] ?? 0, 4)
  })

  it('turns only the bones it names, the file’s proportions kept', () => {
    const restPose = alignedPose({ bones: lowered }, { bones: walk.bones })
    const aligned = alignedBonesOf(lowered, { ...detectedProfile(lowered), restPose })
    expect(Object.keys(restPose)).toContain('LeftUpperArm')
    expect(aligned.map(bone => bone.t)).toEqual(lowered.map(bone => bone.t))
  })
})
