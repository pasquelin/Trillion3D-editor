import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor, ActorOf, Transform } from '@/model/level'
import { emptySequence, type SequenceKey } from '@/model/sequence'
import { ensureTrack, setKeys } from '@/model/sequenceEdits'
import { valueAt } from './sequenceCurve'
import { carriedTrack, avatarFrameOf } from './sequenceAvatarFrame'

const placed = (position: Transform['position'], yaw = 0): Transform => ({
  position,
  rotation: [0, yaw, 0],
  scale: [1, 1, 1],
})

/** A transform track keyed at 0 and 1 s, straight from one key to the other. */
function keyedTrack(from: (number | undefined)[], to: (number | undefined)[]) {
  let serial = 0
  const made = ensureTrack(
    { ...emptySequence('cinematic', 'a'), end: SECOND },
    createActor('mesh', { name: 'Stand-in' }),
    { property: 'transform' },
    () => `id${++serial}`,
  )
  const keyed = setKeys(
    setKeys(made.sequence, made.trackId, 0, from, 'linear'),
    made.trackId,
    SECOND,
    to,
    'linear',
  )
  const track = keyed.bindings[0]?.tracks[0]
  if (!track) throw new Error('a transform track')
  return { sequence: keyed, track }
}

describe('a Player binding’s keys carried to the avatar', () => {
  it('reads where the stand-in was keyed: under its parent, unless both hang from one', () => {
    const start: Actor = { ...createActor('playerStart'), transform: placed([3, 0, 4], 90) }
    const model: Actor = { ...createActor('model', { name: 'Hero' }), parentId: start.id }
    const crate = createActor('mesh', { name: 'Crate' })
    const level = { ...emptyLevel('Field'), actors: [start, model, crate] }
    expect(avatarFrameOf(level, model.id, start.id)).toEqual({
      own: model.transform,
      keyedIn: start.transform,
      under: model.transform,
      avatarIn: null,
    })
    expect(avatarFrameOf(level, crate.id, start.id)).toBeNull()
    expect(avatarFrameOf(level, 'gone', start.id)).toBeNull()
  })

  it('turns the short way round where a turn crosses a half turn', () => {
    // A half turn left over a second, keyed under a parent turned a quarter left: 90° to 270°.
    const { sequence, track } = keyedTrack([0, 0, 0, 0, 0], [0, 0, 0, 0, 180])
    const frame = {
      own: placed([0, 0, 0]),
      keyedIn: placed([0, 0, 0], 90),
      under: null,
      avatarIn: null,
    }
    const yaw = carriedTrack(track, frame, sequence).channels[4]
    if (!yaw) throw new Error('a yaw channel')
    const at = (time: number) => valueAt(yaw.keys, time, yaw) ?? Number.NaN
    expect(at(0)).toBeCloseTo(90, 4)
    expect(at(SECOND * 0.75)).toBeCloseTo(225, 4)
    expect(at(SECOND)).toBeCloseTo(270, 4)
  })

  // Keyed on a camera hung on a rail, the avatar played its keys off by the mount's place.
  it('reads keys made on a rig’s mount there, and writes the avatar on its own parent’s', () => {
    const rail: ActorOf<'cameraRail'> = {
      // `as`: the factory's rail, of the kind asked.
      ...(createActor('cameraRail') as ActorOf<'cameraRail'>),
      transform: placed([10, 0, 0]),
      points: [
        [0, 0, 0],
        [4, 0, 0],
      ],
      mountPosition: 0.5,
    }
    const camera: Actor = { ...createActor('camera'), parentId: rail.id }
    const start = createActor('playerStart')
    const level = { ...emptyLevel('Field'), actors: [rail, camera, start] }
    const frame = avatarFrameOf(level, camera.id, start.id)
    if (!frame) throw new Error('the camera hangs elsewhere than the avatar')
    const { sequence, track } = keyedTrack([0, 1, 0], [0, 1, 0])
    const carried = carriedTrack(track, frame, sequence).channels
    const at = (axis: number) => {
      const channel = carried[axis]
      return channel ? valueAt(channel.keys, SECOND / 2, channel) : undefined
    }
    // The rail 10 m along X, its mount halfway along its 4 m: 12 m.
    expect(at(0)).toBeCloseTo(12, 6)
    expect(at(1)).toBeCloseTo(1, 6)
    // The avatar hung on that same rail's mount takes the keys as they are.
    const held = { ...start, parentId: rail.id }
    const under = avatarFrameOf({ ...level, actors: [rail, camera, held] }, camera.id, held.id)
    expect(under).toBeNull()
    // Hung on another rail, the avatar is written in that one's mount's frame.
    const other: Actor = { ...rail, id: 'other', transform: placed([0, 0, 0]) }
    const elsewhere = { ...start, parentId: other.id }
    const across = avatarFrameOf(
      { ...level, actors: [rail, camera, other, elsewhere] },
      camera.id,
      elsewhere.id,
    )
    if (!across) throw new Error('the camera hangs elsewhere than the avatar')
    const x = carriedTrack(track, across, sequence).channels[0]
    expect(x && valueAt(x.keys, SECOND / 2, x)).toBeCloseTo(10, 6)
  })

  it('writes the avatar in its own parent’s frame', () => {
    // Keyed at the root, a metre along X; the avatar hangs under a group 5 m along X.
    const { sequence, track } = keyedTrack([1, 0, 0], [1, 0, 0])
    const frame = {
      own: placed([0, 0, 0]),
      keyedIn: null,
      under: null,
      avatarIn: placed([5, 0, 0]),
    }
    const x = carriedTrack(track, frame, sequence).channels[0]
    if (!x) throw new Error('an x channel')
    expect(valueAt(x.keys, SECOND / 2, x)).toBeCloseTo(-4, 6)
  })
})

