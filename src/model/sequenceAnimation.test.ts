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
import { sequenceFromOtio, sequenceToOtio } from './sequenceOtio'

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

describe('the track as OpenTimelineIO', () => {
  const write = (value: ReturnType<typeof tracked>['sequence']) =>
    JSON.parse(JSON.stringify(sequenceToOtio(value, { name: 'Intro', cameraName: () => '' })))

  it('writes each lane as a track of clips with their rate as a time warp, and reads it back', () => {
    const { sequence, trackId, laneId } = tracked()
    const own = section('own', { clip: 'Idle', start: 2 * SECOND, playRate: 2, offset: SECOND / 2 })
    const both = putSection(
      putSection(sequence, trackId, laneId, section('a')),
      trackId,
      laneId,
      own,
    )
    const withLane = putSection(addLane(both, trackId, 'empty'), trackId, laneId, own)
    const otio = write(withLane)
    const lanes = otio.tracks.children.filter(
      (track: { metadata: { aidesktopstudio?: { role?: string } } }) =>
        track.metadata.aidesktopstudio?.role === 'skeletalAnimation',
    )
    expect(lanes).toHaveLength(1)
    const clips = lanes[0].children
    expect(clips[0].media_reference).toMatchObject({ target_url: 'Animations/Walk.glb' })
    expect(clips[1].media_reference.OTIO_SCHEMA).toBe('MissingReference.1')
    expect(clips[1].effects[0]).toMatchObject({ OTIO_SCHEMA: 'LinearTimeWarp.1', time_scalar: 2 })
    expect(sequenceFromOtio(otio)).toEqual(withLane)
  })

  it('takes a section as the standard holds it: trimmed and slowed elsewhere, read so', () => {
    const { sequence, trackId, laneId } = tracked()
    const otio = write(putSection(sequence, trackId, laneId, section('a')))
    const clip = otio.tracks.children.at(-1).children[0]
    clip.source_range.duration.value = 25
    clip.effects = [{ OTIO_SCHEMA: 'LinearTimeWarp.1', time_scalar: 0.5 }]
    expect(sectionById(sequenceFromOtio(otio), 'a')?.section).toMatchObject({
      duration: SECOND,
      playRate: 0.5,
    })
  })

  it('lays overlapping sections of one lane on tracks of their own, back in one lane', () => {
    const { sequence, trackId, laneId } = tracked()
    const overlap = putSection(
      putSection(sequence, trackId, laneId, section('a')),
      trackId,
      laneId,
      section('b', { start: SECOND, fadeIn: SECOND / 2 }),
    )
    const otio = write(overlap)
    expect(otio.tracks.children.length).toBeGreaterThanOrEqual(3)
    expect(sequenceFromOtio(otio).bindings[0]?.animation?.lanes[0]?.sections).toHaveLength(2)
  })
})
