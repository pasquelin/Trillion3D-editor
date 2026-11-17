import { describe, expect, it, vi } from 'vitest'
import type { Camera, Object3D, SequenceSoundVoice, SequenceTrack, World } from 'trillion3d'
import { toLinear } from '@shared/domain/color'
import { SECOND } from '@shared/domain/time'
import { createActor } from '@/model/factory'
import {
  CAMERA_FOV,
  emptySequence,
  LIGHT_INTENSITY,
  MATERIAL_COLOR,
  type Sequence,
  type SequenceChannel,
  type SequenceKey,
  type TrackKind,
} from '@/model/sequence'
import {
  addCut,
  carryActors,
  ensureAnimTrack,
  ensureTrack,
  putAudio,
  putEvent,
  putSection,
  putSub,
  setKeys,
} from '@/model/sequenceEdits'
import { composeSequence } from './sequenceCompose'
import { newKey, readAt, settledKeys, valueAt } from './sequenceCurve'
import { specOf } from './sequenceSpec'

const box = createActor('mesh', { name: 'Box' })
const camera = createActor('camera', { name: 'Cam' })
let serial = 0
const ids = () => `id${++serial}`

/** A stand-in for an engine colour: its linear channels, set together. */
const colourOf = (r: number, g: number, b: number) => ({
  r,
  g,
  b,
  setRGB(red: number, green: number, blue: number) {
    Object.assign(this, { r: red, g: green, b: blue })
  },
})

// `as`: stand-ins for the engine's objects, which a spec only holds.
const object = {
  position: {},
  rotation: {},
  scale: {},
  isMesh: true,
  material: { color: colourOf(1, 1, 1) },
} as unknown as Object3D
const eye = {} as unknown as Camera
const view = {} as unknown as World
const voice = {
  play: vi.fn(),
  stop: vi.fn(),
  seek: vi.fn(),
  volume: 1,
  pitch: 1,
} satisfies SequenceSoundVoice

type Host = Parameters<typeof specOf>[1]

const host = (change: Partial<Host> = {}): Host => ({
  bound: id => (id === box.id ? { actor: box, object } : null),
  camera: id => (id === camera.id ? eye : null),
  completion: 'keep',
  view,
  model: () => null,
  voice: () => voice,
  ...change,
})

/** The box goes from x 0 to 10 over two seconds, a colour keyed on red only. */
function walk(): Sequence {
  const base = { ...emptySequence('cinematic', 'level'), end: 2 * SECOND }
  const moved = ensureTrack(base, box, { property: 'transform' }, ids)
  const keyed = setKeys(
    setKeys(moved.sequence, moved.trackId, 0, [0, 1, 0], 'linear'),
    moved.trackId,
    2 * SECOND,
    [10, 1, 0],
    'linear',
  )
  const tinted = ensureTrack(keyed, box, MATERIAL_COLOR, ids)
  return setKeys(tinted.sequence, tinted.trackId, 0, [0.5, undefined, undefined], 'linear')
}

const kinds = (tracks: readonly SequenceTrack[]) => tracks.map(track => track.kind)

