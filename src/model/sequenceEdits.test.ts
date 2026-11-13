import { describe, expect, it } from 'vitest'
import { frameDuration, SECOND } from '@shared/domain/time'
import { emptySequence, type SequenceChannel } from './sequence'
import {
  addCut,
  bindActors,
  editCut,
  editKeys,
  ensureAnimTrack,
  ensureTrack,
  keyTimes,
  moveKeys,
  possessActors,
  putAudio,
  putEvent,
  putSection,
  putSub,
  removeKeys,
  setKeys,
  spawnActors,
  trackById,
} from './sequenceEdits'
import { createActor } from './factory'

let serial = 0
const ids = () => `id${++serial}`
const box = { id: 'box', name: 'Box' }

function keyed() {
  const made = ensureTrack(emptySequence('custom', 'level'), box, 'lightIntensity', ids)
  return { trackId: made.trackId, sequence: setKeys(made.sequence, made.trackId, SECOND, [5]) }
}

describe('binding actors', () => {
  it('binds each actor once, with a transform track', () => {
    const once = bindActors(emptySequence('custom', null), [box], ids)
    const twice = bindActors(once, [box], ids)
    expect(twice.bindings).toHaveLength(1)
    expect(twice.bindings[0]?.tracks.map(track => [track.property, track.channels.length])).toEqual(
      [['transform', 9]],
    )
  })

  it('gives an actor one track per property', () => {
    const first = ensureTrack(emptySequence('custom', null), box, 'visible', ids)
    const again = ensureTrack(first.sequence, box, 'visible', ids)
    expect(again.trackId).toBe(first.trackId)
  })
})

describe('keys', () => {
  it('keys the channels given, a key already there taking the new value', () => {
    const { sequence, trackId } = keyed()
    const again = setKeys(sequence, trackId, SECOND, [7])
    const keys = trackById(again, trackId)?.track.channels[0]?.keys ?? []
    expect(keys.map(key => [key.time, key.value, key.interpolation])).toEqual([
      [SECOND, 7, 'cubic'],
    ])
  })

  it('always holds a visibility key', () => {
    const made = ensureTrack(emptySequence('custom', null), box, 'visible', ids)
    const next = setKeys(made.sequence, made.trackId, 0, [1], 'linear')
    expect(trackById(next, made.trackId)?.track.channels[0]?.keys[0]?.interpolation).toBe(
      'constant',
    )
  })

  it('moves, edits and removes the keys picked', () => {
    const { sequence, trackId } = keyed()
    const moved = moveKeys(sequence, [{ trackId, time: SECOND }], SECOND)
    expect(keyTimes(moved)).toEqual([2 * SECOND])
    const user = editKeys(moved, [{ trackId, time: 2 * SECOND }], { leave: 3 })
    const key = trackById(user, trackId)?.track.channels[0]?.keys[0]
    expect([key?.tangentMode, key?.arrive, key?.leave]).toEqual(['user', 3, 3])
    expect(keyTimes(removeKeys(user, [{ trackId, time: 2 * SECOND }]))).toEqual([])
  })

  it("moves one channel's key alone, as the Curve Editor moves one curve's", () => {
    const made = ensureTrack(emptySequence('custom', 'level'), box, 'lightColor', ids)
    const sequence = setKeys(made.sequence, made.trackId, SECOND, [1, 0.5, 0])
    const moved = moveKeys(sequence, [{ trackId: made.trackId, time: SECOND, channel: 1 }], SECOND)
    const times = trackById(moved, made.trackId)?.track.channels.map(one => one.keys[0]?.time)
    expect(times).toEqual([SECOND, 2 * SECOND, SECOND])
  })
})

describe('camera cuts', () => {
  const base = { ...emptySequence('custom', null), end: 10 * SECOND }

  it('runs a new cut to the next one or the end, and ends the cut it falls in', () => {
    const one = addCut(base, { id: 'a', cameraId: 'cam1', start: 0 })
    expect(one.cuts[0]?.duration).toBe(10 * SECOND)
    const two = addCut(one, { id: 'b', cameraId: 'cam2', start: 4 * SECOND })
    expect(two.cuts.map(cut => [cut.id, cut.start, cut.duration])).toEqual([
      ['a', 0, 4 * SECOND],
      ['b', 4 * SECOND, 6 * SECOND],
    ])
  })

  it('keeps a moved cut between its neighbours, a frame long at least', () => {
    const two = addCut(addCut(base, { id: 'a', cameraId: 'c', start: 0, duration: 2 * SECOND }), {
      id: 'b',
      cameraId: 'c',
      start: 5 * SECOND,
    })
    const moved = editCut(two, 'b', { start: SECOND })
    expect(moved.cuts.find(cut => cut.id === 'b')?.start).toBe(2 * SECOND)
    const thin = editCut(two, 'a', { duration: 0 })
    expect(thin.cuts.find(cut => cut.id === 'a')?.duration).toBe(frameDuration(base.fps))
  })
})

