import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import type { SequenceAnimLane, SequenceAnimSection } from '@/model/sequence'
import { sectionClipTime, sequencedPosesAt } from './sequenceAnimation'

const section = (id: string, change: Partial<SequenceAnimSection> = {}): SequenceAnimSection => ({
  id,
  clip: id,
  start: 0,
  duration: 2 * SECOND,
  offset: 0,
  playRate: 1,
  loop: true,
  fadeIn: 0,
  fadeOut: 0,
  ...change,
})

const lane = (...sections: SequenceAnimSection[]): SequenceAnimLane => ({ id: 'l', sections })
const lengths = { Walk: 1, Run: 1, Wave: 3 }
const at = (lanes: SequenceAnimLane[], seconds: number) =>
  sequencedPosesAt(lanes, clip => clip, lengths, seconds * SECOND)

describe('a section inside its clip', () => {
  it('starts at its offset, plays at its rate, wraps when it loops and holds when not', () => {
    const walk = section('Walk', { start: SECOND, offset: SECOND / 4, playRate: 2 })
    expect(sectionClipTime(walk, 1, 1.25 * SECOND)).toBeCloseTo(0.75)
    expect(sectionClipTime(walk, 1, 1.5 * SECOND)).toBeCloseTo(0.25)
    expect(sectionClipTime({ ...walk, loop: false }, 1, 1.5 * SECOND)).toBe(1)
  })
})

describe('the track at the head', () => {
  it("counts nothing before its first section or after its last: the model's own plays", () => {
    const lanes = [lane(section('Walk', { start: SECOND }))]
    expect(at(lanes, 0.5).weight).toBe(0)
    expect(at(lanes, 3.5).weight).toBe(0)
    expect(at(lanes, 2).weight).toBe(1)
  })

  it('keeps the last frame of its last section: a sequence ending there holds the pose', () => {
    const lanes = [lane(section('Walk', { loop: false }))]
    expect(at(lanes, 2)).toEqual({ poses: [{ key: 'Walk', time: 1, weight: 1 }], weight: 1 })
  })

  it("eases in from the model's own animation and out to it", () => {
    const lanes = [lane(section('Walk', { fadeIn: SECOND, fadeOut: SECOND / 2 }))]
    expect(at(lanes, 0.25).weight).toBeCloseTo(0.25)
    expect(at(lanes, 1.75).weight).toBeCloseTo(0.5)
    expect(at(lanes, 0.25).poses).toEqual([{ key: 'Walk', time: 0.25, weight: 1 }])
  })

  it('crosses two overlapping sections of a lane over their blends', () => {
    const lanes = [
      lane(section('Walk', { fadeOut: SECOND }), section('Run', { start: SECOND, fadeIn: SECOND })),
    ]
    const poses = at(lanes, 1.25).poses
    expect(poses.find(one => one.key === 'Walk')?.weight).toBeCloseTo(0.75)
    expect(poses.find(one => one.key === 'Run')?.weight).toBeCloseTo(0.25)
  })

  it('holds the last section to have started across a gap, as ADS’s band does', () => {
    const lanes = [
      lane(section('Walk', { duration: SECOND }), section('Run', { start: 3 * SECOND })),
    ]
    expect(at(lanes, 2).poses).toEqual([{ key: 'Walk', time: 0, weight: 1 }])
  })

  it('averages its lanes, a lane before its first section holding its first frame', () => {
    const lanes = [
      lane(section('Walk')),
      { id: 'm', sections: [section('Wave', { start: SECOND })] },
    ]
    const poses = at(lanes, 0.5).poses
    expect(poses).toEqual([
      { key: 'Walk', time: 0.5, weight: 0.5 },
      { key: 'Wave', time: 0, weight: 0.5 },
    ])
  })

  it('leaves out a section whose clip is not read yet', () => {
    expect(at([lane(section('Jump'))], 1)).toEqual({ poses: [], weight: 0 })
  })
})
