import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { createActor } from '@/model/factory'
import { emptySequence, type Sequence } from '@/model/sequence'
import {
  carryActors,
  ensureTrack,
  markPlayer,
  possessActors,
  putSub,
  setKeys,
} from '@/model/sequenceEdits'
import { composeSequence } from './sequenceCompose'
import { spawnedAt, spawnedSteps } from './sequenceSpawned'

const crate = createActor('mesh', { name: 'Crate' })
const SHOT = 'Sequences/Shot.seq.json'

let serial = 0
const ids = () => `id${++serial}`

/** A sequence of `seconds` carrying the crate, its Spawned track keyed `[seconds, value]`. */
function carrying(seconds: number, keys: readonly [number, number][] = []): Sequence {
  const base = { ...emptySequence('cinematic', 'level'), end: seconds * SECOND }
  const carried = carryActors(base, [crate], ids)
  if (keys.length === 0) return carried
  const made = ensureTrack(carried, crate, { property: 'spawned' }, ids)
  return keys.reduce(
    (sequence, [at, value]) => setKeys(sequence, made.trackId, at * SECOND, [value]),
    made.sequence,
  )
}

/** A master of ten seconds playing the shot over each `[start, duration]` section. */
function master(sections: readonly [number, number][]): Sequence {
  return sections.reduce(
    (sequence, [start, duration], at) =>
      putSub(sequence, {
        id: `sub${at}`,
        path: SHOT,
        start: start * SECOND,
        duration: duration * SECOND,
        offset: 0,
      }),
    { ...emptySequence('cinematic', 'level'), end: 10 * SECOND },
  )
}

const composed = (outer: Sequence, shot?: Sequence) =>
  composeSequence(outer, path => (path === SHOT ? (shot ?? null) : null))

/** The steps as `[seconds, on]`. */
const steps = (outer: Sequence, shot?: Sequence) =>
  spawnedSteps(composed(outer, shot), crate.id)?.keys.map(key => [key.time, key.value]) ?? null

describe('when a spawnable stands in the world', () => {
  it('from play to stop where nothing limits it', () => {
    expect(steps(carrying(4))).toBeNull()
    expect(spawnedAt(composed(carrying(4)), crate.id, 3 * SECOND)).toBe(true)
  })

  it('while its Spawned track is 1, held from key to key', () => {
    const keyed = carrying(4, [
      [0, 0],
      [1, 1],
      [3, 0],
    ])
    expect(steps(keyed)).toEqual([
      [0, false],
      [1, true],
      [3, false],
    ])
    expect(spawnedAt(composed(keyed), crate.id, 2 * SECOND)).toBe(true)
    expect(spawnedAt(composed(keyed), crate.id, 3.5 * SECOND)).toBe(false)
  })

  it("during its section alone, a sub-sequence's, as its own track says inside it", () => {
    expect(steps(master([[4, 1]]), carrying(2))).toEqual([
      [0, false],
      [4, true],
      [5, false],
    ])
    // Its own track goes off at its own half second: 4.5 s on the master.
    const keyed = carrying(2, [
      [0, 1],
      [0.5, 0],
    ])
    expect(steps(master([[4, 1]]), keyed)).toEqual([
      [0, false],
      [4, true],
      [4.5, false],
    ])
    const inside = composed(master([[4, 1]]), keyed)
    expect(spawnedAt(inside, crate.id, 4.2 * SECOND)).toBe(true)
    expect(spawnedAt(inside, crate.id, 5 * SECOND)).toBe(false)
  })

  // Held on the last frame, the shot ending with the master left its character out while its cut
  // stayed on air.
  it('at the end of the range, under a section ending there, where the head stops', () => {
    const whole = composed(master([[0, 10]]), carrying(10))
    expect(steps(master([[0, 10]]), carrying(10))).toEqual([[0, true]])
    expect(spawnedAt(whole, crate.id, 10 * SECOND)).toBe(true)
    // A section ending before the range does not hold it on past its end.
    expect(spawnedAt(composed(master([[0, 5]]), carrying(10)), crate.id, 5 * SECOND)).toBe(false)
  })

  it('while any section carrying it holds it', () => {
    expect(
      steps(
        master([
          [2, 1],
          [4, 1],
        ]),
        carrying(2),
      ),
    ).toEqual([
      [0, false],
      [2, true],
      [3, false],
      [4, true],
      [5, false],
    ])
  })

  it('lap after lap of a cycling track, each lap read past its join', () => {
    const keyed = carrying(5, [
      [0, 1],
      [1, 0],
      [2, 1],
    ])
    const [binding] = keyed.bindings
    const track = binding?.tracks.find(one => one.property === 'spawned')
    const channel = track?.channels[0]
    if (!binding || !track || !channel) throw new Error('a Spawned track')
    const cycling: Sequence = {
      ...keyed,
      bindings: [
        {
          ...binding,
          tracks: [{ ...track, channels: [{ ...channel, postInfinity: 'cycle' }] }],
        },
      ],
    }
    expect(steps(cycling)).toEqual([
      [0, true],
      [1, false],
      [2, true],
      [3, false],
      [4, true],
      // The range's end, where the head stops: the third lap's off already.
      [5, false],
    ])
  })

  it('never limited where the game plays the binding: a Player binding, a Spawned track kept', () => {
    const keyed = carrying(4, [[0, 0]])
    const player = { ...keyed, bindings: keyed.bindings.map(one => ({ ...one, player: true })) }
    expect(steps(player)).toBeNull()
    expect(spawnedAt(composed(player), crate.id, SECOND)).toBe(true)
    // Marked so by hand, or made a scene's actor again, it keeps no Spawned track.
    const [binding] = keyed.bindings
    const marked = markPlayer(keyed, binding ? [binding.id] : [], true)
    expect(marked.bindings[0]?.tracks.map(track => track.property)).toEqual(['transform'])
    const possessed = possessActors(keyed, [crate.id])
    expect(possessed.bindings[0]?.tracks.map(track => track.property)).toEqual(['transform'])
  })

  // Hung under the crate, a lamp left the world with it, yet levelSequence.get said it stood there.
  it('while the one it hangs under stands there too', () => {
    const lamp = { ...createActor('light', { name: 'Lamp' }), parentId: crate.id }
    const film = carryActors(
      carrying(4, [
        [0, 1],
        [2, 0],
      ]),
      [lamp],
      ids,
    )
    expect(spawnedAt(composed(film), lamp.id, SECOND)).toBe(true)
    expect(spawnedAt(composed(film), lamp.id, 3 * SECOND)).toBe(false)
    // Its own steps alone: the engine takes it out with the node it hangs on.
    expect(spawnedSteps(composed(film), lamp.id)).toBeNull()
  })
})