describe('events', () => {
  it('replaces an event of the same id, the list kept in time order', () => {
    const base = emptySequence('custom', null)
    const two = putEvent(putEvent(base, { id: 'a', at: 2, name: 'B' }), {
      id: 'b',
      at: 1,
      name: 'A',
    })
    expect(putEvent(two, { id: 'a', at: 0, name: 'C' }).events.map(event => event.name)).toEqual([
      'C',
      'A',
    ])
  })
})

describe('sounds and sub-sequences', () => {
  it('holds a clip on the clock, a frame long at least, the list in time order', () => {
    const base = emptySequence('cinematic', null)
    const clip = { path: 'Audio/A.wav', duration: 0, offset: -1, volume: 1 }
    const sounded = putAudio(putAudio(base, { ...clip, id: 'late', start: SECOND }), {
      ...clip,
      id: 'early',
      start: -5,
    })
    expect(sounded.audio.map(sound => [sound.id, sound.start, sound.offset])).toEqual([
      ['early', 0, 0],
      ['late', SECOND, 0],
    ])
    expect(sounded.audio[0]?.duration).toBe(frameDuration(base.fps))
    const sub = putSub(base, {
      id: 's',
      path: 'Sequences/S.seq.json',
      start: 0,
      duration: 0,
      offset: 0,
    })
    expect(sub.subs[0]?.duration).toBe(frameDuration(base.fps))
  })
})

describe('spawnables', () => {
  it('carries the actor in its binding, and gives it back to the scene', () => {
    const actor = createActor('mesh', { name: 'Crate' })
    const bound = bindActors(emptySequence('cinematic', 'level'), [actor], ids)
    const spawning = spawnActors(bound, [actor])
    expect(spawning.bindings[0]?.spawn).toEqual(actor)
    expect(possessActors(spawning, [actor.id]).bindings[0]).not.toHaveProperty('spawn')
  })
})

describe('curves that belong to a block', () => {
  const curve: SequenceChannel = {
    keys: [
      { time: SECOND, value: 1, interpolation: 'linear', tangentMode: 'auto', arrive: 0, leave: 0 },
    ],
  }

  it('travel with a sound, a repeater and a section moved on the clock', () => {
    const base = emptySequence('cinematic', 'level')
    const sound = putAudio(base, {
      id: 'a',
      path: 'Audio/A.wav',
      start: 0,
      duration: SECOND,
      offset: 0,
      volume: 1,
      pitch: curve,
    })
    const moved = sound.audio[0]
    if (!moved) throw new Error('a sound')
    const later = putAudio(sound, { ...moved, start: 2 * SECOND })
    expect(later.audio[0]?.pitch?.keys[0]?.time).toBe(3 * SECOND)
    // Trimming the start edge moves the block's start and its offset together: the content, and
    // the curve keyed on it, stay where they are.
    const trimmed = putAudio(sound, { ...moved, start: SECOND / 2, offset: SECOND / 2 })
    expect(trimmed.audio[0]?.pitch?.keys[0]?.time).toBe(SECOND)
    // A curve the edit itself changed stays where it was put.
    const set = putAudio(sound, { ...moved, start: 2 * SECOND, pitch: { ...curve } })
    expect(set.audio[0]?.pitch?.keys[0]?.time).toBe(SECOND)

    const event = putEvent(base, { id: 'e', at: SECOND, name: 'Hum', until: 2 * SECOND })
    const held = event.events[0]
    if (!held) throw new Error('an event')
    const shifted = putEvent(event, { ...held, at: 3 * SECOND })
    // An end the edit sets itself stays where it was set.
    const given = putEvent(event, { ...held, at: 3 * SECOND, until: 5 * SECOND }, false)
    expect(shifted.events[0]?.until).toBe(4 * SECOND)
    expect(given.events[0]?.until).toBe(5 * SECOND)
  })

  it('give back a weight set to nothing: a key left unweighted holds none', () => {
    const made = ensureTrack(
      emptySequence('cinematic', 'level'),
      createActor('light', { name: 'L' }),
      'lightIntensity',
      ids,
    )
    const keyed = setKeys(made.sequence, made.trackId, 0, [1], 'cubic')
    // By hand: the engine works an auto key's slopes out and ignores its weights.
    const weighted = editKeys(keyed, [{ trackId: made.trackId, time: 0 }], {
      tangentMode: 'user',
      weightMode: 'both',
      arriveWeight: 0,
      leaveWeight: 1,
    })
    const key = weighted.bindings[0]?.tracks[0]?.channels[0]?.keys[0]
    expect(key).toMatchObject({ weightMode: 'both', arriveWeight: 0, leaveWeight: 1 })
    const cleared = editKeys(weighted, [{ trackId: made.trackId, time: 0 }], { weightMode: 'none' })
    expect(cleared.bindings[0]?.tracks[0]?.channels[0]?.keys[0]?.weightMode).toBeUndefined()
  })
})

