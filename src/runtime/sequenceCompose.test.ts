import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { createActor } from '@/model/factory'
import { emptySequence, type Sequence } from '@/model/sequence'
import {
  addCut,
  ensureTrack,
  putAudio,
  putEvent,
  putSub,
  setKeys,
  spawnActors,
} from '@/model/sequenceEdits'
import { composedFrameAt, composeSequence, unreadSubs } from './sequenceCompose'

const box = createActor('mesh', { name: 'Box' })
const camera = createActor('camera', { name: 'Cam' })

let serial = 0
const ids = () => `id${++serial}`

/** A shot: the box walks from x 0 to 10 over its two seconds, seen from the camera. */
function shot(): Sequence {
  const base = { ...emptySequence('cinematic', 'level'), end: 2 * SECOND }
  const made = ensureTrack(base, box, { property: 'transform' }, ids)
  const keyed = setKeys(
    setKeys(made.sequence, made.trackId, 0, [0, 1, 0], 'linear'),
    made.trackId,
    2 * SECOND,
    [10, 1, 0],
    'linear',
  )
  const cut = addCut(keyed, { id: 'shotCut', cameraId: camera.id, start: 0 })
  const sounded = putAudio(cut, {
    id: 'step',
    path: 'Audio/Step.wav',
    start: 0,
    duration: 2 * SECOND,
    offset: 0,
    volume: 1,
  })
  return putEvent(sounded, { id: 'wave', at: SECOND, name: 'Wave' })
}

/** A master that plays the shot from 4 s, half a second into it, for one second. */
function master(): Sequence {
  const base = { ...emptySequence('cinematic', 'level'), end: 10 * SECOND }
  return putSub(base, {
    id: 'sub',
    path: 'Sequences/Shot.seq.json',
    start: 4 * SECOND,
    duration: SECOND,
    offset: SECOND / 2,
  })
}

const lookup = (path: string) => (path === 'Sequences/Shot.seq.json' ? shot() : null)

describe('a sequence with sub-sequences', () => {
  it('plays the sub-sequence on its own clock, only inside its section', () => {
    const composed = composeSequence(master(), lookup, ['Sequences/Master.seq.json'])
    const inside = composedFrameAt(composed, 4.5 * SECOND)
    // 4.5 s on the master is 1 s into the shot: x halfway, the shot's camera on air.
    expect(inside.bindings[0]?.values.transform?.[0]).toBeCloseTo(5)
    expect(inside.cut?.cameraId).toBe(camera.id)
    expect(composedFrameAt(composed, 6 * SECOND).bindings).toEqual([])
  })

  it("lets the master's own channels and cut win, the sub filling what it leaves", () => {
    const own = ensureTrack(master(), box, { property: 'transform' }, ids)
    const keyed = setKeys(own.sequence, own.trackId, 0, [undefined, 7, undefined])
    const cut = addCut(keyed, { id: 'masterCut', cameraId: 'other', start: 0 })
    const frame = composedFrameAt(composeSequence(cut, lookup), 4.5 * SECOND)
    const values = frame.bindings.find(one => one.actorId === box.id)?.values.transform
    expect(values?.[0]).toBeCloseTo(5)
    expect(values?.[1]).toBe(7)
    expect(frame.cut?.id).toBe('masterCut')
  })

  // What sets an aiming camera's body back each frame reads its place alone, merged all the same.
  it('reads only the tracks a pick takes, merged as the whole frame is', () => {
    const own = ensureTrack(master(), box, { property: 'transform' }, ids)
    const keyed = setKeys(own.sequence, own.trackId, 0, [undefined, 7, undefined])
    const seen = ensureTrack(keyed, box, { property: 'visible' }, ids)
    const lit = ensureTrack(
      setKeys(seen.sequence, seen.trackId, 0, [1]),
      camera,
      { property: 'visible' },
      ids,
    )
    const composed = composeSequence(setKeys(lit.sequence, lit.trackId, 0, [0]), lookup)
    const whole = composedFrameAt(composed, 4.5 * SECOND)
    const picked = composedFrameAt(
      composed,
      4.5 * SECOND,
      (actorId, track) => actorId === box.id && track.property === 'transform',
    )
    expect(picked.bindings).toEqual([
      { actorId: box.id, values: { transform: whole.bindings[0]?.values.transform } },
    ])
    expect(picked.bindings[0]?.values.transform?.slice(0, 2)).toEqual([5, 7])
    expect(picked.cut).toEqual(whole.cut)
  })

  it("brings the sub's events and sounds onto the master's clock, cut to the section", () => {
    const composed = composeSequence(master(), lookup)
    // The shot's 1 s event is at 4.5 s; its sound starts half a second in and lasts the section.
    expect(composed.events.map(event => event.at)).toEqual([4.5 * SECOND])
    expect(composed.audio).toEqual([
      expect.objectContaining({ start: 4 * SECOND, duration: SECOND, offset: SECOND / 2 }),
    ])
  })

  // The player halves through them every frame, so they must come in order of time.
  it("lays the sub's events among the master's in order of time", () => {
    const own = putEvent(master(), { id: 'late', at: 5 * SECOND, name: 'Late' })
    const early = putEvent(own, { id: 'early', at: SECOND, name: 'Early' })
    const composed = composeSequence(early, lookup)
    expect(composed.events.map(event => event.at)).toEqual([SECOND, 4.5 * SECOND, 5 * SECOND])
  })

  it('leaves out a sub-sequence that would play itself, and names the ones not read yet', () => {
    const loop = putSub(master(), {
      id: 'self',
      path: 'Sequences/Master.seq.json',
      start: 0,
      duration: SECOND,
      offset: 0,
    })
    const composed = composeSequence(
      loop,
      path => (path === 'Sequences/Master.seq.json' ? loop : null),
      ['Sequences/Master.seq.json'],
    )
    expect(composed.layers).toEqual([])
    expect(unreadSubs(master(), () => null)).toEqual(['Sequences/Shot.seq.json'])
  })

  it('gathers the actors the sequence and its subs spawn', () => {
    const spawning = (path: string) =>
      path === 'Sequences/Shot.seq.json' ? spawnActors(shot(), [box]) : null
    expect(composeSequence(master(), spawning).spawns.map(actor => actor.id)).toEqual([box.id])
  })
})

