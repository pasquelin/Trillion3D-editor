import { describe, expect, it, vi } from 'vitest'
import type { Camera, Object3D, World } from 'trillion3d'
import { SECOND } from '@shared/domain/time'
import type { Engine } from '@/engine/loadEngine'
import { createActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { emptySequence, type Sequence } from '@/model/sequence'
import {
  addCut,
  ensureAnimTrack,
  ensureTrack,
  putEvent,
  putSection,
  putSub,
  setKeys,
  spawnActors,
} from '@/model/sequenceEdits'
import { createSequencePlayer, type BoundActor } from './sequencePlayer'

const vector = () => ({ x: 0, y: 0, z: 0, set: vi.fn(), copy: vi.fn() })

/** An engine object as the player writes and reads it: a pose, a visibility, a world pose. */
function fakeObject(): Object3D {
  const pose = {
    position: { ...vector(), set: vi.fn() },
    rotation: { ...vector(), set: vi.fn() },
    scale: { ...vector(), set: vi.fn() },
    quaternion: { x: 0, y: 0, z: 0, w: 1, set: vi.fn(), copy: vi.fn() },
    visible: true,
    hidden: [],
    projection: 'perspective',
    fov: 60,
    near: 0.1,
    far: 2000,
    zoom: 1,
    updateWorldMatrix: vi.fn(),
    updateMatrixWorld: vi.fn(),
    getWorldPosition: () => ({ x: 1, y: 2, z: 3 }),
    getWorldQuaternion: () => ({ x: 0, y: 0, z: 0, w: 1 }),
  }
  // `as`: a stand-in carrying only the members the player touches.
  return pose as unknown as Object3D
}

function host(actors: Actor[]) {
  const objects = new Map(actors.map(actor => [actor.id, fakeObject()]))
  // `as`: a camera stand-in, the same shape the player poses.
  const gameEye = fakeObject() as unknown as Camera
  const world = { camera: gameEye }
  const emitted: [string, unknown][] = []
  const engine = {
    // `as`: the one engine factory the player calls.
    camera: { perspective: () => fakeObject() as unknown as Camera },
  }
  return {
    gameEye,
    world,
    emitted,
    objects,
    host: {
      // `as`: stand-ins for the engine module and the world, as above.
      engine: engine as unknown as Engine,
      world: world as unknown as World,
      bound: (id: string): BoundActor | null => {
        const actor = actors.find(one => one.id === id)
        const object = objects.get(id)
        return actor && object ? { actor, object } : null
      },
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

describe('a sequence played in the game', () => {
  const box = createActor('mesh', { name: 'Box' })
  const camera = createActor('camera', { name: 'Cam' })

  it('leaves its actors alone until it is played', () => {
    const run = host([box, camera])
    createSequencePlayer('Intro', cinematic(box, camera), run.host).step(0.5)
    expect(run.objects.get(box.id)?.position.set).not.toHaveBeenCalled()
  })

  it('moves its actors along the keys, and lends the world its camera while a cut is on air', () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    player.handle.play()
    player.step(0.5)
    expect(run.objects.get(box.id)?.position.set).toHaveBeenLastCalledWith(2.5, 0, 0)
    expect(run.world.camera).toBe(run.gameEye)
    player.step(0.75)
    expect(run.world.camera).not.toBe(run.gameEye)
    expect(run.emitted).toEqual([])
    player.step(0.5)
    expect(run.emitted).toEqual([['OpenDoor', null]])
  })

  it('ends on its last pose, gives the camera back and says it finished', () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    const finished = vi.fn()
    player.handle.onFinished(finished)
    player.handle.play()
    player.step(1.5)
    player.step(1)
    expect(player.handle.playing).toBe(false)
    expect(player.handle.time).toBe(2)
    expect(run.world.camera).toBe(run.gameEye)
    expect(finished).toHaveBeenCalledOnce()
    expect(run.emitted.at(-1)).toEqual(['SequenceFinished', { sequence: 'Intro' }])
  })

  it('goes round the range when it loops, and jumps where a seek sends it', () => {
    const run = host([box, camera])
    const player = createSequencePlayer(
      'Intro',
      { ...cinematic(box, camera), loop: true },
      run.host,
    )
    player.handle.play()
    player.step(2.5)
    expect(player.handle.time).toBeCloseTo(0.5)
    player.handle.pause()
    player.handle.seek(1.2)
    player.step(0.1)
    expect(player.handle.time).toBeCloseTo(1.2)
    player.handle.stop()
    expect(player.handle.time).toBe(0)
    expect(run.world.camera).toBe(run.gameEye)
  })

  it('writes the last frame a seek to the end asks for, paused or stopped', () => {
    const run = host([box, camera])
    const player = createSequencePlayer('Intro', cinematic(box, camera), run.host)
    player.handle.play()
    player.step(1.5)
    expect(run.world.camera).not.toBe(run.gameEye)
    player.handle.pause()
    player.handle.seek(player.handle.duration)
    player.step(0)
    expect(run.objects.get(box.id)?.position.set).toHaveBeenLastCalledWith(10, 0, 0)
    // The cut ends with the range: at its end the game's own eye draws again.
    expect(run.world.camera).toBe(run.gameEye)
    player.handle.stop()
    player.step(0)
    player.handle.seek(99)
    player.step(0)
    expect(player.handle.time).toBe(2)
    expect(run.objects.get(box.id)?.position.set).toHaveBeenLastCalledWith(10, 0, 0)
  })

  it('builds the actors it carries at its first play, and takes them away when it stops', () => {
    const run = host([camera])
    const object = fakeObject()
    const remove = vi.fn()
    const spawn = vi.fn((actor: Actor) => ({ actor, object, remove }))
    const carried = spawnActors(cinematic(box, camera), [box])
    const player = createSequencePlayer('Intro', carried, { ...run.host, spawn })
    player.step(0.5)
    expect(spawn).not.toHaveBeenCalled()
    player.handle.play()
    player.step(0.5)
    expect(spawn).toHaveBeenCalledOnce()
    expect(object.position.set).toHaveBeenLastCalledWith(2.5, 0, 0)
    player.handle.stop()
    expect(remove).toHaveBeenCalledOnce()
  })

  it('plays its sub-sequences on their own clocks, their events on its own', () => {
    const run = host([box, camera])
    const master = putSub(
      { ...emptySequence('cinematic', 'level'), end: 4 * SECOND },
      { id: 'shot', path: 'Video/Shot.otio', start: 2 * SECOND, duration: 2 * SECOND, offset: 0 },
    )
    const shot = cinematic(box, camera)
    const lookup = (path: string) => (path === 'Video/Shot.otio' ? shot : null)
    const player = createSequencePlayer('Master', master, run.host, {
      lookup,
      path: 'Video/M.otio',
    })
    player.handle.play()
    player.step(2.5)
    expect(run.objects.get(box.id)?.position.set).toHaveBeenLastCalledWith(2.5, 0, 0)
    player.step(1)
    expect(run.emitted).toEqual([['OpenDoor', null]])
  })

  it('keeps time with its sounds through a frame longer than the game steps', () => {
    const run = host([box, camera])
    // The sound's clock, in seconds; null while a paused game holds it.
    let heard: number | null = 30
    const sounds = { sync: vi.fn(), stop: vi.fn(), now: () => heard }
    const player = createSequencePlayer('Intro', cinematic(box, camera), {
      ...run.host,
      sounds: () => sounds,
    })
    player.handle.play()
    heard = 30.5
    // Half a second went by, which the game clamps to a tenth.
    player.step(0.1)
    expect(player.handle.time).toBeCloseTo(0.5)
    heard = null
    player.step(0.25)
    expect(player.handle.time).toBeCloseTo(0.75)
  })
})

describe("a sequence's Skeletal Animation track in the game", () => {
  const hero = createActor('model', { name: 'Hero' })

  function animated() {
    const base = { ...emptySequence('cinematic', 'level'), end: 3 * SECOND }
    const made = ensureAnimTrack(base, hero, ids)
    const sequence = putSection(made.sequence, made.trackId, made.laneId, {
      id: 'walk',
      clip: 'Animations/Walk.glb',
      start: SECOND,
      duration: SECOND,
      offset: 0,
      playRate: 1,
      loop: true,
      fadeIn: 0,
      fadeOut: 0,
    })
    const inputs: unknown[] = []
    const run = host([hero])
    const bound = run.host.bound
    run.host.bound = id => {
      const found = bound(id)
      return found && { ...found, animate: input => void inputs.push(input) }
    }
    return { player: createSequencePlayer('Intro', sequence, run.host), inputs }
  }

  it("hands the model its lanes at the sequence's head, frame by frame", () => {
    const { player, inputs } = animated()
    player.handle.play()
    player.step(0.5)
    player.step(0.75)
    expect(inputs).toEqual([
      { lanes: expect.any(Array), time: SECOND / 2 },
      { lanes: expect.any(Array), time: 1.25 * SECOND },
    ])
  })

  it('gives the model its own animation back when it stops', () => {
    const { player, inputs } = animated()
    player.handle.play()
    player.step(0.5)
    player.handle.stop()
    expect(inputs.at(-1)).toBeNull()
  })
})