describe('the weights of a key', () => {
  const lamp = createActor('light', { name: 'L' })
  const keyed = () => {
    const made = ensureTrack(emptySequence('cinematic', 'level'), lamp, 'lightIntensity', ids)
    let sequence = setKeys(made.sequence, made.trackId, 0, [0], 'cubic')
    sequence = setKeys(sequence, made.trackId, SECOND, [3], 'cubic')
    sequence = setKeys(sequence, made.trackId, 2 * SECOND, [0], 'cubic')
    return { sequence, trackId: made.trackId }
  }
  const middle = (sequence: ReturnType<typeof keyed>['sequence']) =>
    sequence.bindings[0]?.tracks[0]?.channels[0]?.keys[1]

  it('start at the engine’s own handle lengths when a mode is turned on', () => {
    const { sequence, trackId } = keyed()
    const set = editKeys(sequence, [{ trackId, time: SECOND }], {
      weightMode: 'both',
      tangentMode: 'user',
      arrive: 3,
    })
    // A third of the hypotenuse of a one-second segment and a slope of 3: √(1 + 9) / 3.
    expect(middle(set)?.arriveWeight).toBeCloseTo(Math.sqrt(10) / 3)
    expect(middle(set)?.leaveWeight).toBeCloseTo(Math.sqrt(10) / 3)
  })

  it('are cleared with the mode, and a side the mode leaves out', () => {
    const { sequence, trackId } = keyed()
    const both = editKeys(sequence, [{ trackId, time: SECOND }], {
      weightMode: 'both',
      tangentMode: 'user',
    })
    const arrive = editKeys(both, [{ trackId, time: SECOND }], { weightMode: 'arrive' })
    expect(middle(arrive)?.leaveWeight).toBeUndefined()
    const none = editKeys(both, [{ trackId, time: SECOND }], { weightMode: 'none' })
    expect(middle(none)?.weightMode).toBeUndefined()
    expect(middle(none)?.arriveWeight).toBeUndefined()
    expect(middle(none)?.leaveWeight).toBeUndefined()
  })

  it('are given only to the keys picked that keep them: a linear or auto key takes none', () => {
    const { sequence, trackId } = keyed()
    const start = { trackId, time: 0 }
    const mid = { trackId, time: SECOND }
    // The key at one second curves by hand; the one at the start stays an auto key.
    const manual = editKeys(sequence, [mid], { tangentMode: 'user' })
    const set = editKeys(manual, [start, mid], { weightMode: 'both' })
    const keys = set.bindings[0]?.tracks[0]?.channels[0]?.keys
    expect(keys?.[0]?.weightMode).toBeUndefined()
    expect(keys?.[1]?.weightMode).toBe('both')
    const linear = editKeys(manual, [mid], { interpolation: 'linear', weightMode: 'both' })
    expect(middle(linear)?.weightMode).toBeUndefined()
  })
})

describe('the weight curve of a section', () => {
  const curve: SequenceChannel = {
    keys: [
      { time: SECOND, value: 1, interpolation: 'linear', tangentMode: 'auto', arrive: 0, leave: 0 },
    ],
  }

  it('stays where it is when the start edge is trimmed at a rate other than 1', () => {
    const made = ensureAnimTrack(
      emptySequence('cinematic', 'level'),
      createActor('model', { name: 'M' }),
      ids,
    )
    const laid = putSection(made.sequence, made.trackId, made.laneId, {
      id: 's',
      clip: 'Walk',
      start: 0,
      duration: 4 * SECOND,
      offset: 0,
      playRate: 2,
      loop: false,
      fadeIn: 0,
      fadeOut: 0,
      weight: curve,
    })
    const section = laid.bindings[0]?.animation?.lanes[0]?.sections[0]
    if (!section) throw new Error('a section')
    // Trimmed by one second: the clip's start moves two clip-seconds on at twice the rate.
    const trimmed = putSection(laid, made.trackId, made.laneId, {
      ...section,
      start: SECOND,
      duration: 3 * SECOND,
      offset: 2 * SECOND,
    })
    expect(trimmed.bindings[0]?.animation?.lanes[0]?.sections[0]?.weight?.keys[0]?.time).toBe(
      SECOND,
    )
    // Its rate edited, or its offset alone: the section does not move, nor does its curve.
    const slower = putSection(laid, made.trackId, made.laneId, { ...section, playRate: 1 })
    expect(slower.bindings[0]?.animation?.lanes[0]?.sections[0]?.weight?.keys[0]?.time).toBe(SECOND)
    const shifted = putSection(laid, made.trackId, made.laneId, { ...section, offset: SECOND })
    expect(shifted.bindings[0]?.animation?.lanes[0]?.sections[0]?.weight?.keys[0]?.time).toBe(
      SECOND,
    )
    // Moved by one second, the clip's place on the clock moves, and the curve with it.
    const moved = putSection(laid, made.trackId, made.laneId, { ...section, start: SECOND })
    expect(moved.bindings[0]?.animation?.lanes[0]?.sections[0]?.weight?.keys[0]?.time).toBe(
      2 * SECOND,
    )
  })
})
