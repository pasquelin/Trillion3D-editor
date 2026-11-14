import { describe, expect, it, vi } from 'vitest'
import type {
  Camera,
  Object3D,
  Sequence as EngineSequence,
  SequenceSpec,
  SequenceView,
  World,
} from 'trillion3d'
import { SECOND } from '@shared/domain/time'
import type { Engine } from '@/engine/loadEngine'
import { createActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { emptySequence, type EventThen, type Sequence } from '@/model/sequence'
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
    /** Whether a play to its end took the head there: still playing, it ends at the next frame. */
    reached: false,
    play() {
      calls.push('play')
      // The engine plays a head standing at its end again from the start.
      if (!this.playing) this.reached = false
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
    playTo: (time: number) => {
      calls.push(`playTo ${time}`)
      sequence.reached = true
    },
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
    /** The engine's frame: a playing head that was taken to its end ends there, told. */
    frame: () => {
      if (!sequence.playing || !sequence.reached) return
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
  const made = ensureTrack(base, box, { property: 'transform' }, ids)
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

/** The event keys of what the engine was given to play. */
const eventKeys = (spec: SequenceSpec | undefined) =>
  spec?.tracks.flatMap(track => (track.kind === 'event' ? track.keys : [])) ?? []

describe('a sequence played in the game, on the engine’s own player', () => {
  const box = createActor('mesh', { name: 'Box' })
  const camera = createActor('camera', { name: 'Cam' })

  it('makes nothing of the engine until it is played', async () => {
    const run = host([box, camera])
    createSequencePlayer('Intro', cinematic(box, camera), run.host)
    await settle()
    expect(run.recorder.specs).toEqual([])
  })

  it('plays its range and tracks as its player says: its loop, its rate', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host, {
      playback: { loop: true, playRate: 2, pauseAtEnd: false },
    })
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
    await settle()
    expect(run.recorder.calls).toEqual(['play', 'pause', 'seek 1.2'])
    // A play stopped before its turn came plays nothing: the stop is all that is left of it.
    player.handle.play()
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

  it('does what an event says then as the engine tells it, putting none of it on the bus', async () => {
    const run = host([box, camera])
    const then: EventThen = { kind: 'openScene', travel: { scene: 'Scenes/Town.scene.json' } }
    // A repeater, told at every frame of its span: what it does then, once, at its start.
    const sequence = putEvent(cinematic(box, camera), {
      id: 'door',
      at: SECOND,
      until: 1.2 * SECOND,
      name: 'Door',
      then,
    })
    const follow = vi.fn()
    const player = createSequencePlayer('Intro', sequence, run.host, { follow })
    player.handle.play()
    await settle()
    const keys = eventKeys(run.recorder.specs[0])
    expect(keys).toEqual([
      { time: 1, name: 'Door', payload: then },
      { time: 1.5, name: 'OpenDoor', payload: null },
    ])
    for (const key of keys) run.recorder.hear(key.name, key.payload, key.time)
    run.recorder.hear('Door', null, 1.1)
    expect(follow).toHaveBeenCalledOnce()
    expect(follow).toHaveBeenCalledWith(then, 'Door')
    expect(run.emitted).toEqual([
      ['OpenDoor', null],
      ['Door', null],
    ])
  })

  it('is skipped by its handle as by its key: what the events passed do then is done', async () => {
    const run = host([box, camera])
    const then: EventThen = { kind: 'playSequence', sequence: 'Outro' }
    const sequence = putEvent(cinematic(box, camera), {
      id: 'next',
      at: SECOND,
      name: 'Next',
      then,
    })
    const follow = vi.fn()
    const player = createSequencePlayer('Intro', sequence, run.host, { follow })
    const finished = vi.fn()
    player.handle.onFinished(finished)
    player.handle.play()
    await settle()
    const keys = eventKeys(run.recorder.specs[0])
    // The engine's sweep: each key up to where the head is taken told, in order.
    run.recorder.sequence.playTo = time => {
      for (const key of keys) if (key.time <= time) run.recorder.hear(key.name, key.payload)
    }
    player.handle.skip()
    await settle()
    expect(follow).toHaveBeenCalledOnce()
    expect(follow).toHaveBeenCalledWith(then, 'Next')
    expect(finished).toHaveBeenCalledOnce()
    expect(run.emitted).toEqual([
      ['Next', null],
      ['OpenDoor', null],
      ['SequenceFinished', { sequence: 'Intro' }],
    ])
  })

  it('writes its frame again after the scripts, without moving the head', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    player.handle.play()
    await settle()
    player.rewrite(0.1)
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
      spawn: actor => ({ actor, object: fakeObject(), presence: { spawned: true }, remove }),
    })
    player.handle.play()
    await settle()
    expect(remove).not.toHaveBeenCalled()
    player.handle.stop()
    await settle()
    expect(remove).toHaveBeenCalledOnce()
  })

  // A sequence's own rail carries its own camera: the camera stood in the game at the scene's root,
  // the rail's mount carrying nothing.
  it('spawns what it carries after the one it hangs under, on that one’s object', async () => {
    const rail = createActor('cameraRail')
    const lens = { ...createActor('camera', { name: 'Lens' }), parentId: rail.id }
    // Bound before its rail: built after it all the same.
    const carried = spawnActors(
      bindActors({ ...emptySequence('cinematic', null), end: 2 * SECOND }, [lens, rail], ids),
      [lens, rail],
    )
    const run = host([])
    const objects = new Map<string, Object3D>()
    const asked: [string, Object3D | null][] = []
    const player = createSequencePlayer('Intro', carried, {
      ...run.host,
      spawn: (actor, parent) => {
        asked.push([actor.name, parent])
        const object = fakeObject()
        objects.set(actor.id, object)
        return { actor, object, presence: { spawned: true }, remove: vi.fn() }
      },
    })
    player.handle.play()
    await settle()
    expect(asked).toEqual([
      [rail.name, null],
      ['Lens', objects.get(rail.id)],
    ])
    player.dispose()
  })

  // A Spawned track at 0 left the spawnable in the game: the engine's track writes the actor's own
  // switch, the one the game's spawn handed back.
  it('hands its spawnables’ Spawned tracks the switch each spawn put it in the world with', async () => {
    const crate = createActor('mesh', { name: 'Crate' })
    const carried = spawnActors(
      bindActors({ ...emptySequence('cinematic', 'level'), end: 2 * SECOND }, [crate], ids),
      [crate],
    )
    const made = ensureTrack(carried, crate, { property: 'spawned' }, ids)
    const sequence = setKeys(made.sequence, made.trackId, SECOND, [0])
    const run = host([])
    const presence = { spawned: true }
    const player = createSequencePlayer('Intro', sequence, {
      ...run.host,
      spawn: actor => ({ actor, object: fakeObject(), presence, remove: vi.fn() }),
    })
    player.handle.play()
    await settle()
    const [spec] = run.recorder.specs
    expect(spec?.tracks.find(track => track.kind === 'bool')).toMatchObject({
      target: presence,
      property: 'spawned',
      channel: { keys: [{ time: 0, value: false }] },
    })
    player.dispose()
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

  it('tells each play’s course: begun by play, ended once at its end, or by a stop', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    const course: string[] = []
    player.onCourse(step => course.push(step))
    player.handle.play()
    player.handle.pause()
    player.handle.play()
    await settle()
    run.recorder.finish()
    // A finish told again, or for no play, is no new end.
    run.recorder.finish()
    player.handle.play()
    player.handle.stop()
    player.handle.stop()
    expect(course).toEqual(['started', 'finished', 'started', 'stopped'])
  })

  it('holds its last frame when its player asks, and is skipped to its end', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host, {
      playback: { loop: true, playRate: 1, pauseAtEnd: true },
    })
    const finished = vi.fn()
    player.handle.onFinished(finished)
    player.finish()
    await settle()
    // Nothing plays: nothing is skipped.
    expect(run.recorder.calls).toEqual([])
    player.handle.play()
    player.finish()
    await settle()
    expect(run.recorder.specs[0]).toMatchObject({ pauseAtEnd: true, loopCount: -1 })
    // Its last lap: the head runs to the end as playing would, the events on the way told, and
    // stays there, its last frame held.
    expect(run.recorder.calls).toEqual(['play', 'playTo 2', 'pause'])
    expect(run.recorder.sequence.loopCount).toBe(0)
    expect(finished).toHaveBeenCalledOnce()
    expect(run.emitted).toEqual([['SequenceFinished', { sequence: 'Intro' }]])
    // The engine telling its end after the skip ends nothing more.
    run.recorder.finish()
    expect(finished).toHaveBeenCalledOnce()
    // Played again, it loops as its player says.
    player.handle.play()
    await settle()
    expect(run.recorder.sequence.loopCount).toBe(-1)
  })

  it('ends a skipped play once: one begun at its end is not ended by the engine’s next frame', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    const course: string[] = []
    player.onCourse(step => course.push(step))
    // What follows its end plays it again, as a script hearing its end, or « at its end », does.
    player.handle.onFinished(() => player.handle.play())
    player.handle.play()
    await settle()
    player.finish()
    await settle()
    // Ended at once, its tracks done and its camera given back, as its end does.
    expect(run.recorder.calls).toEqual(['play', 'playTo 2', 'pause', 'stop', 'play'])
    run.recorder.frame()
    expect(run.emitted).toEqual([['SequenceFinished', { sequence: 'Intro' }]])
    // Its end told once; its listener, told first, began the play that runs on.
    expect(course).toEqual(['started', 'started', 'finished'])
    expect(player.handle.playing).toBe(true)
  })

  it('lends its cuts’ cameras to the view its host gives', async () => {
    const run = host([box, camera])
    const view = { camera: run.world.camera }
    // `as`: the view the session hands, which hears each camera put on air.
    const player = createSequencePlayer('Intro', cinematic(box, camera), {
      ...run.host,
      view: view as unknown as SequenceView,
    })
    player.handle.play()
    await settle()
    expect(run.recorder.specs[0]?.tracks).toContainEqual(
      expect.objectContaining({ kind: 'cameraCut', view }),
    )
  })

  // Seen in review: a track failing as the sequence made again let its old one go kept the camera
  // its cut gave back from the view for good, the cut asked on.
  it('gives its cut’s camera back when letting go of the sequence made again fails', async () => {
    const hero = createActor('model', { name: 'Hero' })
    const walk = ensureAnimTrack(
      { ...emptySequence('cinematic', 'level'), end: 2 * SECOND },
      hero,
      ids,
    )
    const sequence = addCut(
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
      { id: 'cut', cameraId: camera.id, start: 0 },
    )
    const run = host([hero, camera])
    const own = fakeObject()
    const view = { camera: own }
    let loaded: () => void = () => undefined
    const player = createSequencePlayer('Intro', sequence, {
      ...run.host,
      // `as`: the view the session hands, its cameras the fakes' objects.
      view: view as unknown as SequenceView,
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
    const [lent] =
      run.recorder.specs[0]?.tracks.flatMap(track =>
        track.kind === 'cameraCut' ? [track.view] : [],
      ) ?? []
    // The engine's cut track, its shot on air, then given back by a dispose that fails after it.
    // `as`: the fakes' objects stand for the engine's cameras.
    const shot = run.recorder.cameras[0] as unknown as Camera
    if (lent) lent.camera = shot
    expect(view.camera).toBe(shot)
    run.recorder.sequence.dispose = () => {
      // `as`: the fakes' objects stand for the engine's cameras.
      if (lent) lent.camera = own as unknown as Camera
      throw new Error('a track')
    }
    loaded()
    await settle()
    expect(view.camera).toBe(own)
    // The sequence that failed to go is gone all the same: a play makes a new one, never plays it.
    player.handle.play()
    await settle()
    expect(run.recorder.specs).toHaveLength(2)
  })

  it('skips a paused play to its end and ends it there: its tracks done, its camera gone', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    player.handle.play()
    player.handle.pause()
    player.finish()
    await settle()
    // Paused, the engine never ends it on its own: the skip ends it, as its end would.
    expect(run.recorder.calls).toEqual(['play', 'pause', 'playTo 2', 'stop'])
    expect(run.emitted).toEqual([['SequenceFinished', { sequence: 'Intro' }]])
  })

  it('holds the last frame of a paused play skipped, when its player asks to hold it', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host, {
      playback: { loop: false, playRate: 1, pauseAtEnd: true },
    })
    player.handle.play()
    player.handle.pause()
    player.finish()
    await settle()
    expect(run.recorder.calls).toEqual(['play', 'pause', 'playTo 2'])
  })

  it('ends a play its sequence could not be made for, stopped: what it held comes back', async () => {
    const run = host([box, camera])
    run.recorder.engine.animation.sequence = async () => {
      throw new Error('refused')
    }
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    const course: string[] = []
    player.onCourse(step => course.push(step))
    player.handle.play()
    await settle()
    expect(course).toEqual(['started', 'stopped'])
    expect(player.handle.playing).toBe(false)
    expect(run.host.log).toHaveBeenCalledWith('warning', expect.stringContaining('refused'))
  })

  // The queued skip ran on a head stopped meanwhile: every event told again, its end said twice.
  it('skips nothing once the play it was asked of is stopped, or ended by a skip before it', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    const course: string[] = []
    player.onCourse(step => course.push(step))
    player.handle.play()
    player.finish()
    player.handle.stop()
    await settle()
    expect(run.recorder.calls).not.toContain('playTo 2')
    expect(run.emitted).toEqual([])
    // Two taps while the sequence is still being made: one skip.
    player.handle.play()
    player.finish()
    player.finish()
    await settle()
    expect(run.recorder.calls.filter(call => call.startsWith('playTo'))).toEqual(['playTo 2'])
    expect(run.emitted).toEqual([['SequenceFinished', { sequence: 'Intro' }]])
    expect(course).toEqual(['started', 'stopped', 'started', 'finished'])
  })

  it('leaves a play begun after the skip was asked to run on: the skip was the last one’s', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    player.handle.play()
    player.finish()
    player.handle.stop()
    player.handle.play()
    await settle()
    expect(run.recorder.calls).not.toContain('playTo 2')
    expect(run.emitted).toEqual([])
    expect(player.handle.playing).toBe(true)
  })

  // Asked while the play ran, behind the skip that ended it, the play ran the sequence again with
  // no play to own it: no locks, no end told, nothing to skip.
  it('plays nothing again for a play asked of the play a skip ends before it', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    const course: string[] = []
    player.onCourse(step => course.push(step))
    player.handle.play()
    await settle()
    player.finish()
    player.handle.play()
    await settle()
    expect(run.recorder.calls).toEqual(['play', 'playTo 2', 'pause', 'stop'])
    expect(course).toEqual(['started', 'finished'])
    expect(player.handle.playing).toBe(false)
  })

  // An event the skip passed stopped the play and began another: the skip ended the new one.
  it('leaves a play begun by an event the skip passes to run, ending nothing', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), {
      ...run.host,
      emit: (event, data) => {
        run.host.emit(event, data)
        if (event !== 'OpenDoor') return
        player.handle.stop()
        player.handle.play()
      },
    })
    const course: string[] = []
    player.onCourse(step => course.push(step))
    const { playTo } = run.recorder.sequence
    run.recorder.sequence.playTo = time => {
      playTo(time)
      run.recorder.hear('OpenDoor', null, 1.5)
    }
    player.handle.play()
    await settle()
    player.finish()
    await settle()
    expect(course).toEqual(['started', 'stopped', 'started'])
    expect(run.emitted).toEqual([['OpenDoor', null]])
    expect(run.recorder.calls).toEqual(['play', 'playTo 2', 'stop', 'play'])
    expect(player.handle.playing).toBe(true)
  })

  it('tells the bus nothing more once a script stopped the play on an earlier event of the sweep', async () => {
    const run = host([box, camera])
    const sequence = putEvent(cinematic(box, camera), { id: 'halt', at: SECOND, name: 'Halt' })
    const player = createSequencePlayer('Intro', sequence, {
      ...run.host,
      emit: (event, data) => {
        run.host.emit(event, data)
        if (event === 'Halt') player.handle.stop()
      },
    })
    player.handle.play()
    await settle()
    // One sweep passing both, as a long frame or a skip does.
    for (const key of eventKeys(run.recorder.specs[0]))
      run.recorder.hear(key.name, key.payload, key.time)
    expect(run.emitted).toEqual([['Halt', null]])
  })

  it('lets go of all it brought when a listener of its end disposes it, a course listener failing', async () => {
    const crate = createActor('mesh', { name: 'Crate' })
    const bound = bindActors(
      { ...emptySequence('cinematic', 'level'), end: 2 * SECOND },
      [crate],
      ids,
    )
    const run = host([])
    const remove = vi.fn()
    const player = createSequencePlayer('Intro', spawnActors(bound, [crate]), {
      ...run.host,
      spawn: actor => ({ actor, object: fakeObject(), presence: { spawned: true }, remove }),
    })
    player.onCourse(course => {
      if (course === 'finished') throw new Error('broken')
    })
    player.handle.onFinished(() => player.dispose())
    player.handle.play()
    await settle()
    run.recorder.finish()
    expect(run.recorder.calls).toContain('dispose')
    expect(remove).toHaveBeenCalledOnce()
    expect(run.host.log).toHaveBeenCalledWith('error', expect.stringContaining('broken'))
  })

  it('tells the bus nothing once let go, a skip still waiting', async () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    player.handle.play()
    player.finish()
    player.dispose()
    await settle()
    expect(run.emitted).toEqual([])
  })

  it('names the actors whose transform it moves, its sub-sequences’ included', () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    expect(player.moves(box.id)).toBe(true)
    // The camera is cut to, never moved.
    expect(player.moves(camera.id)).toBe(false)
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
    player.handle.play()
    await settle()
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
    player.rewrite(0.1)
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