describe('a sequence as the engine plays it', () => {
  it('gives the range in seconds, and plays as its player says: looping forever', async () => {
    const sequence = { ...walk(), start: SECOND / 2 }
    const spec = await specOf(
      composeSequence(sequence, () => null),
      {
        ...host(),
        playback: { loop: true, playRate: 2, pauseAtEnd: true },
      },
    )
    expect(spec).toMatchObject({ start: 0.5, end: 2, playRate: 2, loopCount: -1, pauseAtEnd: true })
  })

  it('plays once at the clock’s pace when no player says otherwise', async () => {
    const spec = await specOf(
      composeSequence(walk(), () => null),
      host(),
    )
    expect(spec).toMatchObject({ playRate: 1, loopCount: 0, pauseAtEnd: false })
  })

  it('keys a transform in seconds, an axis with no key left to the object', async () => {
    const spec = await specOf(
      composeSequence(walk(), () => null),
      host(),
    )
    const move = spec.tracks.find(track => track.kind === 'transform')
    if (move?.kind !== 'transform') throw new Error('a transform track')
    expect(move.position?.x?.keys.map(key => [key.time, key.value])).toEqual([
      [0, 0],
      [2, 10],
    ])
    expect(move.rotation?.x).toBeUndefined()
    expect(move.completion).toBe('keep')
  })

  it('keys a colour in sRGB as the editor reads it, a channel without a key left out', async () => {
    const spec = await specOf(
      composeSequence(walk(), () => null),
      host(),
    )
    const tint = spec.tracks.find(track => track.kind === 'color')
    if (tint?.kind !== 'color') throw new Error('a colour track')
    expect(tint.channels.r?.keys[0]?.value).toBeCloseTo(0.5)
    expect(tint.channels.g).toBeUndefined()
  })

  it('leaves out what is not in the scene, and gives the view only when it is lent one', async () => {
    const sequence = addCut(walk(), { id: 'cut', cameraId: camera.id, start: 0 })
    const lent = await specOf(
      composeSequence(sequence, () => null),
      host({ bound: () => null }),
    )
    expect(kinds(lent.tracks)).toEqual(['cameraCut'])
    const { view: _view, ...closed } = host()
    const unlocked = await specOf(
      composeSequence(sequence, () => null),
      closed,
    )
    expect(kinds(unlocked.tracks)).not.toContain('cameraCut')
  })

  it('tells its events, and plays its sounds from the file’s own offset', async () => {
    const base = putEvent(walk(), { id: 'ev', at: 1.5 * SECOND, name: 'OpenDoor' })
    const sequence = putAudio(base, {
      id: 'a',
      path: 'Audio/Step.wav',
      start: SECOND,
      duration: SECOND,
      offset: SECOND / 4,
      volume: 0.5,
    })
    const spec = await specOf(
      composeSequence(sequence, () => null),
      host(),
    )
    const events = spec.tracks.find(track => track.kind === 'event')
    const sounds = spec.tracks.find(track => track.kind === 'audio')
    expect(events).toMatchObject({ keys: [{ time: 1.5, name: 'OpenDoor' }] })
    expect(sounds).toMatchObject({
      sections: [{ start: 1, end: 2, offset: 0.25, volume: { defaultValue: 0.5 } }],
    })
  })

  it('lays a sub-sequence on the outer clock before the outer tracks, so the outer wins', async () => {
    const master = putSub(
      { ...emptySequence('cinematic', 'level'), end: 10 * SECOND },
      {
        id: 'sub',
        path: 'Sequences/Shot.seq.json',
        start: 4 * SECOND,
        duration: SECOND,
        offset: SECOND / 2,
      },
    )
    const outer = ensureTrack(master, box, { property: 'transform' }, ids)
    const keyed = setKeys(outer.sequence, outer.trackId, 0, [undefined, 9, undefined], 'linear')
    const spec = await specOf(
      composeSequence(keyed, path => (path === 'Sequences/Shot.seq.json' ? walk() : null)),
      host(),
    )
    const moves = spec.tracks.flatMap(track => (track.kind === 'transform' ? [track] : []))
    expect(moves).toHaveLength(2)
    // The shot's key at its own 0.5 s plays at 4 s: its section starts there.
    expect(moves[0]?.position?.x?.keys[0]?.time).toBe(4)
    expect(moves[0]?.position?.x?.preInfinity).toBe('none')
    expect(moves[1]?.position?.y).toBeDefined()
  })

  it('lays a sub-sequence of a higher bias after the outer tracks, its shot over theirs', async () => {
    const shot = addCut(walk(), { id: 'shot', cameraId: camera.id, start: 0, duration: 2 * SECOND })
    const sub = { id: 'sub', path: 'Sequences/Shot.seq.json', start: 0, duration: 2 * SECOND }
    const master = putSub(
      addCut(
        { ...emptySequence('cinematic', 'level'), end: 10 * SECOND },
        { id: 'outer', cameraId: 'other', start: 0, duration: 2 * SECOND },
      ),
      { ...sub, offset: 0, bias: 1 },
    )
    const outer = ensureTrack(master, box, { property: 'transform' }, ids)
    const keyed = setKeys(outer.sequence, outer.trackId, 0, [undefined, 9, undefined], 'linear')
    // `as`: a second stand-in camera, told apart from `eye` by identity alone.
    const other = {} as unknown as Camera
    const spec = await specOf(
      composeSequence(keyed, path => (path === 'Sequences/Shot.seq.json' ? shot : null)),
      host({ camera: id => (id === camera.id ? eye : id === 'other' ? other : null) }),
    )
    const moves = spec.tracks.flatMap(track => (track.kind === 'transform' ? [track] : []))
    // The outer y first, the shot's walk last: it writes over it.
    expect(moves[0]?.position?.y).toBeDefined()
    expect(moves[1]?.position?.x?.keys[0]?.time).toBe(0)
    const cuts = spec.tracks.find(track => track.kind === 'cameraCut')
    if (cuts?.kind !== 'cameraCut') throw new Error('a camera cut track')
    expect(cuts.sections.map(one => one.camera)).toEqual([eye])
  })

  it('puts a spawnable in the world during its section alone, through a bool track', async () => {
    const shot = carryActors(
      { ...emptySequence('cinematic', 'level'), end: 2 * SECOND },
      [box],
      ids,
    )
    const sub = { id: 'sub', path: 'Sequences/Shot.seq.json', start: 4 * SECOND, offset: 0 }
    const master = putSub(
      { ...emptySequence('cinematic', 'level'), end: 10 * SECOND },
      { ...sub, duration: SECOND },
    )
    const composed = composeSequence(master, path =>
      path === 'Sequences/Shot.seq.json' ? shot : null,
    )
    const presence = { spawned: true }
    const spec = await specOf(
      composed,
      host({ bound: id => (id === box.id ? { actor: box, object, presence } : null) }),
    )
    expect(spec.tracks.filter(track => track.kind === 'bool')).toEqual([
      expect.objectContaining({
        target: presence,
        property: 'spawned',
        channel: {
          keys: [
            { time: 0, value: false },
            { time: 4, value: true },
            { time: 5, value: false },
          ],
          preInfinity: 'constant',
          postInfinity: 'constant',
        },
      }),
    ])
    // An actor the host did not build switches none.
    const none = await specOf(composed, host())
    expect(none.tracks.some(track => track.kind === 'bool')).toBe(false)
  })
})

// As the reference's cut on a camera not spawned: the game's view shows meanwhile, the shot back
// on the camera as it returns — its own Spawned track off, or the rig it hangs on out.
describe('a cut on a camera out of the world', () => {
  const rail = { ...createActor('cameraRail'), id: 'rail' }
  const lens = { ...createActor('camera', { name: 'Lens' }), id: 'lens', parentId: rail.id }
  /** The shot on the lens from 0 to 4 s, `off` keyed out of the world from 1 s to 2 s. */
  const shotWith = (off: string) => {
    const carried = carryActors(
      { ...emptySequence('cinematic', 'level'), end: 4 * SECOND },
      [rail, lens],
      ids,
    )
    const spawned = ensureTrack(
      carried,
      off === rail.id ? rail : lens,
      { property: 'spawned' },
      ids,
    )
    const keyed = [0, 1, 2].reduce(
      (sequence, second) =>
        setKeys(sequence, spawned.trackId, second * SECOND, [second === 1 ? 0 : 1], 'constant'),
      spawned.sequence,
    )
    return addCut(keyed, { id: 'c', cameraId: lens.id, start: 0, duration: 4 * SECOND })
  }
  const spansOf = async (sequence: Sequence) => {
    const spec = await specOf(
      composeSequence(sequence, () => null),
      host({ camera: id => (id === lens.id ? eye : null) }),
    )
    const cuts = spec.tracks.find(track => track.kind === 'cameraCut')
    if (cuts?.kind !== 'cameraCut') throw new Error('a camera cut track')
    return cuts.sections.map(one => [one.start, one.end]).sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))
  }

  it('leaves the view to the game while the camera’s Spawned track has it out', async () => {
    expect(await spansOf(shotWith(lens.id))).toEqual([
      [0, 1],
      [2, 4],
    ])
  })

  it('leaves it to the game while the rig the camera hangs on is out', async () => {
    expect(await spansOf(shotWith(rail.id))).toEqual([
      [0, 1],
      [2, 4],
    ])
  })
})

