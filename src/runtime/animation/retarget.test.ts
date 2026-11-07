import { describe, expect, it } from 'vitest'
import { libraryBones, libraryWalk, restTurnOf, sameTurn, turnOf } from './motion-fixtures'
import { poseAt, sampleTrack, worldOf, type MotionBone } from './motion'
import { readMotion, writeMotion } from './motionGlb'
import { positionOf, qinv, qmul } from './quat'
import { bodyFitOf, boneMapping, fitOf, playsAsIs, retargetClip } from './retarget'

/** A library-like walk, through the file format: what the runtime reads off a `.glb`. */
const walk = readMotion(writeMotion(libraryWalk()))
const clip = walk.clips[0]
if (!clip) throw new Error('Walk holds a clip')

describe('a motion file', () => {
  it('reads its skeleton and its tracks, hips travel and held keys included', () => {
    expect(walk.bones.length).toBe(23)
    expect(clip.name).toBe('Walk')
    expect(clip.duration).toBe(1)
    expect(clip.tracks.map(track => [track.bone, track.path, track.interpolation])).toContainEqual([
      'RightLowerLeg',
      'rotation',
      'step',
    ])
    expect(clip.tracks.some(track => track.bone === 'Hips' && track.path === 'translation')).toBe(
      true,
    )
  })

  it('writes a .glb that reads back the same', () => {
    const again = readMotion(writeMotion(walk))
    expect(again.bones.map(bone => [bone.name, bone.parent])).toEqual(
      walk.bones.map(bone => [bone.name, bone.parent]),
    )
    const track = clip.tracks[3]
    const read = again.clips[0]?.tracks[3]
    if (!track || !read) throw new Error('both hold a fourth track')
    expect(sampleTrack(read, 0.4)).toEqual(sampleTrack(track, 0.4))
  })
})

/** The VRM names of the library and the names Mixamo gives the same joints. */
const MIXAMO: Record<string, string> = {
  Chest: 'Spine1',
  UpperChest: 'Spine2',
  LeftUpperArm: 'LeftArm',
  LeftLowerArm: 'LeftForeArm',
  RightUpperArm: 'RightArm',
  RightLowerArm: 'RightForeArm',
  LeftUpperLeg: 'LeftUpLeg',
  LeftLowerLeg: 'LeftLeg',
  RightUpperLeg: 'RightUpLeg',
  RightLowerLeg: 'RightLeg',
  LeftToes: 'LeftToeBase',
  RightToes: 'RightToeBase',
}

/** The library skeleton under Mixamo's names, its spine turned at rest. */
const mixamo: MotionBone[] = libraryBones(name =>
  name === 'Armature' ? name : `mixamorig:${MIXAMO[name] ?? name}`,
).map(bone =>
  bone.name === 'mixamorig:Spine'
    ? { ...bone, q: qmul(bone.q, [0, 0.3826834, 0, 0.9238795]) }
    : bone,
)

describe('retargeting', () => {
  it('plays a clip as it is on the skeleton it was made for', () => {
    expect(playsAsIs(walk.bones, walk.bones, clip)).toBe(true)
    expect(retargetClip({ bones: walk.bones, clip }, walk.bones)).toBe(clip)
  })

  it('pairs bones by the role their names spell when the names differ', () => {
    const names = boneMapping(mixamo, walk.bones)
    expect(names['mixamorig:LeftUpLeg']).toBe('LeftUpperLeg')
    expect(names['mixamorig:Spine1']).toBe('Chest')
    expect(bodyFitOf(fitOf(mixamo, walk.bones))).toEqual({
      missingInSource: [],
      missingInTarget: [],
    })
  })

  it("lays the source's world turn, as a delta from its rest, on the target's rest", () => {
    const adapted = retargetClip({ bones: walk.bones, clip }, mixamo)
    for (const [from, to] of [
      ['Chest', 'mixamorig:Spine1'],
      ['LeftLowerLeg', 'mixamorig:LeftLeg'],
    ] satisfies [string, string][]) {
      const delta = qmul(turnOf(walk.bones, from, clip, 0.3), qinv(restTurnOf(walk.bones, from)))
      const shown = qmul(turnOf(mixamo, to, adapted, 0.3), qinv(restTurnOf(mixamo, to)))
      expect(sameTurn(delta, shown)).toBe(true)
    }
  })

  it('scales the hips travel by the torsos', () => {
    const tall = walk.bones.map(bone => ({ ...bone, t: bone.t.map(v => v * 2) as typeof bone.t }))
    const travel = (bones: readonly MotionBone[]) => {
      const adapted = retargetClip({ bones: walk.bones, clip }, bones, { rootMotion: 'travel' })
      const hips = adapted.tracks.find(
        track => track.bone === 'Hips' && track.path === 'translation',
      )
      if (!hips) throw new Error('the hips travel')
      return [sampleTrack(hips, 0), sampleTrack(hips, clip.duration / 2)]
    }
    const [small0, small1] = travel(walk.bones)
    const [tall0, tall1] = travel(tall)
    const rise = (a?: number[], b?: number[]) => (b?.[1] ?? 0) - (a?.[1] ?? 0)
    expect(rise(tall0, tall1)).toBeCloseTo(2 * rise(small0, small1), 3)
  })

  it('holds the hips over their start on the ground, under a hip parent turned at rest', () => {
    // Mixamo's `Armature` lies turned a quarter about X: the hips' local z is the world's height.
    const adapted = retargetClip({ bones: walk.bones, clip }, mixamo, { rootMotion: 'inPlace' })
    const hips = mixamo.findIndex(bone => bone.name === 'mixamorig:Hips')
    const at = (time: number) =>
      positionOf(worldOf(mixamo, poseAt(mixamo, adapted, time)).matrix[hips] ?? [])
    // A quarter of the way through the walk the hips are 15 cm on and 3 cm up their bob.
    const [start, stride] = [at(0), at(0.125)]
    expect(stride[0]).toBeCloseTo(start[0], 5)
    expect(stride[2]).toBeCloseTo(start[2], 5)
    expect(Math.abs(stride[1] - start[1])).toBeGreaterThan(0.01)
  })
})
