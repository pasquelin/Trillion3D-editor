import { describe, expect, it } from 'vitest'
import { STUDIO_METADATA_KEY } from '@shared/domain/studioMetadata'
import { isRecord } from '@shared/guards'
import { SECOND } from '@shared/domain/time'
import { createActor } from './factory'
import { emptySequence, type Sequence } from './sequence'
import {
  addCut,
  bindActors,
  ensureAnimTrack,
  ensureTrack,
  putAudio,
  putEvent,
  putSection,
  putSub,
  setKeys,
  spawnActors,
} from './sequenceEdits'
import { newKey } from '@/runtime/sequenceCurve'
import { sequenceFromOtio, sequenceOf, sequenceToOtio } from './sequenceOtio'
import written from './sequenceOtio.rich.otio?raw'

let serial = 0
const ids = () => `id${++serial}`

function sample(): Sequence {
  const bound = bindActors(emptySequence('cinematic', 'level-1'), [{ id: 'cam', name: 'Cam' }], ids)
  const trackId = bound.bindings[0]?.tracks[0]?.id ?? ''
  const keyed = setKeys(bound, trackId, SECOND, [1, 2, 3, 0, 90, 0, 1, 1, 1])
  const cut = addCut(keyed, { id: 'cut1', cameraId: 'cam', start: SECOND, duration: 2 * SECOND })
  return putEvent(cut, { id: 'ev1', at: 2 * SECOND, name: 'OpenDoor', payload: { door: 'Gate' } })
}

const write = (sequence: Sequence) =>
  sequenceToOtio(sequence, { name: 'Intro', cameraName: () => 'Cam' })

