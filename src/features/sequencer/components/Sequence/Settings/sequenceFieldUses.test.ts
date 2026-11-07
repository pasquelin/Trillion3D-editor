import { describe, expect, it } from 'vitest'
import { newKey } from '@/runtime/sequenceCurve'
import type {
  Interpolation,
  SequenceAnimLane,
  SequenceAnimSection,
  SequenceAnimTrack,
  SequenceTrack,
} from '@/model/sequence'
import { keyWaits, sectionFadeUses, sectionReachesClipEnd } from './sequenceFieldUses'

const SECOND = 1_000_000

/** A light's intensity track, with a key per second of each interpolation given. */
const trackOf = (...interpolations: readonly Interpolation[]): SequenceTrack => ({
  id: 'track',
  property: 'lightIntensity',
  channels: [{ keys: interpolations.map((one, at) => newKey(at * SECOND, at, one)) }],
})

/** What the key at `time` of `track` waits on, picked alone. */
const waitsAt = (track: SequenceTrack, time: number) => keyWaits([{ track, time }])

describe('what a key’s rows wait on', () => {
  it('a lone key waits for another: there is no segment to shape', () => {
    expect(waitsAt(trackOf('cubic'), 0)).toEqual({
      interpolation: 'nextKey',
      tangents: 'nextKey',
      slope: 'nextKey',
      arrive: 'previousKey',
      leave: 'nextKey',
    })
  })

  // An auto key's slope is the editor's: it waits for the mode, once a segment reads it.
  it('the first key shapes what leaves it, and has nothing arriving', () => {
    expect(waitsAt(trackOf('cubic', 'cubic'), 0)).toEqual({
      interpolation: null,
      tangents: null,
      slope: 'autoSlope',
      arrive: 'previousKey',
      leave: null,
    })
  })

  it('a key that does not curve away waits for its transition to be a curve', () => {
    const waits = waitsAt(trackOf('linear', 'cubic'), 0)

    expect(waits.interpolation).toBeNull()
    expect(waits.tangents).toBe('cubicHere')
    expect(waits.leave).toBe('cubicHere')
  })

  it('the last key waits for a key after it; the slope it is reached by counts', () => {
    const waits = waitsAt(trackOf('cubic', 'linear'), SECOND)

    expect(waits.interpolation).toBe('nextKey')
    expect(waits.arrive).toBeNull()
    expect(waits.leave).toBe('nextKey')
  })

  it('a key reached in a straight line waits for the key before it to curve', () => {
    expect(waitsAt(trackOf('linear', 'linear'), SECOND).tangents).toBe('cubicBefore')
    expect(waitsAt(trackOf('linear', 'cubic'), SECOND).arrive).toBe('cubicBefore')
  })

  it('a key answers for each channel it stands on', () => {
    const track: SequenceTrack = {
      id: 'colour',
      property: 'lightColor',
      channels: [
        { keys: [newKey(0, 1, 'cubic')] },
        { keys: [newKey(0, 1, 'cubic'), newKey(SECOND, 0, 'cubic')] },
        { keys: [] },
      ],
    }

    expect(waitsAt(track, 0).interpolation).toBeNull()
    expect(waitsAt(track, 0).leave).toBeNull()
    expect(waitsAt(track, SECOND).arrive).toBeNull()
  })

  // A change of transition or of slope mode goes to every key picked.
  it('several keys picked free a row any one of them uses', () => {
    const track = trackOf('cubic', 'cubic')

    expect(
      keyWaits([
        { track, time: SECOND },
        { track, time: 0 },
      ]).interpolation,
    ).toBeNull()
    expect(keyWaits([{ track, time: SECOND }]).interpolation).toBe('nextKey')
  })
})

const sectionOf = (id: string, start: number, end: number): SequenceAnimSection => ({
  id,
  clip: 'Walk',
  start: start * SECOND,
  duration: (end - start) * SECOND,
  offset: 0,
  playRate: 1,
  loop: false,
  fadeIn: 0,
  fadeOut: 0,
})
const laneOf = (id: string, ...sections: SequenceAnimSection[]): SequenceAnimLane => ({
  id,
  sections,
})
const trackWith = (...lanes: SequenceAnimLane[]): SequenceAnimTrack => ({ id: 'anim', lanes })

describe('whether a section reaches the end of its clip', () => {
  it('counts where it starts in the clip, and how fast it plays', () => {
    const two = sectionOf('two', 0, 2)

    expect(sectionReachesClipEnd(two, 3)).toBe(false)
    expect(sectionReachesClipEnd(two, 2)).toBe(true)
    expect(sectionReachesClipEnd({ ...two, offset: SECOND }, 3)).toBe(true)
    expect(sectionReachesClipEnd({ ...two, playRate: 2 }, 3)).toBe(true)
  })

  it('says yes when the length is not known', () => {
    expect(sectionReachesClipEnd(sectionOf('two', 0, 2), undefined)).toBe(true)
  })
})

describe('what a section’s fades change', () => {
  it('alone on its track, it crosses from and to the model’s own animation', () => {
    const only = sectionOf('only', 0, 2)
    const lane = laneOf('lane', only)

    expect(sectionFadeUses(trackWith(lane), lane, only)).toEqual({ fadeIn: true, fadeOut: true })
  })

  // Nothing to cross with: the lane fills what a fade gives up with the section itself.
  it('laid end to end, the fades between two sections have nothing to cross', () => {
    const one = sectionOf('one', 0, 2)
    const other = sectionOf('other', 2, 4)
    const lane = laneOf('lane', one, other)
    const track = trackWith(lane)

    expect(sectionFadeUses(track, lane, one)).toEqual({ fadeIn: true, fadeOut: false })
    expect(sectionFadeUses(track, lane, other)).toEqual({ fadeIn: false, fadeOut: true })
  })

  it('overlapping another of its lane, it crosses it', () => {
    const one = sectionOf('one', 0, 3)
    const other = sectionOf('other', 2, 4)
    const lane = laneOf('lane', one, other)
    const track = trackWith(lane)

    expect(sectionFadeUses(track, lane, one).fadeOut).toBe(true)
    expect(sectionFadeUses(track, lane, other).fadeIn).toBe(true)
  })

  it('a section of another lane is no one to cross: lanes play at once', () => {
    const first = sectionOf('first', 0, 2)
    const middle = sectionOf('middle', 1, 3)
    const last = sectionOf('last', 2, 4)
    const own = laneOf('own', first, last)
    const beside = laneOf('beside', middle)
    const track = trackWith(own, beside)

    expect(sectionFadeUses(track, beside, middle)).toEqual({ fadeIn: false, fadeOut: false })
    expect(sectionFadeUses(track, own, first)).toEqual({ fadeIn: true, fadeOut: false })
    expect(sectionFadeUses(track, own, last)).toEqual({ fadeIn: false, fadeOut: true })
  })
})
