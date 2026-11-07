import { describe, expect, it } from 'vitest'
import { libraryBones, restTurnOf, sameTurn, turnAbout, turnOf } from './motion-fixtures'
import type { MotionBone, MotionClip } from './motion'
import { qinv, qmul, qslerp, type Vec } from './quat'
import { retargetClip } from './retarget'
import { chainPath, chainReads, chainsOf, defaultChainsOf } from './retargetChains'
import { detectedProfile, rolesOf, type RetargetProfile } from './retargetProfile'

const source = libraryBones()

/** A clip bending each bone of the library's spine its own way, so each source bone differs. */
const bend: MotionClip = {
  name: 'Bend',
  duration: 1,
  tracks: (
    [
      ['Spine', [1, 0, 0], 20],
      ['Chest', [0, 0, 1], 30],
      ['UpperChest', [0, 1, 0], 40],
    ] satisfies [string, Vec, number][]
  ).map(([bone, axis, degrees]) => ({
    bone,
    path: 'rotation',
    times: [0, 1],
    values: [0, 0, 0, 1, ...turnAbout(axis, degrees)],
    interpolation: 'linear',
  })),
}

/**
 * A target whose spine has five bones evenly spaced where the library's has three: two bones no
 * role names sit between them, as on a rig spelled `spine_01` … `spine_05`.
 */
function fiveBoneSpine(): MotionBone[] {
  const bones = libraryBones()
  const at = (name: string) => bones.findIndex(bone => bone.name === name)
  const extra = (name: string, parent: number): MotionBone => ({
    name,
    parent,
    t: [0, 6, 0],
    q: [0, 0, 0, 1],
    s: [1, 1, 1],
  })
  const spine = at('Spine')
  const chest = at('Chest')
  const lower = bones.length
  const upper = bones.length + 1
  return [
    ...bones.map(bone => {
      if (bone.name === 'Chest') return { ...bone, parent: lower, t: [0, 6, 0] satisfies Vec }
      if (bone.name === 'UpperChest') return { ...bone, parent: upper, t: [0, 6, 0] satisfies Vec }
      return bone
    }),
    extra('spine_lower', spine),
    extra('spine_upper', chest),
  ]
}

const deltaOf = (bones: readonly MotionBone[], clip: MotionClip, name: string, time: number) =>
  qmul(turnOf(bones, name, clip, time), qinv(restTurnOf(bones, name)))

describe('retarget chains', () => {
  it('are spelled by the roles: the spine up to the bone under the neck, its bones between', () => {
    const target = fiveBoneSpine()
    const chains = defaultChainsOf(target, rolesOf(target))
    expect(chains.Spine).toEqual({ start: 'Spine', end: 'UpperChest' })
    const path = chainPath(target, chains.Spine ?? { start: '', end: '' }) ?? []
    expect(path.map(at => target[at]?.name)).toEqual([
      'Spine',
      'spine_lower',
      'Chest',
      'spine_upper',
      'UpperChest',
    ])
    expect(chains.LeftArm).toEqual({ start: 'LeftUpperArm', end: 'LeftHand' })
  })

  it('reads a spine of five from one of three at the same fraction of its length', () => {
    const target = fiveBoneSpine()
    const { reads } = chainReads(target, source, {})
    const index = (bones: readonly MotionBone[], name: string) =>
      bones.findIndex(bone => bone.name === name)
    // Halfway up the target's spine: the source's chest, half of the way between its two.
    expect(reads.get(index(target, 'Chest'))).toEqual({
      a: index(source, 'Chest'),
      b: index(source, 'Chest'),
      k: 0,
    })
    const lower = reads.get(index(target, 'spine_lower'))
    expect(lower?.a).toBe(index(source, 'Spine'))
    expect(lower?.b).toBe(index(source, 'Chest'))
    expect(lower?.k).toBeCloseTo(0.5, 5)
  })

  it('bends the bones no role names as the source chain bends there', () => {
    const target = fiveBoneSpine()
    const adapted = retargetClip({ bones: source, clip: bend }, target)
    const shown = deltaOf(target, adapted, 'spine_lower', 1)
    const wanted = qslerp(deltaOf(source, bend, 'Spine', 1), deltaOf(source, bend, 'Chest', 1), 0.5)
    expect(sameTurn(shown, wanted)).toBe(true)
    // The top of the chain carries the source's top: the neck rides on it as it does there.
    expect(
      sameTurn(deltaOf(target, adapted, 'UpperChest', 1), deltaOf(source, bend, 'UpperChest', 1)),
    ).toBe(true)
  })

  it('reads a chain of as many bones as its source bone for bone', () => {
    const { reads } = chainReads(source, source, {})
    const arm = source.findIndex(bone => bone.name === 'LeftLowerArm')
    expect(reads.get(arm)).toEqual({ a: arm, b: arm, k: 0 })
  })

  it('pairs a knee whose name spells nothing inside its leg chain', () => {
    const odd = libraryBones(name => (name === 'LeftLowerLeg' ? 'bone_017' : name))
    const { reads } = chainReads(odd, source, {})
    const knee = odd.findIndex(bone => bone.name === 'bone_017')
    expect(reads.get(knee)?.a).toBe(source.findIndex(bone => bone.name === 'LeftLowerLeg'))
  })

  it('maps a chain to another, or to none, which then holds its reference pose', () => {
    const target: RetargetProfile = {
      ...detectedProfile(source),
      chainSources: { LeftArm: 'RightArm', Spine: null },
    }
    const { reads, held } = chainReads(source, source, { target })
    const at = (name: string) => source.findIndex(bone => bone.name === name)
    expect(reads.get(at('LeftLowerArm'))?.a).toBe(at('RightLowerArm'))
    expect(held.has(at('Chest'))).toBe(true)
    const adapted = retargetClip({ bones: source, clip: bend }, source, { profiles: { target } })
    expect(sameTurn(deltaOf(source, adapted, 'Chest', 1), [0, 0, 0, 1])).toBe(true)
  })

  it('are set by hand over those the roles spell, and taken away by null', () => {
    const profile: RetargetProfile = {
      ...detectedProfile(source),
      chains: { Spine: { start: 'Chest', end: 'UpperChest' }, Neck: null },
    }
    const chains = chainsOf(source, profile)
    expect(chains.Spine).toEqual({ start: 'Chest', end: 'UpperChest' })
    expect(chains.Neck).toBeNull()
  })
})