describe('the engine’s own settings, as the document holds them', () => {
  it('hands a key its weights and a channel its extrapolations, a track its completion', async () => {
    const moved = ensureTrack(walk(), box, LIGHT_INTENSITY, ids)
    const keyed = setKeys(moved.sequence, moved.trackId, 0, [1], 'cubic')
    const sequence: Sequence = {
      ...keyed,
      bindings: keyed.bindings.map(binding => ({
        ...binding,
        tracks: binding.tracks.map(track =>
          track.property !== 'transform'
            ? track
            : {
                ...track,
                completion: 'restore',
                channels: track.channels.map((channel, at) => ({
                  ...channel,
                  postInfinity: 'cycle',
                  keys: channel.keys.map((key, index) =>
                    at !== 0
                      ? key
                      : index === 0
                        ? {
                            ...key,
                            interpolation: 'cubic',
                            tangentMode: 'user',
                            weightMode: 'both',
                            arriveWeight: 2,
                          }
                        : {
                            ...key,
                            interpolation: 'cubic',
                            tangentMode: 'smartAuto',
                            weightMode: 'both',
                            arriveWeight: 2,
                          },
                  ),
                })),
              },
        ),
      })),
    }
    const spec = await specOf(
      composeSequence(sequence, () => null),
      host(),
    )
    const move = spec.tracks.find(track => track.kind === 'transform')
    if (move?.kind !== 'transform') throw new Error('a transform track')
    expect(move.completion).toBe('restore')
    expect(move.position?.x).toMatchObject({ postInfinity: 'cycle' })
    expect(move.position?.x?.keys[0]).toMatchObject({
      tangentMode: 'user',
      weightMode: 'both',
      arriveWeight: 2,
    })
    // (A linear key's weights are dropped too: the engine zeroes them, so the keys here are cubic.)
    // A key the engine works the tangents of is sent as it is, with none and no weights: the
    // engine drops those of such a key, and starts its own from none.
    const smart = move.position?.x?.keys[1]
    expect(smart).toMatchObject({ tangentMode: 'smartAuto', arriveTangent: 0, leaveTangent: 0 })
    expect(smart?.weightMode).toBeUndefined()
  })

  it('tells a repeater at every frame of its span, and an event by the way it fires', async () => {
    const base = putEvent(walk(), { id: 'a', at: SECOND, name: 'Hum', until: 2 * SECOND })
    const sequence = putEvent(base, { id: 'b', at: SECOND, name: 'Back', fireForwards: false })
    const spec = await specOf(
      composeSequence(sequence, () => null),
      host(),
    )
    const events = spec.tracks.flatMap(track => (track.kind === 'event' ? [track] : []))
    expect(events).toHaveLength(2)
    expect(events.find(track => track.repeaters?.length)?.repeaters?.[0]).toMatchObject({
      start: 1,
      end: 2,
      name: 'Hum',
    })
    expect(events.find(track => track.fireForwards === false)?.keys[0]?.name).toBe('Back')
  })

  it('keeps a sound’s own volume where its volume curve gives no value', async () => {
    const curve: SequenceChannel = {
      keys: [newKey(SECOND / 2, 0.5, 'linear')],
      preInfinity: 'none',
      postInfinity: 'none',
    }
    const sequence = putAudio(walk(), {
      id: 'a',
      path: 'Audio/Wind.wav',
      start: 0,
      duration: SECOND,
      offset: 0,
      volume: 2,
      volumeCurve: curve,
    })
    const spec = await specOf(
      composeSequence(sequence, () => null),
      host(),
    )
    const sounds = spec.tracks.find(track => track.kind === 'audio')
    if (sounds?.kind !== 'audio') throw new Error('an audio track')
    const volume = sounds.sections[0]?.volume
    // 2 before the curve, its 0.5 times 2 at its key, and 2 again just after it.
    expect(volume?.keys.map(key => key.value)).toEqual([2, 1, 2])
    expect(volume?.keys.map(key => key.interpolation)).toEqual(['constant', 'linear', 'constant'])
    expect(volume?.postInfinity).toBe('constant')
  })

  it('sends the keys of a volume curve with the tangents the Curves panel draws', async () => {
    const auto = (seconds: number, value: number): SequenceKey =>
      newKey(seconds * SECOND, value, 'cubic')
    const curve: SequenceChannel = {
      keys: [auto(0.25, 0.2), auto(0.5, 0.8), auto(0.75, 0.4)],
      preInfinity: 'none',
      postInfinity: 'none',
    }
    const sequence = putAudio(walk(), {
      id: 'a',
      path: 'Audio/Wind.wav',
      start: 0,
      duration: SECOND,
      offset: 0,
      volume: 1,
      volumeCurve: curve,
    })
    const spec = await specOf(
      composeSequence(sequence, () => null),
      host(),
    )
    const sounds = spec.tracks.find(track => track.kind === 'audio')
    if (sounds?.kind !== 'audio') throw new Error('an audio track')
    const sent = sounds.sections[0]?.volume?.keys ?? []
    const drawn = settledKeys(curve.keys)
    // The key added before the curve and the one after it leave the curve's own as it is drawn:
    // given as manual keys, so the engine settles nothing again, with the panel's tangents.
    expect(
      sent.slice(1, 4).map(key => [key.tangentMode, key.arriveTangent, key.leaveTangent]),
    ).toEqual(drawn.map(key => ['user', key.arrive, key.leave]))
    // The first key was flat at the curve's end: it still is.
    expect(sent[1]?.leaveTangent).toBe(0)
  })

  it('keeps the kind of a volume curve’s last key, which decides the segment before it', async () => {
    const curve: SequenceChannel = {
      keys: [newKey(SECOND / 4, 0.2, 'linear'), newKey(SECOND / 2, 0.8, 'cubic')],
      postInfinity: 'none',
    }
    const sequence = putAudio(walk(), {
      id: 'a',
      path: 'Audio/Wind.wav',
      start: 0,
      duration: SECOND,
      offset: 0,
      volume: 1,
      volumeCurve: curve,
    })
    const spec = await specOf(
      composeSequence(sequence, () => null),
      host(),
    )
    const sounds = spec.tracks.find(track => track.kind === 'audio')
    if (sounds?.kind !== 'audio') throw new Error('an audio track')
    const kinds = sounds.sections[0]?.volume?.keys.map(key => key.interpolation)
    expect(kinds).toEqual(['linear', 'cubic', 'constant'])
  })

  it('scales a weight with the values it is a handle length of', async () => {
    const weighted: SequenceKey = {
      ...newKey(0, 1, 'cubic'),
      tangentMode: 'user',
      arrive: 3,
      leave: 3,
      weightMode: 'both',
      arriveWeight: 2,
      leaveWeight: 2,
    }
    const sequence = putAudio(walk(), {
      id: 'a',
      path: 'Audio/Wind.wav',
      start: 0,
      duration: SECOND,
      offset: 0,
      volume: 2,
      volumeCurve: { keys: [weighted, { ...weighted, time: SECOND / 2 }] },
    })
    const spec = await specOf(
      composeSequence(sequence, () => null),
      host(),
    )
    const sounds = spec.tracks.find(track => track.kind === 'audio')
    if (sounds?.kind !== 'audio') throw new Error('an audio track')
    const key = sounds.sections[0]?.volume?.keys[0]
    // The handle's run is unchanged and its rise doubled: its length is that of the new slope.
    expect(key?.leaveTangent).toBe(6)
    expect(key?.leaveWeight).toBeCloseTo((2 / Math.hypot(1, 3)) * Math.hypot(1, 6))
  })

  it('plays a sound looping, eased and pitched', async () => {
    const sequence = putAudio(walk(), {
      id: 'a',
      path: 'Audio/Wind.wav',
      start: 0,
      duration: SECOND,
      offset: 0,
      volume: 1,
      loop: true,
      easeIn: SECOND / 4,
      pitch: {
        keys: [
          {
            time: 0,
            value: 1.5,
            interpolation: 'linear',
            tangentMode: 'auto',
            arrive: 0,
            leave: 0,
          },
        ],
      },
    })
    const spec = await specOf(
      composeSequence(sequence, () => null),
      host(),
    )
    const sounds = spec.tracks.find(track => track.kind === 'audio')
    expect(sounds).toMatchObject({ sections: [{ loop: true, easeIn: 0.25 }] })
    expect(sounds?.kind === 'audio' && sounds.sections[0]?.pitch?.keys[0]?.value).toBe(1.5)
  })
})