describe('a Level Sequence as OpenTimelineIO', () => {
  it('reads back what it wrote', () => {
    const sequence = sample()
    expect(sequenceFromOtio(JSON.parse(JSON.stringify(write(sequence))))).toEqual(sequence)
  })

  it('writes the cuts as clips of a Video track, a gap before each, the events as markers', () => {
    const otio = write(sample())
    const track = otio.tracks.children[0]
    expect(track?.kind).toBe('Video')
    expect(track?.children.map(item => item.OTIO_SCHEMA)).toEqual(['Gap.1', 'Clip.1'])
    expect(track?.children[1]?.source_range.duration).toMatchObject({ rate: 25, value: 50 })
    expect(otio.tracks.markers).toHaveLength(1)
  })

  it('takes the cut as the standard holds it: a clip trimmed elsewhere comes back trimmed', () => {
    const otio = JSON.parse(JSON.stringify(write(sample())))
    otio.tracks.children[0].children[1].source_range.duration.value = 25
    expect(sequenceFromOtio(otio).cuts[0]?.duration).toBe(SECOND)
  })

  it('writes overlapping sounds on Audio tracks of their own, and reads them back', () => {
    const sound = { path: 'Audio/Theme.mp3', duration: 2 * SECOND, offset: SECOND, volume: 0.5 }
    const sequence = putAudio(putAudio(sample(), { ...sound, id: 'a', start: 0 }), {
      ...sound,
      id: 'b',
      start: SECOND,
    })
    const otio = write(sequence)
    const audio = otio.tracks.children.filter(track => track.kind === 'Audio')
    expect(audio).toHaveLength(2)
    expect(sequenceFromOtio(JSON.parse(JSON.stringify(otio))).audio).toEqual(sequence.audio)
  })

  it('carries a sound’s class in the studio metadata, and reads it back', () => {
    const sound = { path: 'Audio/Theme.mp3', duration: SECOND, offset: 0, volume: 1 }
    const sequence = putAudio(sample(), { ...sound, id: 'a', start: 0, group: 'music' })
    const back = sequenceFromOtio(JSON.parse(JSON.stringify(write(sequence))))
    expect(back.audio[0]?.group).toBe('music')
  })

  it('nests a sub-sequence as a Stack among gaps, naming its file, and reads it back', () => {
    const sequence = putSub(sample(), {
      id: 'shot',
      path: 'Video/Shot1.otio',
      start: SECOND,
      duration: 2 * SECOND,
      offset: SECOND,
    })
    const otio = write(sequence)
    const subs = otio.tracks.children[0]
    expect(subs?.children.map(item => item.OTIO_SCHEMA)).toEqual(['Gap.1', 'Stack.1'])
    expect(JSON.stringify(subs)).toContain('"target_url":"Video/Shot1.otio"')
    expect(sequenceFromOtio(JSON.parse(JSON.stringify(otio))).subs).toEqual(sequence.subs)
  })

  it('writes every part of a sequence as it always has: the files on disk are read back', () => {
    let serial = 0
    const fresh = () => `id${++serial}`
    const hero = { ...createActor('model', { name: 'Hero' }), id: 'hero' }
    const lamp = { ...createActor('light', { name: 'Lamp' }), id: 'lamp' }
    const base = { ...emptySequence('cinematic', 'level-1'), fps: 30, end: 8 * SECOND, loop: true }
    let sequence = bindActors(base, [{ id: 'cam', name: 'Cam' }], fresh)
    const camera = sequence.bindings[0]?.tracks[0]?.id ?? ''
    // Off the frame grid, so the rational times written are fractions of a frame.
    sequence = setKeys(sequence, camera, 333_333, [1, 2, 3, 0, 90, 0, 1, 1, 1])
    sequence = setKeys(sequence, camera, 2 * SECOND, [4, 5, 6, 10, 20, 30, 2, 2, 2], 'linear')
    const light = ensureTrack(sequence, lamp, 'lightColor', fresh)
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
    sequence = addCut(sequence, { id: 'c2', cameraId: 'cam', start: 3 * SECOND, duration: SECOND })
    const sound = { path: 'Audio/Theme.mp3', duration: 2 * SECOND, offset: 333_333, volume: 0.5 }
    sequence = putAudio(sequence, { ...sound, id: 'a', start: 0, group: 'music' })
    sequence = putAudio(sequence, { ...sound, id: 'b', start: SECOND })
    const shot = { path: 'Video/Shot1.otio', start: SECOND, duration: 2 * SECOND, offset: 111_111 }
    sequence = putSub(sequence, { ...shot, id: 'shot' })
    sequence = putSub(sequence, {
      ...shot,
      id: 'shot2',
      path: 'Video/Shot2.otio',
      start: 2 * SECOND,
      duration: SECOND,
      offset: 0,
    })
    sequence = putEvent(sequence, {
      id: 'e1',
      at: 2 * SECOND,
      name: 'OpenDoor',
      payload: { door: 'Gate' },
    })
    sequence = putEvent(sequence, { id: 'e2', at: 333_333, name: 'Start' })

    const otio = sequenceToOtio(sequence, { name: 'Intro', cameraName: id => `<${id}>` })
    expect(`${JSON.stringify(otio, null, 2)}\n`).toBe(written)
    expect(sequenceFromOtio(JSON.parse(written))).toEqual(sequence)
  })

  it('refuses a timeline that is not a Level Sequence, and reads the held value as itself', () => {
    const montage = { ...write(sample()), metadata: {} }
    expect(() => sequenceFromOtio(montage)).toThrow(/not a Level Sequence/)
    const held = sample()
    expect(sequenceOf(held)).toEqual(held)
  })
})

describe('a sequence read from a file', () => {
  it('has its tangents settled, as the editor settles them: it draws as it plays', () => {
    const lamp = { ...createActor('light', { name: 'Lamp' }), id: 'lamp' }
    const made = ensureTrack(
      emptySequence('cinematic', 'level-1'),
      lamp,
      'lightIntensity',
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

describe('the engine’s own fields in a file', () => {
  it('never override what the file’s core says of an event', () => {
    const file: unknown = JSON.parse(
      JSON.stringify(
        sequenceToOtio(
          putEvent(emptySequence('custom', 'a'), { id: 'e', at: SECOND, name: 'Door' }),
          {
            name: 'Gate',
            cameraName: id => id,
          },
        ),
      ),
    )
    if (!isRecord(file) || !isRecord(file.tracks) || !Array.isArray(file.tracks.markers))
      throw new Error('an OTIO timeline with markers')
    const marker: unknown = file.tracks.markers[0]
    if (!isRecord(marker) || !isRecord(marker.metadata)) throw new Error('a marker')
    const studio = marker.metadata[STUDIO_METADATA_KEY]
    if (!isRecord(studio)) throw new Error('studio metadata')
    studio.engine = { at: 5 * SECOND, name: 'Hijack', until: 7 * SECOND }

    const read = sequenceOf(file)

    expect(read.events[0]).toMatchObject({ at: SECOND, name: 'Door', until: 7 * SECOND })
  })
})
