import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { emptySequence, type SequenceAnimSection } from './sequence'
import {
  addLane,
  ensureAnimTrack,
  putSection,
  removeLane,
  removeSections,
  removeTracks,
  sectionById,
} from './sequenceEdits'

let serial = 0
const ids = () => `id${++serial}`

const section = (id: string, change: Partial<SequenceAnimSection> = {}): SequenceAnimSection => ({
  id,
  clip: 'Animations/Walk.glb',
  start: 0,
  duration: 2 * SECOND,
  offset: 0,
  playRate: 1,
  loop: true,
  fadeIn: 0,
  fadeOut: 0,
  ...change,
})

function tracked() {
  const made = ensureAnimTrack(
    emptySequence('cinematic', 'level-1'),
    { id: 'hero', name: 'Hero' },
    ids,
  )
  return made
}

describe("a model's Skeletal Animation track", () => {
  it('binds the model with one lane, and keeps the track it has', () => {
    const { sequence, trackId, laneId } = tracked()
    expect(sequence.bindings[0]?.animation).toEqual({
      id: trackId,
      lanes: [{ id: laneId, sections: [] }],
    })
    expect(ensureAnimTrack(sequence, { id: 'hero', name: 'Hero' }, ids).sequence).toBe(sequence)
  })

  it('holds a section on the clock: a frame long, its blends inside it, the lane in time order', () => {
    const { sequence, trackId, laneId } = tracked()
    const placed = putSection(
      putSection(sequence, trackId, laneId, section('b', { start: 3 * SECOND })),
      trackId,
      laneId,
      section('a', { start: -5, duration: 1, fadeIn: 9 * SECOND }),
    )
    const lane = placed.bindings[0]?.animation?.lanes[0]
    expect(lane?.sections.map(one => one.id)).toEqual(['a', 'b'])
    expect(lane?.sections[0]).toMatchObject({
      start: 0,
      duration: SECOND / 25,
      fadeIn: SECOND / 25,
    })
  })

  it('moves a section to another lane, takes it off, and removes a lane but the last', () => {
    const { sequence, trackId, laneId } = tracked()
    const two = addLane(putSection(sequence, trackId, laneId, section('a')), trackId, 'lane2')
    const moved = putSection(two, trackId, 'lane2', section('a', { start: SECOND }))
    expect(sectionById(moved, 'a')?.lane.id).toBe('lane2')
    expect(moved.bindings[0]?.animation?.lanes[0]?.sections).toEqual([])
    expect(removeSections(moved, ['a']).bindings[0]?.animation?.lanes[1]?.sections).toEqual([])
    const one = removeLane(moved, trackId, 'lane2')
    expect(one.bindings[0]?.animation?.lanes.map(lane => lane.id)).toEqual([laneId])
    expect(() => removeLane(one, trackId, laneId)).toThrow(/keeps one lane/)
  })

  it('goes with removeTrack, the binding staying', () => {
    const { sequence, trackId } = tracked()
    const gone = removeTracks(sequence, [trackId])
    expect(gone.bindings[0]?.animation).toBeUndefined()
    expect(gone.bindings).toHaveLength(1)
  })
})