describe('what a sub-sequence and a colour hand the engine', () => {
  it('hands a colour’s keys and slopes as authored: the engine’s curve is the editor’s', async () => {
    const tint = ensureTrack(
      { ...emptySequence('cinematic', 'level'), end: 4 * SECOND },
      box,
      MATERIAL_COLOR,
      ids,
    )
    const manual = (time: number, value: number): SequenceKey => ({
      ...newKey(time, value, 'cubic'),
      tangentMode: 'user',
      arrive: 2,
      leave: 2,
    })
    const sequence: Sequence = {
      ...tint.sequence,
      bindings: tint.sequence.bindings.map(binding => ({
        ...binding,
        tracks: binding.tracks.map(track => ({
          ...track,
          channels: track.channels.map((channel, at) =>
            at === 0 ? { ...channel, keys: [manual(0, 0.5), manual(SECOND, 1)] } : channel,
          ),
        })),
      })),
    }
    const spec = await specOf(
      composeSequence(sequence, () => null),
      host(),
    )
    const colour = spec.tracks.find(track => track.kind === 'color')
    if (colour?.kind !== 'color') throw new Error('a colour track')
    const first = colour.channels.r?.keys[0]
    expect(first?.value).toBeCloseTo(0.5)
    expect(first?.leaveTangent).toBe(2)
  })

  it('cuts a sub-sequence’s curves to its section: nothing before it, nothing after it', async () => {
    const master = putSub(
      { ...emptySequence('cinematic', 'level'), end: 10 * SECOND },
      {
        id: 'sub',
        path: 'Sequences/Shot.seq.json',
        start: 4 * SECOND,
        duration: SECOND,
        offset: SECOND / 2,
      },
    )
    const spec = await specOf(
      composeSequence(master, path => (path === 'Sequences/Shot.seq.json' ? walk() : null)),
      host(),
    )
    const move = spec.tracks.find(track => track.kind === 'transform')
    if (move?.kind !== 'transform') throw new Error('a transform track')
    expect(move.position?.x).toMatchObject({ preInfinity: 'none', postInfinity: 'none' })
  })
})

describe('a model that is not there, or still loading', () => {
  it('leaves only its animation out of the spec', async () => {
    const withBox = ensureTrack(
      { ...emptySequence('cinematic', 'level'), end: 2 * SECOND },
      box,
      { property: 'transform' },
      ids,
    )
    const keyed = setKeys(withBox.sequence, withBox.trackId, 0, [1, 2, 3], 'linear')
    const spec = await specOf(
      composeSequence(keyed, () => null),
      host({ model: () => null }),
    )
    expect(kinds(spec.tracks)).toEqual(['transform'])
  })
})