// Baked at the sequence's rate up to its last key: a stray key an hour out made a million keys.
describe('a Player binding’s keys far out of the range it plays', () => {
  it('bakes the range it plays alone, a key out of it carried once, as it is read', () => {
    const { sequence, track } = keyedTrack([0, 0, 0], [1, 0, 0])
    const HOUR = 3600 * SECOND
    const stray = setKeys(sequence, track.id, HOUR, [9, 0, 0], 'linear').bindings[0]?.tracks[0]
    if (!stray) throw new Error('a transform track')
    const frame = {
      own: placed([0, 0, 0]),
      keyedIn: null,
      under: null,
      avatarIn: placed([5, 0, 0]),
    }
    const x = carriedTrack(stray, frame, sequence).channels[0]
    if (!x) throw new Error('an x channel')
    // A second at its rate, its ends and its keys: never a key a frame over the hour.
    expect(x.keys.length).toBeLessThan(sequence.fps + 8)
    expect(valueAt(x.keys, SECOND / 2, x)).toBeCloseTo(-4.5, 6)
    expect(valueAt(x.keys, HOUR, x)).toBeCloseTo(4, 6)
  })

  // A section playing a sub-sequence an hour, past its end: its held keys made an hour of frames.
  it('bakes no frame where every channel holds still, however far it is played', () => {
    const { sequence, track } = keyedTrack([0, 0, 0], [1, 0, 0])
    const HOUR = 3600 * SECOND
    const frame = {
      own: placed([0, 0, 0]),
      keyedIn: null,
      under: null,
      avatarIn: placed([5, 0, 0]),
    }
    const x = carriedTrack(track, frame, { ...sequence, end: HOUR }).channels[0]
    if (!x) throw new Error('an x channel')
    expect(x.keys.length).toBeLessThan(sequence.fps + 8)
    expect(valueAt(x.keys, HOUR, x)).toBeCloseTo(-4, 6)
  })

  // Its last key's leaving slope, baked there, curved the avatar on past it to the end and back.
  it('holds where its last key leaves it, a slope set on that key included', () => {
    const { sequence, track } = keyedTrack([0, 0, 0], [1, 0, 0])
    // Along X, a metre in a second, leaving each key at 2 m/s.
    const steep: Pick<SequenceKey, 'interpolation' | 'tangentMode' | 'arrive' | 'leave'> = {
      interpolation: 'cubic',
      tangentMode: 'user',
      arrive: 2,
      leave: 2,
    }
    const sloped = {
      ...track,
      channels: track.channels.map((channel, index) =>
        index === 0
          ? { ...channel, keys: channel.keys.map(key => ({ ...key, ...steep })) }
          : channel,
      ),
    }
    const frame = {
      own: placed([0, 0, 0]),
      keyedIn: null,
      under: null,
      avatarIn: placed([5, 0, 0]),
    }
    const x = carriedTrack(sloped, frame, { ...sequence, end: 5 * SECOND }).channels[0]
    if (!x) throw new Error('an x channel')
    for (const seconds of [1.5, 2, 3, 5])
      expect(valueAt(x.keys, seconds * SECOND, x), `${seconds} s`).toBeCloseTo(-4, 4)
  })
})

describe('a Player binding keyed on the avatar’s own look', () => {
  it('places the avatar so that its look lands where the keys put it, turned as the scene has it', () => {
    // The mascot under its start, turned a half turn; keyed where it stands, a metre on.
    const start: Actor = { ...createActor('playerStart'), transform: placed([3, 0, 4], 90) }
    const hero: Actor = {
      ...createActor('model', { name: 'Hero' }),
      parentId: start.id,
      transform: placed([0, 0, 0], 180),
    }
    const level = { ...emptyLevel('Field'), actors: [start, hero] }
    const frame = avatarFrameOf(level, hero.id, start.id)
    if (!frame) throw new Error('the look hangs under the avatar')
    const { sequence, track } = keyedTrack([0, 0, 0, 0, 180], [0, 0, 1, 0, 180])
    const channels = carriedTrack(track, frame, sequence).channels
    const at = (time: number) =>
      channels.map(channel => valueAt(channel.keys, time, channel) ?? Number.NaN)
    // At rest the avatar stands where its start does, facing its way; a metre on along the start's Z.
    const close = (values: number[], expected: number[]) =>
      expected.forEach((value, axis) => expect(values[axis]).toBeCloseTo(value, 4))
    close(at(0), [3, 0, 4, 0, 90, 0, 1, 1, 1])
    close(at(SECOND), [4, 0, 4, 0, 90, 0, 1, 1, 1])
  })
})

describe('a Player binding’s track with no key', () => {
  it('stays without one: it moves the avatar nowhere', () => {
    let serial = 0
    const made = ensureTrack(
      emptySequence('cinematic', 'a'),
      createActor('mesh', { name: 'Stand-in' }),
      { property: 'transform' },
      () => `id${++serial}`,
    )
    const track = made.sequence.bindings[0]?.tracks[0]
    if (!track) throw new Error('a transform track')
    const frame = {
      own: placed([2, 0, 0]),
      keyedIn: placed([1, 0, 0]),
      under: null,
      avatarIn: null,
    }
    expect(carriedTrack(track, frame, made.sequence)).toBe(track)
  })
})
