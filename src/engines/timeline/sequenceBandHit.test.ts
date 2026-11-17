import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { emptySequence } from '@/model/sequence'
import { createActor } from '@/model/factory'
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
} from '@/model/sequenceEdits'
import { hitSequence, sequenceCursorAt } from './sequenceBandHit'
import { SUBJECT_HEIGHT, sequenceRows } from './sequenceBandRows'
import { RULER_HEIGHT } from './timelineGeometry'

/** A hundred pixels a second, nothing scrolled. */
const viewport = { scale: 100 / SECOND, offset: 0, scrollTop: 0 }

function band(expanded: boolean) {
  const made = ensureTrack(
    emptySequence('custom', 'a'),
    { id: 'box', name: 'Box' },
    { property: 'visible' },
    () => 't',
  )
  const keyed = setKeys(made.sequence, made.trackId, SECOND, [1])
  const cut = addCut(keyed, { id: 'c', cameraId: 'cam', start: SECOND, duration: 2 * SECOND })
  const evented = putEvent(cut, { id: 'e', at: 2 * SECOND, name: 'Go' })
  const clip = { start: SECOND, duration: SECOND, offset: 0 }
  const sounded = putAudio(evented, { ...clip, id: 'snd', path: 'Audio/A.wav', volume: 1 })
  const sequence = putSub(sounded, { ...clip, id: 'shot', path: 'Sequences/Shot.seq.json' })
  const rows = sequenceRows(
    sequence,
    id => (id === 'box' ? 'Box' : null),
    new Set(expanded ? [sequence.bindings[0]?.id ?? ''] : []),
  )
  return { rows, viewport }
}

const rowY = (index: number) => RULER_HEIGHT + index * SUBJECT_HEIGHT + SUBJECT_HEIGHT / 2
/** Where each line stands: cuts, sub-sequences, events, sounds, then the actors. */
const CUTS = 0
const SUBS = 1
const EVENTS = 2
const SOUNDS = 3
const ACTOR = 4

describe('the Sequence editor band under the pointer', () => {
  it('lays the cuts, the sub-sequences, the events, the sounds, then each actor and its tracks', () => {
    const lines = ['cuts', 'clips', 'events', 'clips', 'binding']
    expect(band(false).rows.map(row => row.kind)).toEqual(lines)
    expect(band(true).rows.map(row => row.kind)).toEqual([...lines, 'track'])
  })

  it('scrubs on the ruler, seeks on an empty row', () => {
    expect(hitSequence(band(false), { x: 50, y: 5 })).toEqual({ kind: 'ruler', time: SECOND / 2 })
    expect(hitSequence(band(false), { x: 50, y: rowY(ACTOR) })).toMatchObject({ kind: 'row' })
  })

  it('takes a key by its diamond, a cut by its body or its edge, an event by its flag', () => {
    expect(hitSequence(band(false), { x: 101, y: rowY(ACTOR) })).toMatchObject({
      kind: 'key',
      time: SECOND,
    })
    expect(hitSequence(band(false), { x: 200, y: rowY(CUTS) })).toMatchObject({
      kind: 'cut',
      edge: null,
    })
    expect(hitSequence(band(false), { x: 298, y: rowY(CUTS) })).toMatchObject({
      kind: 'cut',
      edge: 'end',
    })
    expect(hitSequence(band(false), { x: 203, y: rowY(EVENTS) })).toMatchObject({
      kind: 'event',
      eventId: 'e',
    })
    expect(sequenceCursorAt(band(false), { x: 102, y: rowY(CUTS) })).toBe('ew-resize')
  })

  it('takes a sound or a sub-sequence by its body or its edge, on its own lane', () => {
    expect(hitSequence(band(false), { x: 150, y: rowY(SOUNDS) })).toMatchObject({
      kind: 'clip',
      lane: 'audio',
      clipId: 'snd',
      edge: null,
    })
    expect(hitSequence(band(false), { x: 101, y: rowY(SUBS) })).toMatchObject({
      kind: 'clip',
      lane: 'sub',
      clipId: 'shot',
      edge: 'start',
    })
    expect(band(false).rows[SUBS]).toMatchObject({ bars: [{ name: 'Shot' }] })
  })

  it('names an actor that is not in the scene by the name it was bound with', () => {
    const rows = band(false).rows
    expect(rows[ACTOR]).toMatchObject({ kind: 'binding', name: 'Box', missing: false })
  })

  // An actor of the scene of its id — an older file's — named the cut, which puts the carried one
  // on air, as the view and the actions take it.
  it('names a cut after the camera the sequence carries, an actor of the scene sharing its id', () => {
    const own = { ...createActor('camera', { name: 'Own' }), id: 'cam' }
    const carried = spawnActors(
      bindActors(emptySequence('custom', 'a'), [own], () => 'b'),
      [own],
    )
    const filmed = addCut(carried, { id: 'c', cameraId: 'cam', start: 0 })

    const [cuts] = sequenceRows(filmed, id => (id === 'cam' ? 'Twin' : null), new Set())

    expect(cuts).toMatchObject({ kind: 'cuts', bars: [{ id: 'c', name: 'Own' }] })
  })
})

describe("a model's animation lanes on the band", () => {
  it('lays each lane under its open actor, and picks a section by its body or its edge', () => {
    const made = ensureAnimTrack(
      emptySequence('custom', 'a'),
      { id: 'hero', name: 'Hero' },
      () => 'x',
    )
    const sequence = putSection(made.sequence, made.trackId, made.laneId, {
      id: 'walk',
      clip: 'Animations/Walk.glb',
      start: SECOND,
      duration: SECOND,
      offset: 0,
      playRate: 1,
      loop: true,
      fadeIn: SECOND / 4,
      fadeOut: 0,
    })
    const binding = sequence.bindings[0]?.id ?? ''
    const rows = sequenceRows(sequence, () => 'Hero', new Set([binding]))
    const lane = rows.at(-1)
    expect(lane).toMatchObject({ kind: 'animLane', index: 1, last: true })
    expect(lane?.kind === 'animLane' && lane.bars[0]?.name).toBe('Walk')
    const y = RULER_HEIGHT + 5 * SUBJECT_HEIGHT + 10
    expect(hitSequence({ rows, viewport }, { x: 150, y })).toMatchObject({
      kind: 'clip',
      lane: 'anim',
      clipId: 'walk',
      edge: null,
    })
    expect(hitSequence({ rows, viewport }, { x: 101, y })).toMatchObject({ edge: 'start' })
  })
})