describe('what the engine plays, held as the game always held it', () => {
  const cycle: SequenceChannel['postInfinity'] = 'cycle'
  const none: SequenceChannel['postInfinity'] = 'none'
  const oscillate: SequenceChannel['postInfinity'] = 'oscillate'

  it('holds a light’s intensity at zero and up', async () => {
    const lamp = createActor('light', { name: 'Lamp' })
    const light = { intensity: 1, isLight: true }
    // `as`: a stand-in for the engine's light, which a spec only holds.
    const standIn = light as unknown as Object3D
    const made = ensureTrack(
      { ...emptySequence('cinematic', 'level'), end: SECOND },
      lamp,
      LIGHT_INTENSITY,
      ids,
    )
    const keyed = setKeys(made.sequence, made.trackId, 0, [-2], 'linear')
    const spec = await specOf(
      composeSequence(keyed, () => null),
      host({ bound: () => ({ actor: lamp, object: standIn }) }),
    )
    const track = spec.tracks.find(one => one.kind === 'number')
    if (track?.kind !== 'number') throw new Error('a number track')
    // The engine writes what its curve gives, between keys too: the target holds it at zero.
    Reflect.set(track.target, track.property, -2)
    expect(light.intensity).toBe(0)
    Reflect.set(track.target, track.property, 3)
    expect(light.intensity).toBe(3)
  })

  it('holds a colour to 0–1 and writes it in linear light on every write the engine makes', async () => {
    const set = vi.fn()
    // `as`: a stand-in for a mesh with a colour, which a spec only holds.
    const mesh = {
      isMesh: true,
      material: { color: { r: 0, g: 0, b: 0, setRGB: set } },
    } as unknown as Object3D
    const tint = ensureTrack(
      { ...emptySequence('cinematic', 'level'), end: SECOND },
      box,
      MATERIAL_COLOR,
      ids,
    )
    const keyed = setKeys(tint.sequence, tint.trackId, 0, [0.5, 0.5, 0.5], 'linear')
    const spec = await specOf(
      composeSequence(keyed, () => null),
      host({ bound: () => ({ actor: box, object: mesh }) }),
    )
    const track = spec.tracks.find(one => one.kind === 'color')
    if (track?.kind !== 'color') throw new Error('a colour track')
    // `as`: the track's target is the object the spec made, with the colour it writes.
    const target = track.target as { color: { setRGB(r: number, g: number, b: number): void } }
    target.color.setRGB(-1, 0.5, 4)
    // Held to 0–1 in sRGB, written in linear light.
    expect(set).toHaveBeenCalledWith(0, toLinear(0.5), 1)
  })

  it('cuts the shots of a sub-sequence where the outer sequence has one', async () => {
    const shot = (start: number) =>
      addCut(
        { ...emptySequence('cinematic', 'level'), end: 4 * SECOND },
        {
          id: `c${start}`,
          cameraId: camera.id,
          start: start * SECOND,
          duration: 2 * SECOND,
        },
      )
    const master = putSub(
      addCut(
        { ...emptySequence('cinematic', 'level'), end: 10 * SECOND },
        {
          id: 'outer',
          cameraId: camera.id,
          start: 1 * SECOND,
          duration: SECOND,
        },
      ),
      { id: 'sub', path: 'Sequences/Shot.seq.json', start: 0, duration: 4 * SECOND, offset: 0 },
    )
    const spec = await specOf(
      composeSequence(master, path => (path === 'Sequences/Shot.seq.json' ? shot(0) : null)),
      host(),
    )
    const cuts = spec.tracks.find(track => track.kind === 'cameraCut')
    if (cuts?.kind !== 'cameraCut') throw new Error('a camera cut track')
    const spans = cuts.sections
      .map(one => [one.start, one.end])
      .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))
    // The sub-sequence's shot, 0–2 s, is cut where the outer one, 1–2 s, stands.
    expect(spans).toEqual([
      [0, 1],
      [1, 2],
    ])
  })

  it('keeps a channel’s extrapolation inside a section, and writes nothing after it', async () => {
    const master = putSub(
      { ...emptySequence('cinematic', 'level'), end: 10 * SECOND },
      { id: 'sub', path: 'Sequences/Shot.seq.json', start: 0, duration: 4 * SECOND, offset: 0 },
    )
    const cycling = walk()
    const looped: Sequence = {
      ...cycling,
      bindings: cycling.bindings.map(binding => ({
        ...binding,
        tracks: binding.tracks.map(track =>
          track.property === 'transform'
            ? {
                ...track,
                channels: track.channels.map(channel => ({
                  ...channel,
                  postInfinity: cycle,
                })),
              }
            : track,
        ),
      })),
    }
    const spec = await specOf(
      composeSequence(master, path => (path === 'Sequences/Shot.seq.json' ? looped : null)),
      host(),
    )
    const move = spec.tracks.find(track => track.kind === 'transform')
    if (move?.kind !== 'transform') throw new Error('a transform track')
    const x = move.position?.x
    expect(x?.postInfinity).toBe('none')
    // The two-second walk goes round again to the section's end at four seconds.
    expect(x?.keys.at(-1)?.time).toBe(4)
  })

  it('writes no edge where the channel gives no value, nor a held one before an extrapolation', async () => {
    const master = putSub(
      { ...emptySequence('cinematic', 'level'), end: 10 * SECOND },
      { id: 'sub', path: 'Sequences/Shot.seq.json', start: 0, duration: 6 * SECOND, offset: 0 },
    )
    const bare = walk()
    const limited: Sequence = {
      ...bare,
      bindings: bare.bindings.map(binding => ({
        ...binding,
        tracks: binding.tracks.map(track =>
          track.property === 'transform'
            ? {
                ...track,
                channels: track.channels.map(channel => ({ ...channel, postInfinity: none })),
              }
            : track,
        ),
      })),
    }
    const spec = await specOf(
      composeSequence(master, path => (path === 'Sequences/Shot.seq.json' ? limited : null)),
      host(),
    )
    const move = spec.tracks.find(track => track.kind === 'transform')
    if (move?.kind !== 'transform') throw new Error('a transform track')
    // The walk ends at two seconds: nothing is keyed up to the section's end at six.
    expect(move.position?.x?.keys.at(-1)?.time).toBe(2)
  })

  describe('inside a cut section the engine is sent tangents it cannot change', () => {
    /** The keys sent for `inner`'s x, cut to `duration` seconds of it from `offset`. */
    const cutOf = async (inner: Sequence, duration: number, offset = 0) => {
      const master = putSub(
        { ...emptySequence('cinematic', 'level'), end: 400 * SECOND },
        {
          id: 'sub',
          path: 'Sequences/Shot.seq.json',
          start: 0,
          duration: duration * SECOND,
          offset: offset * SECOND,
        },
      )
      const spec = await specOf(
        composeSequence(master, path => (path === 'Sequences/Shot.seq.json' ? inner : null)),
        host(),
      )
      const move = spec.tracks.find(one => one.kind === 'transform')
      if (move?.kind !== 'transform') throw new Error('a transform track')
      return move.position?.x?.keys ?? []
    }

    it('a linear key of an odd oscillation lap goes with its chord, backwards', async () => {
      const bare = walk()
      const swing: Sequence = {
        ...bare,
        bindings: bare.bindings.map(binding => ({
          ...binding,
          tracks: binding.tracks.map(track =>
            track.property === 'transform'
              ? {
                  ...track,
                  channels: track.channels.map(channel => ({
                    ...channel,
                    postInfinity: oscillate,
                  })),
                }
              : track,
          ),
        })),
      }
      const keys = await cutOf(swing, 6)
      // The walk is a line of 5 a second: out and back and out again, tangents given, all cubic.
      expect(keys.every(key => key.interpolation === 'cubic' && key.tangentMode === 'user')).toBe(
        true,
      )
      // Each lap starts its line: out at +5, back at −5, the segment's chord the other way.
      const starts = keys.filter(key => key.leaveTangent !== 0)
      expect(starts.map(key => [key.time, key.leaveTangent])).toEqual([
        [0, 5],
        [2, -5],
        [4, 5],
        [6, -5],
      ])
    })

    it('an edge is a cubic key, and a linear key before a cubic one goes as the cubic it is', async () => {
      const made = ensureTrack(
        { ...emptySequence('cinematic', 'level'), end: 4 * SECOND },
        box,
        { property: 'transform' },
        ids,
      )
      let inner = setKeys(made.sequence, made.trackId, 0, [0, 0, 0], 'linear')
      inner = setKeys(inner, made.trackId, 2 * SECOND, [10, 0, 0], 'cubic')
      inner = setKeys(inner, made.trackId, 4 * SECOND, [0, 0, 0], 'cubic')
      const keys = await cutOf(inner, 1)
      expect(keys.map(key => key.interpolation)).toEqual(['cubic', 'cubic'])
      // The first key leaves at its chord, 5 a second, as the engine settles a linear key.
      expect(keys[0]?.leaveTangent).toBeCloseTo(5)
      expect(keys[1]?.time).toBe(1)
    })

    it('the last key before a held stretch keeps its kind, its tangent flat toward the edge', async () => {
      const keys = await cutOf(walk(), 4)
      expect(keys.map(key => [key.time, key.interpolation])).toEqual([
        [0, 'cubic'],
        [2, 'cubic'],
        [4, 'cubic'],
      ])
      // The authored segment keeps its chord; the stretch past the last key is flat.
      expect(keys[0]?.leaveTangent).toBeCloseTo(5)
      expect(keys[1]?.leaveTangent).toBe(0)
      expect(keys[2]?.value).toBe(10)
    })

    /** `walk()` with x keyed as given, the other channels left. */
    const keyedX = (keys: SequenceKey[], change: Partial<SequenceChannel> = {}): Sequence => {
      const bare = walk()
      return {
        ...bare,
        bindings: bare.bindings.map(binding => ({
          ...binding,
          tracks: binding.tracks.map(track =>
            track.property === 'transform'
              ? {
                  ...track,
                  channels: track.channels.map((channel, at) =>
                    at === 0 ? { ...channel, ...change, keys } : channel,
                  ),
                }
              : track,
          ),
        })),
      }
    }

    it('a segment played linear has the chord at both ends, whatever the next key holds', async () => {
      const keys = await cutOf(
        keyedX([
          { ...newKey(0, 0, 'linear') },
          { ...newKey(2 * SECOND, 10, 'constant'), arrive: 99, leave: 99 },
        ]),
        3,
      )
      expect(keys[0]?.leaveTangent).toBeCloseTo(5)
      expect(keys[1]?.arriveTangent).toBeCloseTo(5)
    })

    it('an edge inside a constant segment holds', async () => {
      const keys = await cutOf(
        keyedX([newKey(0, 0, 'constant'), newKey(2 * SECOND, 10, 'cubic')]),
        1,
        0.5,
      )
      // The first sent key is the head edge, at 0.5 s into the held segment.
      expect(keys[0]).toMatchObject({ interpolation: 'constant', value: 0 })
    })

    it('an edge inside a weighted segment is the exact piece of its curve', async () => {
      const weighted: SequenceKey[] = [
        {
          ...newKey(0, 0, 'cubic'),
          tangentMode: 'user',
          leave: 2,
          arrive: 2,
          weightMode: 'leave',
          leaveWeight: 1.5,
        },
        { ...newKey(2 * SECOND, 10, 'cubic'), tangentMode: 'user', arrive: 0.5, leave: 0.5 },
      ]
      const sent = await cutOf(keyedX(weighted), 1)
      // Read back as the editor reads a channel: the cut curve is the segment's own.
      const read = sent.map((key): SequenceKey => ({
        time: Math.round(key.time * SECOND),
        value: key.value,
        interpolation: key.interpolation ?? 'cubic',
        tangentMode: key.tangentMode ?? 'user',
        arrive: key.arriveTangent ?? 0,
        leave: key.leaveTangent ?? 0,
        ...(key.weightMode ? { weightMode: key.weightMode } : {}),
        ...(key.arriveWeight === undefined ? {} : { arriveWeight: key.arriveWeight }),
        ...(key.leaveWeight === undefined ? {} : { leaveWeight: key.leaveWeight }),
      }))
      for (const at of [0.25, 0.5, 0.75])
        expect(valueAt(read, at * SECOND)).toBeCloseTo(valueAt(weighted, at * SECOND) ?? 0, 4)
    })

    const userKey = (time: number, value: number, slope: number): SequenceKey => ({
      ...newKey(time, value, 'cubic'),
      tangentMode: 'user',
      arrive: slope,
      leave: slope,
    })

    it('an edge in a plain cubic segment takes the segment’s exact slope', async () => {
      const keys = [userKey(0, 0, 2), userKey(2 * SECOND, 10, 0.5)]
      const sent = await cutOf(keyedX(keys), 1)
      expect(sent.at(-1)?.arriveTangent).toBeCloseTo(readAt(keys, SECOND)?.slope ?? 0, 6)
    })

    it('a section across a lap join has exact edges either side of it', async () => {
      const keys = [userKey(0, 0, 2), userKey(2 * SECOND, 10, 0.5)]
      const sent = await cutOf(keyedX(keys, { postInfinity: cycle }), 2, 1)
      // Own 1 s to 3 s: the head edge sits in the first lap, the tail edge in the second.
      expect(sent[0]?.leaveTangent).toBeCloseTo(readAt(keys, SECOND)?.slope ?? 0, 6)
      expect(sent.at(-1)?.arriveTangent).toBeCloseTo(readAt(keys, SECOND)?.slope ?? 0, 6)
      expect(sent.map(key => key.time)).toEqual([0, 1, 1, 2])
    })

    it('builds only the laps a section far into a cycle reaches', async () => {
      const keys = await cutOf(
        keyedX([newKey(0, 0, 'linear'), newKey(2 * SECOND, 10, 'linear')], {
          postInfinity: 'cycle',
        }),
        2,
        100,
      )
      expect(keys.length).toBeLessThanOrEqual(5)
      expect(keys[0]?.time).toBe(0)
      expect(keys.at(-1)?.time).toBe(2)
    })

    it('a lap run backwards keeps the weights the original key’s kind decided', async () => {
      const linearEnd: SequenceKey = {
        ...newKey(2 * SECOND, 10, 'linear'),
        weightMode: 'arrive',
        arriveWeight: 3,
      }
      const keys = await cutOf(
        keyedX([{ ...newKey(0, 0, 'cubic'), tangentMode: 'user' }, linearEnd], {
          postInfinity: oscillate,
        }),
        4,
      )
      expect(keys.some(key => key.arriveWeight === 3 || key.leaveWeight === 3)).toBe(false)
    })
  })

  it('plays nothing of a nested section the outer one cuts to nothing', async () => {
    const middle = putSub(
      { ...emptySequence('cinematic', 'level'), end: 10 * SECOND },
      {
        id: 'inner',
        path: 'Sequences/Shot.seq.json',
        start: 3 * SECOND,
        duration: SECOND,
        offset: 0,
      },
    )
    const outer = putSub(
      { ...emptySequence('cinematic', 'level'), end: 10 * SECOND },
      { id: 'mid', path: 'Sequences/Mid.seq.json', start: 0, duration: 2 * SECOND, offset: 0 },
    )
    const spec = await specOf(
      composeSequence(outer, path =>
        path === 'Sequences/Mid.seq.json'
          ? middle
          : path === 'Sequences/Shot.seq.json'
            ? walk()
            : null,
      ),
      host(),
    )
    expect(kinds(spec.tracks)).not.toContain('transform')
  })
})

