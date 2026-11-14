import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { newKey } from '@/runtime/sequenceCurve'
import { createActor, isCameraRig, rigCamera } from './factory'
import { emptySequence, LIGHT_COLOR, LIGHT_INTENSITY, Sequence, type TrackKind } from './sequence'
import {
  addCut,
  aimCamera,
  bindActors,
  carryActors,
  ensureAnimTrack,
  ensureTrack,
  markPlayer,
  putAudio,
  putEvent,
  putSection,
  putSub,
  setKeys,
  spawnActors,
} from './sequenceEdits'
import { legacyPlaybackOf, sequenceOf } from './sequenceFile'

/** A sequence holding every part a file carries: keys, sections, a spawnable, cuts, sounds, subs. */
function everyPart(): Sequence {
  let serial = 0
  const fresh = () => `id${++serial}`
  const hero = { ...createActor('model', { name: 'Hero' }), id: 'hero' }
  const lamp = { ...createActor('light', { name: 'Lamp' }), id: 'lamp' }
  const base = { ...emptySequence('cinematic', 'level-1'), fps: 30, end: 8 * SECOND }
  let sequence = bindActors(base, [{ id: 'cam', name: 'Cam' }], fresh)
  const camera = sequence.bindings[0]?.tracks[0]?.id ?? ''
  sequence = setKeys(sequence, camera, 333_333, [1, 2, 3, 0, 90, 0, 1, 1, 1])
  sequence = setKeys(sequence, camera, 2 * SECOND, [4, 5, 6, 10, 20, 30, 2, 2, 2], 'linear')
  const light = ensureTrack(sequence, lamp, LIGHT_COLOR, fresh)
  sequence = setKeys(light.sequence, light.trackId, SECOND, [1, 0.5, 0.25])
  const anim = ensureAnimTrack(sequence, hero, fresh)
  const section = { offset: 0, playRate: 1, loop: false, fadeIn: 0, fadeOut: 0 }
  sequence = putSection(anim.sequence, anim.trackId, anim.laneId, {
    ...section,
    id: 'walk',
    clip: 'Animations/Walk.glb',
    start: 142_857,
    duration: 2 * SECOND,
    offset: SECOND / 4,
    playRate: 1.5,
    loop: true,
    fadeIn: SECOND / 10,
    reverse: true,
  })
  sequence = putSection(sequence, anim.trackId, anim.laneId, {
    ...section,
    id: 'idle',
    clip: 'Idle',
    start: SECOND,
    duration: SECOND,
    fadeOut: SECOND / 5,
  })
  sequence = spawnActors(sequence, [hero])
  sequence = addCut(sequence, { id: 'c1', cameraId: 'cam', start: 333_333 })
  sequence = addCut(sequence, {
    id: 'c2',
    cameraId: 'cam',
    start: 3 * SECOND,
    duration: SECOND,
    easeIn: SECOND / 4,
    easeOut: SECOND / 2,
    blend: 'linear',
  })
  const sound = { path: 'Audio/Theme.mp3', duration: 2 * SECOND, offset: 333_333, volume: 0.5 }
  sequence = putAudio(sequence, { ...sound, id: 'a', start: 0, group: 'music', loop: true })
  sequence = putAudio(sequence, { ...sound, id: 'b', start: SECOND, easeIn: SECOND / 2 })
  const shot = {
    path: 'Sequences/Shot1.seq.json',
    start: SECOND,
    duration: 2 * SECOND,
    offset: 111_111,
  }
  sequence = putSub(sequence, { ...shot, id: 'shot' })
  sequence = putEvent(sequence, {
    id: 'e1',
    at: 2 * SECOND,
    name: 'Door',
    payload: { door: 'Gate' },
  })
  return putEvent(sequence, {
    id: 'e2',
    at: 333_333,
    name: 'Hum',
    until: 2 * SECOND,
    fireBackwards: false,
  })
}