describe("a sub-sequence's bias", () => {
  /** The master keying the box's height at 7 and the camera other, the shot played at `bias`. */
  const biased = (bias: number) => {
    const own = ensureTrack(master(), box, { property: 'transform' }, ids)
    const keyed = setKeys(own.sequence, own.trackId, 0, [undefined, 7, undefined])
    const cut = addCut(keyed, { id: 'masterCut', cameraId: 'other', start: 0 })
    const [sub] = cut.subs
    return sub ? putSub(cut, { ...sub, bias }) : cut
  }
  const heightAt = (sequence: Sequence, at: number, find = lookup) =>
    composedFrameAt(composeSequence(sequence, find), at).bindings.find(
      one => one.actorId === box.id,
    )?.values.transform?.[1]

  it('lets a section of a higher bias win where both key, and its cut', () => {
    const frame = composedFrameAt(composeSequence(biased(1), lookup), 4.5 * SECOND)
    expect(frame.bindings.find(one => one.actorId === box.id)?.values.transform?.[1]).toBe(1)
    expect(frame.cut?.id).toBe('shotCut')
    // At a tie, the master's own win, as before any bias.
    expect(heightAt(biased(0), 4.5 * SECOND)).toBe(7)
    // Below the master, it fills only what the master leaves: its walk.
    const under = composedFrameAt(composeSequence(biased(-2), lookup), 4.5 * SECOND)
    expect(under.bindings[0]?.values.transform?.slice(0, 2)).toEqual([5, 7])
  })

  // The reference sums a nested section's bias with the one holding it.
  it("adds a nested section's bias to the one holding it", () => {
    const middle = (bias: number) => {
      const base = { ...emptySequence('cinematic', 'level'), end: 10 * SECOND }
      const path = 'Sequences/Shot.seq.json'
      return putSub(base, { id: 'inner', path, start: 0, duration: 2 * SECOND, offset: 0, bias })
    }
    const outer = (inner: number) => {
      const own = ensureTrack(master(), box, { property: 'transform' }, ids)
      const keyed = setKeys(own.sequence, own.trackId, 0, [undefined, 7, undefined])
      const middlePath = 'Sequences/Middle.seq.json'
      const played = { id: 'sub', path: middlePath, start: 4 * SECOND, duration: SECOND }
      const nested = putSub(keyed, { ...played, offset: SECOND / 2, bias: 1 })
      const find = (path: string) => (path === middlePath ? middle(inner) : lookup(path))
      return heightAt(nested, 4.5 * SECOND, find)
    }
    // 1 + 0 over the master's 0: the shot's height; 1 − 1 ties with it: the master's.
    expect(outer(0)).toBe(1)
    expect(outer(-1)).toBe(7)
  })
})

describe('a repeater of a sub-sequence', () => {
  it('that starts before the section and runs into it is cut to the section', () => {
    const inner = putEvent(shot(), { id: 'rep', at: 0, name: 'Hum', until: 2 * SECOND })
    const outer = putSub(
      { ...emptySequence('cinematic', 'level'), end: 10 * SECOND },
      {
        id: 'sub',
        path: 'Sequences/Shot.seq.json',
        start: 4 * SECOND,
        duration: SECOND,
        offset: SECOND,
      },
    )
    const composed = composeSequence(outer, path =>
      path === 'Sequences/Shot.seq.json' ? inner : null,
    )
    const repeater = composed.events.find(event => event.name === 'Hum')
    // Its own 0–2 s lies at 3–5 s on the outer clock: the section keeps 4–5 s.
    // The section ends at 5 s, not included: the last repeat is just before it.
    expect(repeater).toMatchObject({ at: 4 * SECOND, until: 5 * SECOND - 1 })
  })
})