describe('a field track: any engine setting of the actor, on the object that holds it', () => {
  const lamp = createActor('light', { name: 'Lamp' })
  const lens = createActor('camera', { name: 'Lens' })
  // `as`: stand-ins for the engine's light and lens, which a spec only holds.
  const light = { isLight: true, intensity: 1, color: colourOf(1, 1, 1), castShadow: false }
  const eyeOf = { fov: 50 }
  const host2 = (change: Partial<Host> = {}) =>
    host({
      bound: id =>
        id === lamp.id
          ? { actor: lamp, object: light as unknown as Object3D }
          : id === lens.id
            ? { actor: lens, object: object }
            : id === box.id
              ? { actor: box, object }
              : null,
      camera: id => (id === lens.id ? (eyeOf as unknown as Camera) : null),
      ...change,
    })
  const base = (): Sequence => ({ ...emptySequence('cinematic', 'level'), end: SECOND })
  /** `sequence` with `kind`'s track on `actor` keyed at 0 and at the end. */
  const keyed = (
    sequence: Sequence,
    actor: { id: string; name: string },
    kind: TrackKind,
    from: (number | undefined)[],
    to: (number | undefined)[],
  ) => {
    const made = ensureTrack(sequence, actor, kind, ids)
    return setKeys(setKeys(made.sequence, made.trackId, 0, from), made.trackId, SECOND, to)
  }
  /** Each engine track the spec makes, by kind, with what it writes. */
  const played = async (sequence: Sequence, change?: Partial<Host>) =>
    (
      await specOf(
        composeSequence(sequence, () => null),
        host2(change),
      )
    ).tracks

  it('plays a light’s intensity, a material’s colour and a lens as the engine’s own tracks', async () => {
    let sequence = keyed(base(), lamp, LIGHT_INTENSITY, [2], [8])
    sequence = keyed(sequence, box, MATERIAL_COLOR, [1, 0, 0], [0, 0, 1])
    sequence = keyed(sequence, lens, CAMERA_FOV, [50], [20])
    const tracks = await played(sequence)
    expect(kinds(tracks)).toEqual(['number', 'color', 'number'])
    const [strength, tint, zoom] = tracks
    if (strength?.kind !== 'number' || tint?.kind !== 'color' || zoom?.kind !== 'number')
      throw new Error('a number, a colour and a number track')
    expect(strength.channel.keys.map(key => key.value)).toEqual([2, 8])
    expect(tint.channels.b?.keys.map(key => key.value)).toEqual([0, 1])
    expect(zoom.channel.keys.map(key => key.value)).toEqual([50, 20])
    // Each writes the engine object's own field.
    Reflect.set(strength.target, strength.property, 5)
    expect(light.intensity).toBe(5)
    Reflect.set(zoom.target, zoom.property, 30)
    expect(eyeOf.fov).toBe(30)
    const material = Reflect.get(object, 'material')
    Reflect.get(Reflect.get(tint.target, 'color'), 'setRGB')(0, 0, 1)
    expect(material.color).toMatchObject({ r: 0, g: 0, b: 1 })
  })

  // Seen in review: a mesh dressed in its material file after the sequence was made played its
  // colour on the material it wore before, never drawn again.
  it('writes the material its mesh wears as the engine writes, one put on since included', async () => {
    const shine: TrackKind = {
      property: 'field',
      target: 'material',
      field: 'roughness',
      type: 'number',
    }
    const mesh: { isMesh: boolean; material: object } = {
      isMesh: true,
      material: { color: colourOf(1, 1, 1), roughness: 1 },
    }
    let sequence = keyed(base(), box, MATERIAL_COLOR, [1, 0, 0], [0, 0, 1])
    sequence = keyed(sequence, box, shine, [1], [0])
    const [tint, rough] = await played(sequence, {
      // `as`: a stand-in for a mesh, whose material a file puts on it later.
      bound: () => ({ actor: box, object: mesh as unknown as Object3D }),
    })
    if (tint?.kind !== 'color' || rough?.kind !== 'number')
      throw new Error('a colour and a number track')
    const first = mesh.material
    const landed = { color: colourOf(1, 1, 1), roughness: 1 }
    mesh.material = landed
    Reflect.get(Reflect.get(tint.target, 'color'), 'setRGB')(0, 0, 1)
    Reflect.set(rough.target, rough.property, 0.25)
    expect(landed).toMatchObject({ color: { r: 0, g: 0, b: 1 }, roughness: 0.25 })
    expect(first).toMatchObject({ color: { r: 1, g: 1, b: 1 }, roughness: 1 })
    // One that holds neither takes nothing, and the frame goes on.
    const bare = {}
    mesh.material = bare
    Reflect.get(Reflect.get(tint.target, 'color'), 'setRGB')(1, 0, 0)
    Reflect.set(rough.target, rough.property, 0.5)
    expect(bare).toEqual({})
  })

  it('holds a bool field from key to key, as the engine’s bool track', async () => {
    const shadow: TrackKind = {
      property: 'field',
      target: 'light',
      field: 'castShadow',
      type: 'bool',
    }
    const tracks = await played(keyed(base(), lamp, shadow, [1], [0]))
    const [cast] = tracks
    if (cast?.kind !== 'bool') throw new Error('a bool track')
    expect(cast.channel.keys.map(key => key.value)).toEqual([true, false])
    Reflect.set(cast.target, cast.property, true)
    expect(light.castShadow).toBe(true)
  })

  // The reference Sequence editor's Enum track: one option of a list, held from key to key.
  it('holds an option of a list from key to key, as the engine’s enum track, by the track’s list', async () => {
    const mobility: TrackKind = {
      property: 'field',
      target: 'light',
      field: 'mobility',
      type: 'enum',
      options: ['static', 'stationary', 'movable'],
    }
    const held = { ...light, mobility: 'stationary' }
    const keys = keyed(base(), lamp, mobility, [0], [2])
    // A rank past the track's list — a hand-written file's — keys nothing; the others play.
    const stray = setKeys(keys, keys.bindings[0]?.tracks[0]?.id ?? '', SECOND / 2, [7])
    const [track] = await played(stray, {
      // `as`: a stand-in for the engine's light, which a spec only holds.
      bound: () => ({ actor: lamp, object: held as unknown as Object3D }),
    })
    if (track?.kind !== 'enum') throw new Error('an enum track')
    expect(track.values).toEqual(['static', 'stationary', 'movable'])
    expect(track.channel.keys.map(key => [key.time, key.value])).toEqual([
      [0, 'static'],
      [1, 'movable'],
    ])
    Reflect.set(track.target, track.property, 'movable')
    expect(held.mobility).toBe('movable')
  })

  // An option the engine no longer lists (`droppedOptions`): its check refuses it at each write.
  it('hands the engine an option it refused no more: the key holding it sets nothing', async () => {
    const mobility: TrackKind = {
      property: 'field',
      target: 'light',
      field: 'mobility',
      type: 'enum',
      options: ['static', 'gone', 'movable'],
    }
    const asked: string[] = []
    let held = 'stationary'
    const checked = {
      ...light,
      get mobility() {
        return held
      },
      set mobility(next: string) {
        asked.push(next)
        if (!['static', 'stationary', 'movable'].includes(next))
          throw new TypeError(`mobility takes no ${next}`)
        held = next
      },
    }
    const [track] = await played(keyed(base(), lamp, mobility, [1], [2]), {
      // `as`: a stand-in for the engine's light, which a spec only holds.
      bound: () => ({ actor: lamp, object: checked as unknown as Object3D }),
    })
    if (track?.kind !== 'enum') throw new Error('an enum track')
    // Each frame of its key writes it again: refused once, never asked again.
    for (let frame = 0; frame < 3; frame++) Reflect.set(track.target, track.property, 'gone')
    expect(held).toBe('stationary')
    Reflect.set(track.target, track.property, 'movable')
    expect(held).toBe('movable')
    expect(asked).toEqual(['gone', 'movable'])
  })

  it('leaves out an enum its object leaves unset, as any field it does not hold', async () => {
    const physics: TrackKind = {
      property: 'field',
      target: 'material',
      field: 'physics',
      type: 'enum',
      options: ['wood', 'metal'],
    }
    expect(kinds(await played(keyed(base(), box, physics, [0], [1])))).toEqual([])
  })

  it('leaves out a field its object no longer holds, or holds as another type; the others play', async () => {
    const gone: TrackKind = { property: 'field', target: 'light', field: 'radius', type: 'number' }
    const changed: TrackKind = {
      property: 'field',
      target: 'light',
      field: 'castShadow',
      type: 'number',
    }
    let sequence = keyed(base(), lamp, gone, [1], [2])
    sequence = keyed(sequence, lamp, changed, [0], [1])
    sequence = keyed(sequence, lamp, LIGHT_INTENSITY, [1], [2])
    expect(kinds(await played(sequence))).toEqual(['number'])
  })

  it('writes a whole number rounded, and keeps the last value the engine took where it refuses one', async () => {
    let cascades = 2
    const refusing = {
      isLight: true,
      get shadowCascades() {
        return cascades
      },
      set shadowCascades(value: number) {
        // As an engine rule does, past its bound.
        if (value > 4) throw new TypeError('shadowCascades must be 4 at most')
        cascades = value
      },
    }
    const whole: TrackKind = {
      property: 'field',
      target: 'light',
      field: 'shadowCascades',
      type: 'integer',
    }
    const [track] = await played(keyed(base(), lamp, whole, [2], [6]), {
      // `as`: a stand-in for the engine's light, which a spec only holds.
      bound: () => ({ actor: lamp, object: refusing as unknown as Object3D }),
    })
    if (track?.kind !== 'number') throw new Error('a number track')
    Reflect.set(track.target, track.property, 3.4)
    expect(cascades).toBe(3)
    Reflect.set(track.target, track.property, 5.2)
    expect(cascades).toBe(3)
  })
})