describe('a Level Sequence in its .seq.json', () => {
  it('reads back what it wrote, the file being the schema’s own JSON', () => {
    const sequence = everyPart()
    // As the file is written (`writeJson`) and read again.
    const file: unknown = JSON.parse(`${JSON.stringify(sequence, null, 2)}\n`)

    expect(file).toMatchObject({ format: 'trillion3d.levelSequence', version: 2 })
    expect(Sequence.parse(file)).toEqual(file)
    expect(sequenceOf(file)).toEqual(sequence)
    expect(sequenceOf(file).cuts.find(cut => cut.id === 'c2')).toMatchObject({
      easeIn: SECOND / 4,
      easeOut: SECOND / 2,
      blend: 'linear',
    })
  })

  // Written before a cut could blend: its cuts read as the hard cuts they were, nothing added.
  it('reads a cut written without eases as the hard cut it was', () => {
    const file: unknown = JSON.parse(JSON.stringify(everyPart()))
    const [cut] = sequenceOf(file).cuts
    expect(cut).toEqual({
      id: 'c1',
      cameraId: 'cam',
      start: 333_333,
      duration: 3 * SECOND - 333_333,
    })
  })

  it('reads a file of version 1 without the playback a Sequence Player holds since', () => {
    const film = everyPart()
    const old = {
      ...JSON.parse(JSON.stringify(film)),
      version: 1,
      loop: true,
      playRate: 2,
      pauseAtEnd: true,
      playOnStart: true,
    }
    expect(legacyPlaybackOf(old)).toEqual({
      loop: true,
      playRate: 2,
      pauseAtEnd: true,
      playOnStart: true,
    })
    expect(legacyPlaybackOf(film)).toBeNull()
    expect(sequenceOf(old)).toEqual(film)
    // A file of version 1 written before a rate or a hold: read with the defaults it had then.
    const bare = { ...old, loop: false, playRate: undefined, pauseAtEnd: undefined }
    expect(legacyPlaybackOf(bare)).toMatchObject({ playRate: 1, pauseAtEnd: false })
  })

  // Written before any engine setting was keyable: its tracks named what they drove, a file the
  // schema of field tracks refused whole.
  it('reads the light, material and lens tracks of an older file as the field tracks they were', () => {
    const film = everyPart()
    const named = { lightIntensity: 1, lightColor: 3, materialColor: 3, fov: 1 }
    const tracks = Object.entries(named).map(([property, channels]) => ({
      id: property,
      property,
      channels: Array.from({ length: channels }, () => ({ keys: [newKey(SECOND, 0.5, 'linear')] })),
    }))
    const old = JSON.parse(JSON.stringify({ ...film, bindings: [{ ...film.bindings[0], tracks }] }))

    const read = sequenceOf(old).bindings[0]?.tracks ?? []

    expect(
      read.map(track => (track.property === 'field' ? [track.target, track.field] : [])),
    ).toEqual([
      ['light', 'intensity'],
      ['light', 'color'],
      ['material', 'color'],
      ['camera', 'fov'],
    ])
    expect(read.map(track => track.channels.map(channel => channel.keys[0]?.value))).toEqual(
      tracks.map(track => track.channels.map(() => 0.5)),
    )
  })

  it('keeps a binding marked as the player’s', () => {
    const film = everyPart()
    const marked = markPlayer(film, [film.bindings[0]?.id ?? ''], true)
    const read = sequenceOf(JSON.parse(JSON.stringify(marked)))
    expect(read.bindings[0]?.player).toBe(true)
    // The hero spawned by the sequence, made the player's, stays carried: the preview's stand-in.
    const hero = film.bindings.find(binding => binding.spawn)
    expect(
      markPlayer(film, [hero?.id ?? ''], true).bindings.find(one => one.id === hero?.id),
    ).toEqual({ ...hero, player: true })
    expect(markPlayer(marked, [film.bindings[0]?.id ?? ''], false).bindings[0]).toEqual(
      film.bindings[0],
    )
  })

  // A key holds a rank: the list it ranks in goes with the track, whatever the engine lists later.
  it('keeps an enum track’s options, and refuses one without them or another track with some', () => {
    const lamp = { ...createActor('light', { name: 'Lamp' }), id: 'lamp' }
    const options = ['static', 'stationary', 'movable']
    const mobility: TrackKind = {
      property: 'field',
      target: 'light',
      field: 'mobility',
      type: 'enum',
      options,
    }
    const made = ensureTrack(emptySequence('cinematic', 'level-1'), lamp, mobility, () => 'id')
    const keyed = setKeys(made.sequence, made.trackId, SECOND, [2])
    const read = sequenceOf(JSON.parse(JSON.stringify(keyed)))
    expect(read.bindings[0]?.tracks[0]).toMatchObject({ options })
    expect(read.bindings[0]?.tracks[0]?.channels[0]?.keys[0]?.interpolation).toBe('constant')
    const track = (change: object) => ({
      ...keyed,
      bindings: [
        {
          id: 'b',
          actorId: 'lamp',
          name: 'Lamp',
          tracks: [{ ...keyed.bindings[0]?.tracks[0], ...change }],
        },
      ],
    })
    expect(() => sequenceOf(track({ options: undefined }))).toThrow(/options/)
    expect(() => sequenceOf(track({ type: 'number' }))).toThrow(/options/)
  })

  it('keeps where a camera looks and what it follows, and reads an older binding without either', () => {
    const film = everyPart()
    const [camera, , hero] = film.bindings.map(binding => binding.id)
    const aimed = aimCamera(film, camera ?? '', {
      lookAt: { bindingId: hero ?? '', offset: [0, 1.6, 0], speed: 3 },
      follow: { bindingId: hero ?? '', offset: [0, 2, 6] },
    })
    const read = sequenceOf(JSON.parse(JSON.stringify(aimed)))
    expect(read).toEqual(aimed)
    expect(read.bindings[0]).toMatchObject({
      lookAt: { bindingId: hero, offset: [0, 1.6, 0], speed: 3 },
      follow: { bindingId: hero, offset: [0, 2, 6] },
    })
    // Written before a camera could aim: nothing added.
    const older = sequenceOf(JSON.parse(JSON.stringify(film)))
    expect(older.bindings[0]).not.toHaveProperty('lookAt')
    expect(older.bindings[0]).not.toHaveProperty('follow')
  })

  // A sequence's own camera rig carries its own camera: the camera hangs under the rig it carries.
  it('keeps an actor it carries hung under another it carries, and refuses any other parent', () => {
    const rig = createActor('cameraRail')
    if (!isCameraRig(rig)) throw new Error('a camera rail is a camera rig')
    const rail = { ...rig, id: 'rail' }
    const lens = { ...rigCamera(rail), id: 'lens' }
    const hero = { ...createActor('model', { name: 'Hero' }), id: 'hero' }
    const rigged = carryActors(emptySequence('cinematic', null), [rail, lens, hero], () => 'id')
    const bindings = rigged.bindings.map((binding, at) => ({ ...binding, id: `b${at}` }))
    const film = { ...rigged, bindings }
    const read = sequenceOf(JSON.parse(JSON.stringify(film)))
    expect(read.bindings.find(binding => binding.actorId === 'lens')?.spawn?.parentId).toBe('rail')

    const hung = (id: string, parentId: string) => ({
      ...film,
      bindings: film.bindings.map(binding =>
        binding.spawn?.id === id ? { ...binding, spawn: { ...binding.spawn, parentId } } : binding,
      ),
    })
    // An actor of a scene, which the sequence does not own: an edit naming one is refused.
    expect(Sequence.safeParse(hung('lens', 'crate')).error?.message).toMatch(/does not carry/)
    // A Player binding, which the game never builds, neither holds one nor hangs under one.
    expect(() => sequenceOf(markPlayer(hung('hero', 'rail'), ['b2'], true))).toThrow(/Player/)
    expect(() => sequenceOf(markPlayer(film, ['b0'], true))).toThrow(/Player/)
    expect(() => sequenceOf(hung('rail', 'lens'))).toThrow(/loop/)
    expect(() => sequenceOf(hung('lens', 'lens'))).toThrow(/loop/)
  })

  // An earlier editor kept the scene's parent of an actor it carried, and built it at the world's
  // root all the same: the file opens and plays as it did.
  it('opens a file that hangs an actor it carries under one of a scene, hung under nothing', () => {
    const hero = { ...createActor('model', { name: 'Hero' }), id: 'hero', parentId: 'crate' }
    const lamp = { ...createActor('light', { name: 'Lamp' }), id: 'lamp', parentId: 'hero' }
    const film = carryActors(emptySequence('cinematic', 'level-1'), [hero, lamp], () => 'id')
    const bindings = film.bindings.map((binding, at) => ({ ...binding, id: `b${at}` }))

    const read = sequenceOf(JSON.parse(JSON.stringify({ ...film, bindings })))

    const parentOf = (id: string) =>
      read.bindings.find(binding => binding.actorId === id)?.spawn?.parentId
    expect(parentOf('hero')).toBeNull()
    expect(parentOf('lamp')).toBe('hero')
  })

  it('refuses what is no Level Sequence, with the schema’s reason', () => {
    expect(() => sequenceOf({ format: 'trillion3d.particles', version: 1 })).toThrow(/format/)
    const { version: _version, ...unversioned } = emptySequence('custom', null)
    expect(() => sequenceOf(unversioned)).toThrow(/version/)
  })

  it('has its tangents settled, as the editor settles them: it draws as it plays', () => {
    const lamp = { ...createActor('light', { name: 'Lamp' }), id: 'lamp' }
    const made = ensureTrack(
      emptySequence('cinematic', 'level-1'),
      lamp,
      LIGHT_INTENSITY,
      () => 't',
    )
    // Three rising auto keys with the slopes nobody worked out, as a file written elsewhere has.
    const unsettled = {
      ...made.sequence,
      bindings: made.sequence.bindings.map(binding => ({
        ...binding,
        tracks: binding.tracks.map(track => ({
          ...track,
          channels: [{ keys: [0, 1, 3].map((value, at) => newKey(at * SECOND, value, 'cubic')) }],
        })),
      })),
    }
    const read = sequenceOf(JSON.parse(JSON.stringify(unsettled)))
    const keys = read.bindings[0]?.tracks[0]?.channels[0]?.keys
    expect(keys?.[1]?.leave).toBeGreaterThan(0)
  })
})
