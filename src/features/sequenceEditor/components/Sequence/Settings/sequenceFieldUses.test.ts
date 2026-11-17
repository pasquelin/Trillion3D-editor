import { describe, expect, it } from 'vitest'
import { newKey } from '@/runtime/sequenceCurve'
import {
  LIGHT_COLOR,
  LIGHT_INTENSITY,
  type Interpolation,
  type SequenceAnimSection,
  type SequenceChannel,
  type SequenceKey,
  type SequenceTrack,
} from '@/model/sequence'
import { keyWaits, sectionReachesClipEnd } from './sequenceFieldUses'

const SECOND = 1_000_000

/** A light's intensity track, with a key per second of each interpolation given. */
const trackOf = (...interpolations: readonly Interpolation[]): SequenceTrack => ({
  id: 'track',
  ...LIGHT_INTENSITY,
  channels: [{ keys: interpolations.map((one, at) => newKey(at * SECOND, at, one)) }],
})

/** What the key at `time` of `track` waits on, picked alone. */
const waitsAt = (track: SequenceTrack, time: number) => keyWaits([{ track, time }])

describe('what a key’s rows wait on, as the engine reads the segments', () => {
  it('reads a cubic key’s arriving slope behind a linear key, which plays as a cubic segment', () => {
    expect(waitsAt(trackOf('linear', 'cubic'), SECOND).arrive).toBeNull()
  })

  it('never reads the arriving slope of a linear key: it is its chord', () => {
    expect(waitsAt(trackOf('cubic', 'linear'), SECOND).arrive).toBe('cubicBefore')
  })

  it('counts a constant auto key’s slopes, which the engine leaves alone', () => {
    expect(waitsAt(trackOf('cubic', 'constant'), SECOND).slope).toBeNull()
  })

  it('a lone key waits for another: there is no segment to shape', () => {
    expect(waitsAt(trackOf('cubic'), 0)).toEqual({
      interpolation: 'nextKey',
      tangents: 'nextKey',
      slope: 'nextKey',
      weights: 'nextKey',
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
      weights: 'autoSlope',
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
    // A cubic key before it, and itself cubic: its arriving slope shapes the segment into it.
    const waits = waitsAt(trackOf('cubic', 'cubic'), SECOND)

    expect(waits.interpolation).toBe('nextKey')
    expect(waits.arrive).toBeNull()
    expect(waits.leave).toBe('nextKey')
  })

  it('a key reached in a straight line, linear itself, waits for the key before it to curve', () => {
    expect(waitsAt(trackOf('linear', 'linear'), SECOND).tangents).toBe('cubicBefore')
    // A linear key before a cubic one plays as a cubic segment in the engine: the arrive counts.
    expect(waitsAt(trackOf('linear', 'cubic'), SECOND).arrive).toBeNull()
  })

  it('a key answers for each channel it stands on', () => {
    const track: SequenceTrack = {
      id: 'colour',
      ...LIGHT_COLOR,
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

describe('what the end keys wait on, as the channel’s extrapolation reads them', () => {
  /** A track of cubic and linear keys, one per second, its channel going on as asked. */
  const going = (
    interpolations: readonly Interpolation[],
    edges: Partial<SequenceChannel>,
  ): SequenceTrack => {
    const made = trackOf(...interpolations)
    return { ...made, channels: made.channels.map(channel => ({ ...channel, ...edges })) }
  }
  it('the last key’s interpolation and slope count when the channel goes on in a line', () => {
    const track = going(['cubic', 'cubic'], { postInfinity: 'linear' })
    const waits = waitsAt(track, SECOND)
    expect(waits.interpolation).toBeNull()
    expect(waits.leave).toBeNull()
    // Held, nothing reads them.
    const held = going(['cubic', 'cubic'], {})
    expect(waitsAt(held, SECOND).interpolation).toBe('nextKey')
    expect(waitsAt(held, SECOND).leave).toBe('nextKey')
  })

  it('a linear last key waits to be made a curve before its slope counts', () => {
    const track = going(['cubic', 'linear'], { postInfinity: 'linear' })
    expect(waitsAt(track, SECOND).leave).toBe('cubicHere')
  })

  it('the first key’s arriving slope counts when the channel comes in along a line', () => {
    const track = going(['cubic', 'cubic'], { preInfinity: 'linear' })
    expect(waitsAt(track, 0).arrive).toBeNull()
    expect(waitsAt(going(['cubic', 'cubic'], {}), 0).arrive).toBe('previousKey')
  })

  it('a cubic last key after a linear one is read: it makes that segment a curve', () => {
    expect(waitsAt(trackOf('linear', 'cubic'), SECOND).interpolation).toBeNull()
    expect(waitsAt(trackOf('cubic', 'cubic'), SECOND).interpolation).toBe('nextKey')
  })
})

describe('the weight rows of several keys picked', () => {
  const user: SequenceKey['tangentMode'] = 'user'

  it('are free when any key picked can use weights, whichever is first', () => {
    const auto = trackOf('cubic', 'cubic')
    const manual: SequenceTrack = {
      ...auto,
      channels: auto.channels.map(channel => ({
        ...channel,
        keys: channel.keys.map(key => ({ ...key, tangentMode: user })),
      })),
    }
    const one = { track: auto, time: 0 }
    const other = { track: manual, time: 0 }
    expect(keyWaits([one]).weights).toBe('autoSlope')
    expect(keyWaits([one, other]).weights).toBeNull()
  })
})
