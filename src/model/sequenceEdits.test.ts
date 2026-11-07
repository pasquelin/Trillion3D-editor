import { describe, expect, it } from 'vitest'
import { frameDuration, SECOND } from '@shared/domain/time'
import { emptySequence } from './sequence'
import {
  addCut,
  bindActors,
  editCut,
  editKeys,
  ensureTrack,
  keyTimes,
  moveKeys,
  possessActors,
  putAudio,
  putEvent,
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
    const sub = putSub(base, { id: 's', path: 'Video/S.otio', start: 0, duration: 0, offset: 0 })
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
