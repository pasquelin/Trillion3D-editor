import { describe, expect, it, vi } from 'vitest'
import type { Object3D, Sequence as EngineSequence, SequenceSpec, World } from 'trillion3d'
import { SECOND } from '@shared/domain/time'
import type { Engine } from '@/engine/loadEngine'
import { createActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { emptySequence, type Sequence } from '@/model/sequence'
import {
  addCut,
  bindActors,
  ensureAnimTrack,
  ensureTrack,
  putEvent,
  putSection,
  setKeys,
  spawnActors,
} from '@/model/sequenceEdits'
import { createSequencePlayer } from './sequencePlayer'
import type { BoundActor } from './sequenceSpec'

/** An engine object as the player reads it: a pose to write, a node to hang a camera under. */
const fakeObject = (): Object3D =>
  // `as`: a stand-in carrying only the members the player touches.
  ({
    position: { set: vi.fn() },
    rotation: {},
    scale: {},
    quaternion: { set: vi.fn() },
    add: vi.fn(),
    removeFromParent: vi.fn(),
    updateWorldMatrix: vi.fn(),
    updateMatrixWorld: vi.fn(),
    // The engine writes the pose into the vector it is given.
    getWorldPosition: (out: { set(...values: number[]): void }) => out.set(0, 0, 0),
    getWorldQuaternion: (out: { set(...values: number[]): void }) => out.set(0, 0, 0, 1),
  }) as unknown as Object3D

/** The engine's sequence as a recorder: what was asked of it, in order. */
function fakeEngine() {
  const calls: string[] = []
  const specs: SequenceSpec[] = []
  /** The cameras the player made. */
  const cameras: Object3D[] = []
  let finished: () => void = () => undefined
  let heard: (name: string, payload: unknown, time: number) => void = () => undefined
  const sequence = {
    playing: false,
    time: 0,
    loopCount: 0,
    play() {
      calls.push('play')
      this.playing = true
    },
    pause() {
      calls.push('pause')
      this.playing = false
    },
    stop() {
      calls.push('stop')
      this.playing = false
    },
    seek: (time: number) => void calls.push(`seek ${time}`),
    update: (seconds: number) => {
      calls.push(`update ${seconds}`)
      // A repeater is told at every update.
      heard('Rep', null, 0)
    },
    onEvent: (listener: typeof heard) => void (heard = listener),
    onFinished: (listener: () => void) => void (finished = listener),
    dispose: () => void calls.push('dispose'),
  }
  const engine = {
    camera: {
      perspective: () => {
        const camera = fakeObject()
        cameras.push(camera)
        return camera
      },
    },
    animation: {
      sequence: async (_root: unknown, spec: SequenceSpec) => {
        specs.push(spec)
        // `as`: the recorder holds the members the player calls.
        return sequence as unknown as EngineSequence
      },
    },
  }
  return {
    calls,
    specs,
    cameras,
    sequence,
    engine,
    finish: () => {
      sequence.playing = false
      finished()
    },
    hear: (n: string, p: unknown, time = 0) => heard(n, p, time),
  }
}

function host(actors: Actor[]) {
  const recorder = fakeEngine()
  const objects = new Map(actors.map(actor => [actor.id, fakeObject()]))
  const emitted: [string, unknown][] = []
  const world: { scene: object; camera: unknown } = { scene: {}, camera: {} }
  return {
    recorder,
    emitted,
    world,
    host: {
      // `as`: stand-ins for the engine module and the world.
      engine: recorder.engine as unknown as Engine,
      world: world as unknown as World,
      bound: (id: string): BoundActor | null => {
        const actor = actors.find(one => one.id === id)
        const object = objects.get(id)
        return actor && object ? { actor, object } : null
      },
      model: () => null,
      emit: (event: string, data: unknown) => void emitted.push([event, data]),
      log: vi.fn(),
    },
  }
}

const ids = (() => {
  let serial = 0
  return () => `id${++serial}`
})()

function cinematic(box: Actor, camera: Actor): Sequence {
  const base = { ...emptySequence('cinematic', 'level'), end: 2 * SECOND }
  const made = ensureTrack(base, box, 'transform', ids)
  const keyed = setKeys(
    setKeys(made.sequence, made.trackId, 0, [0, 0, 0], 'linear'),
    made.trackId,
    2 * SECOND,
    [10, 0, 0],
    'linear',
  )
  const cut = addCut(keyed, { id: 'cut', cameraId: camera.id, start: SECOND })
  return putEvent(cut, { id: 'ev', at: 1.5 * SECOND, name: 'OpenDoor' })
}

/** Lets the player's calls, which wait for the engine's sequence to be made, run. */
const settle = () => new Promise<void>(done => setTimeout(done, 0))

describe('a sequence played in the game, on the engine’s own player', () => {
  const box = createActor('mesh', { name: 'Box' })
  const camera = createActor('camera', { name: 'Cam' })

  it('makes nothing of the engine until it is played', async () => {
    const run = host([box, camera])
    createSequencePlayer('Intro', cinematic(box, camera), run.host)
    await settle()
    expect(run.recorder.specs).toEqual([])
  })

  it('plays what the document says: its range, its loop, its tracks', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer(
      'Intro',
      { ...cinematic(box, camera), loop: true, playRate: 2 },
      run.host,
    )
    player.handle.play()
    expect(player.handle.playing).toBe(true)
    await settle()
    const [spec] = run.recorder.specs
    expect(spec).toMatchObject({ start: 0, end: 2, playRate: 2, loopCount: -1 })
    expect(spec?.tracks.map(track => track.kind).sort()).toEqual([
      'cameraCut',
      'event',
      'transform',
    ])
    expect(run.recorder.calls).toEqual(['play'])
  })

  it('keeps its calls in order, and seeks on the sequence’s own clock', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    player.handle.play()
    player.handle.pause()
    player.handle.seek(1.2)
    player.handle.stop()
    await settle()
    expect(run.recorder.calls).toEqual(['play', 'pause', 'seek 1.2', 'stop'])
    expect(run.recorder.specs).toHaveLength(1)
  })

  it('puts the events the engine hears on the bus, and says it finished', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    const finished = vi.fn()
    player.handle.onFinished(finished)
    player.handle.play()
    await settle()
    run.recorder.hear('OpenDoor', undefined)
    run.recorder.finish()
    expect(run.emitted).toEqual([
      ['OpenDoor', null],
      ['SequenceFinished', { sequence: 'Intro' }],
    ])
    expect(finished).toHaveBeenCalledOnce()
  })

  it('writes its frame again after the scripts, without moving the head', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    player.handle.play()
    await settle()
    player.rewrite()
    expect(run.recorder.calls).toEqual(['play', 'update 0'])
    // The events of that update were told already: none is told twice.
    expect(run.emitted).toEqual([])
  })

  it('reads its time, and takes a seek, from the start of its playback range', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer(
      'Intro',
      { ...cinematic(box, camera), start: SECOND },
      run.host,
    )
    expect(player.handle.time).toBe(0)
    player.handle.seek(0.5)
    await settle()
    expect(run.recorder.calls).toContain('seek 1.5')
    run.recorder.sequence.time = 2
    expect(player.handle.time).toBe(1)
  })

  it('goes round forever once told to loop, and is let go by a dispose', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    player.handle.play()
    await settle()
    player.handle.loop = true
    expect(run.recorder.sequence.loopCount).toBe(-1)
    player.dispose()
    expect(run.recorder.calls).toContain('dispose')
  })

  it('builds nothing for a pause or a stop of a sequence never played', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    player.handle.pause()
    player.handle.stop()
    await settle()
    expect(run.recorder.specs).toEqual([])
    expect(run.recorder.calls).toEqual([])
  })

  it('is made without a model still loading, and again where it stood once it has loaded', async () => {
    const hero = createActor('model', { name: 'Hero' })
    const walk = ensureAnimTrack(
      { ...emptySequence('cinematic', 'level'), end: 2 * SECOND },
      hero,
      ids,
    )
    const sequence = putSection(walk.sequence, walk.trackId, walk.laneId, {
      id: 's',
      clip: 'Walk',
      start: 0,
      duration: SECOND,
      offset: 0,
      playRate: 1,
      loop: true,
      fadeIn: 0,
      fadeOut: 0,
    })
    const run = host([hero])
    let loaded: () => void = () => undefined
    const player = createSequencePlayer('Intro', sequence, {
      ...run.host,
      model: () => ({
        tracks: () => null,
        onBound: told => {
          loaded = told
          return () => undefined
        },
      }),
    })
    player.handle.play()
    await settle()
    expect(run.recorder.specs).toHaveLength(1)
    expect(run.recorder.specs[0]?.tracks).toEqual([])
    loaded()
    await settle()
    expect(run.recorder.specs).toHaveLength(2)
    expect(run.recorder.calls.slice(-3)).toEqual(['dispose', 'seek 0', 'play'])
  })

  it('takes its spawns away on a stop even when the build that made them failed', async () => {
    const crate = createActor('mesh', { name: 'Crate' })
    const bound = bindActors(
      { ...emptySequence('cinematic', 'level'), end: 2 * SECOND },
      [crate],
      ids,
    )
    const sequence = spawnActors(bound, [crate])
    const run = host([])
    run.recorder.engine.animation.sequence = async () => {
      throw new Error('refused')
    }
    const remove = vi.fn()
    const player = createSequencePlayer('Intro', sequence, {
      ...run.host,
      spawn: actor => ({ actor, object: fakeObject(), remove }),
    })
    player.handle.play()
    await settle()
    expect(remove).not.toHaveBeenCalled()
    player.handle.stop()
    await settle()
    expect(remove).toHaveBeenCalledOnce()
  })

  /** A player on a sequence of one model that is still loading, and the call that says it has. */
  function loadingPlayer() {
    const hero = createActor('model', { name: 'Hero' })
    const walk = ensureAnimTrack(
      { ...emptySequence('cinematic', 'level'), end: 2 * SECOND },
      hero,
      ids,
    )
    const sequence = putEvent(
      putSection(walk.sequence, walk.trackId, walk.laneId, {
        id: 's',
        clip: 'Walk',
        start: 0,
        duration: SECOND,
        offset: 0,
        playRate: 1,
        loop: true,
        fadeIn: 0,
        fadeOut: 0,
      }),
      { id: 'door', at: SECOND, name: 'Door' },
    )
    const run = host([hero])
    let loaded: () => void = () => undefined
    const player = createSequencePlayer('Intro', sequence, {
      ...run.host,
      model: () => ({
        tracks: () => null,
        onBound: told => {
          loaded = told
          return () => undefined
        },
      }),
    })
    return { run, player, loaded: () => loaded() }
  }

  it('makes a stopped sequence again silent: it writes nothing, nor takes the camera', async () => {
    const { run, player, loaded } = loadingPlayer()
    player.handle.play()
    await settle()
    player.handle.stop()
    await settle()
    const before = run.recorder.calls.length
    loaded()
    await settle()
    expect(run.recorder.specs).toHaveLength(2)
    expect(run.recorder.calls.slice(before).filter(call => call.startsWith('seek'))).toEqual([])
  })

  it('makes an ended sequence again silent: it gave back what it wrote', async () => {
    const { run, player, loaded } = loadingPlayer()
    player.handle.play()
    await settle()
    run.recorder.finish()
    loaded()
    await settle()
    // Ended, without being asked to hold its last frame: it gave back what it wrote.
    expect(run.recorder.calls.slice(run.recorder.calls.indexOf('dispose')).join()).not.toContain(
      'seek',
    )
  })

  it('tells an event standing on the head once, when it is made again while playing', async () => {
    const { run, player, loaded } = loadingPlayer()
    player.handle.play()
    await settle()
    run.recorder.sequence.time = 1
    loaded()
    await settle()
    // The old sequence told the door at 1 s; the new one, sought there, sweeps it again.
    run.recorder.hear('Door', null, 1)
    expect(run.emitted).toEqual([])
    run.recorder.hear('Door', null, 1.5)
    expect(run.emitted).toEqual([['Door', null]])
  })

  it('answers what was asked at once, until the engine’s sequence has caught up', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    player.handle.play()
    expect(player.handle.playing).toBe(true)
    player.handle.seek(1.5)
    expect(player.handle.time).toBe(1.5)
    await settle()
    expect(player.handle.playing).toBe(true)
    player.handle.stop()
    expect(player.handle.playing).toBe(false)
    expect(player.handle.time).toBe(0)
    await settle()
    expect(player.handle.playing).toBe(false)
  })

  it('swallows nothing on a sequence only held when it is made again: a seek tells no event', async () => {
    const { run, player, loaded } = loadingPlayer()
    player.handle.seek(1)
    await settle()
    run.recorder.sequence.time = 1
    loaded()
    await settle()
    // Held, not playing: the event on its head has not been told, and will be on the next play.
    run.recorder.hear('Door', null, 1)
    expect(run.emitted).toEqual([['Door', null]])
  })

  it('swallows the event on the head only through the first sweep after a remake', async () => {
    const { run, player, loaded } = loadingPlayer()
    player.handle.play()
    await settle()
    run.recorder.sequence.time = 1
    loaded()
    await settle()
    run.recorder.hear('Door', null, 1)
    expect(run.emitted).toEqual([])
    // The frame goes on: the head has moved, and a lap that brings it back tells the door again.
    run.recorder.sequence.time = 1.2
    player.rewrite()
    run.recorder.hear('Door', null, 1)
    expect(run.emitted).toEqual([['Door', null]])
  })

  it('puts the cut cameras where their actors are after a seek of a paused sequence', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    player.handle.play()
    await settle()
    const eye = run.recorder.cameras[0]
    if (!eye) throw new Error('a cut camera')
    const set = vi.mocked(eye.position.set)
    set.mockClear()
    // The cut is on air, as the engine's track puts it.
    run.world.camera = eye
    player.handle.pause()
    player.handle.seek(1.5)
    await settle()
    expect(set).toHaveBeenCalled()
  })
})