describe('a section cut by the window of a sub-sequence', () => {
  /** A model's section of `fadeIn` and `fadeOut` seconds, in a shot played from `offset` for `length`. */
  async function cutSection(fadeIn: number, fadeOut: number, offset: number, length: number) {
    const hero = createActor('model', { name: 'Hero' })
    const made = ensureAnimTrack(
      { ...emptySequence('cinematic', 'level'), end: 4 * SECOND },
      hero,
      ids,
    )
    const inner = putSection(made.sequence, made.trackId, made.laneId, {
      id: 's',
      clip: 'Walk',
      start: 0,
      duration: 4 * SECOND,
      offset: 0,
      playRate: 1,
      loop: false,
      fadeIn: fadeIn * SECOND,
      fadeOut: fadeOut * SECOND,
    })
    const master = putSub(
      { ...emptySequence('cinematic', 'level'), end: 10 * SECOND },
      {
        id: 'sub',
        path: 'Sequences/Shot.seq.json',
        start: 0,
        duration: length * SECOND,
        offset: offset * SECOND,
      },
    )
    const clip = { name: 'Walk', duration: 4, tracks: [] }
    const spec = await specOf(
      composeSequence(master, path => (path === 'Sequences/Shot.seq.json' ? inner : null)),
      host({
        bound: () => ({ actor: hero, object }),
        model: () => ({
          // `as`: the mixer is only handed to the track, which the spec never calls.
          mixer: {} as never,
          // `as`: the clip is only handed to the track, which the spec never plays.
          clip: async () => clip as never,
        }),
      }),
    )
    const track = spec.tracks.find(one => one.kind === 'animation')
    if (track?.kind !== 'animation') throw new Error('an animation track')
    const section = track.sections[0]
    if (!section) throw new Error('a section')
    return section
  }

  it('weighs, at the cut edge, what the uncut section weighs there', async () => {
    // Cut 1 s into a 2 s ease in: the uncut section weighs 0.5 there, and rises to 1 from it.
    const section = await cutSection(2, 0, 1, 3)
    expect(section.easeIn).toBe(0)
    expect(section.weight?.keys.map(key => [key.time, key.value])).toEqual([
      [0, 0.5],
      [1, 1],
      [3, 1],
    ])
  })

  it('bakes the part of an ease out that the window leaves, and drops one already over', async () => {
    // A 1 s ease in cut 0.4 s in, a 1 s ease out cut 0.5 s before its end.
    const cut = await cutSection(1, 1, 0.4, 3.1)
    expect(cut.easeIn).toBe(0)
    expect(cut.easeOut).toBe(0)
    expect(cut.weight?.keys.map(key => [key.time, key.value])).toEqual([
      [0, 0.4],
      [0.6, 1],
      [2.6, 1],
      [3.1, 0.5],
    ])
    // Cut 1.5 s in, its ease in is over: nothing to ease again, no weight to bake.
    const over = await cutSection(1, 0, 1.5, 2)
    expect(over.easeIn).toBe(0)
    expect(over.weight).toBeUndefined()
  })

  it('leaves a section the window does not cut as it is', async () => {
    const whole = await cutSection(1, 1, 0, 4)
    expect(whole.easeIn).toBe(1)
    expect(whole.easeOut).toBe(1)
    expect(whole.weight).toBeUndefined()
  })
})
