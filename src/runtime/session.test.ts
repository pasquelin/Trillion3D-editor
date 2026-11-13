import type { LoadedModel, Object3D, World } from 'trillion3d'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor, ActorOf } from '@/model/level'
import { Project } from '@/model/project'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { compiledModel, testEngine as engine } from '@/testing/engine-fixtures'
import { ownOf } from './actors'
import { playedLevel } from './gameSettings'
import type { SequencePlayerHost } from './sequencePlayer'
import { startSession, type SessionHost } from './session'

/**
 * A run of a level on a world that outlives it: what it made goes with it, whether it ends or its
 * start fails, and what its scripts destroy is not kept. The sky, the terrain, the rig, the sounds
 * and the other parts that draw or play are faked; each says when it is let go.
 */

const run = vi.hoisted(() => {
  const state = {
    /** The parts let go, in the order they were. */
    gone: [] as string[],
    /** The part that refuses to be made: the start fails there. */
    refused: null as string | null,
    /** The joint the constraints made. */
    joint: { joint: 'hinge' },
    /** What the run hands its sequences: their spawnables are built and taken away through it. */
    sequences: null as SequencePlayerHost | null,
    /** The actors the run's sounds hear: its own list. */
    actors: null as (() => Iterable<{ id: string }>) | null,
    /** Where the foliage reads the eye. */
    eye: null as (() => unknown) | null,
  }
  /** A fake's let-go, said by name. */
  const said = (name: string) => () => void state.gone.push(name)
  /** Throws where the test refuses `name`. */
  const made = (name: string) => {
    if (state.refused === name) throw new Error(`${name} refused`)
  }
  return { state, said, made }
})

vi.mock('./sky/levelSky', () => ({
  createLevelSky: () => ({ apply: () => {}, dispose: run.said('sky') }),
}))
vi.mock('./post', () => ({
  createPost: () => ({ apply: () => [], undo: run.said('post'), handle: {} }),
}))
vi.mock('./terrainSync', () => ({
  createWorldLayersSync: () => ({
    sync: () => {},
    ready: async () => {},
    dispose: run.said('landscape'),
    scatter: { onPlaced: () => run.said('scatter') },
  }),
}))
vi.mock('./foliageSurface', async importOriginal => ({
  ...(await importOriginal<typeof import('./foliageSurface')>()),
  createFoliageSurface: (_root: unknown, host: { eye: () => unknown }) => {
    run.state.eye = host.eye
    return { sync: () => {}, draw: () => {}, frame: () => {}, dispose: run.said('foliage') }
  },
}))
vi.mock('./grassField', () => ({
  createGrassField: () => ({ sync: () => {}, update: () => null }),
}))
vi.mock('./joints', () => ({
  makeJoints: () => [run.state.joint],
}))
vi.mock('./vehicle', () => ({
  makeVehicles: (
    _engine: unknown,
    _world: unknown,
    actors: readonly Actor[],
    objectOf: (id: string) => Object3D | null,
  ) => {
    run.made('vehicles')
    /** Each wheel's car: a car is given back with its wheels, which it destroys (`vehicle.ts`). */
    const wheels = new Map(
      actors.flatMap(actor => (actor.name.startsWith('Wheel') ? [[actor.id, actor.parentId]] : [])),
    )
    const wreck = (car: string | null) => {
      for (const [id, of] of wheels)
        if (car === null || of === car) {
          wheels.delete(id)
          objectOf(id)?.destroy()
        }
    }
    return {
      remove: (id: string) => wreck(id),
      dispose: () => {
        run.said('vehicles')()
        wreck(null)
      },
    }
  },
}))
vi.mock('./character', () => ({
  createPlayerRig: () => ({
    distanceTo: () => 0,
    pawn: null,
    handle: {},
    step: () => {},
    readingOf: () => null,
    feet: () => null,
    height: 1.8,
    dispose: run.said('rig'),
  }),
}))
vi.mock('./particles/gameEffects', () => ({
  createGameEffects: () => ({ step: () => {}, dispose: run.said('effects') }),
}))
vi.mock('./audio/sessionSounds', () => ({
  createSessionSounds: (deps: { actors: () => Iterable<{ id: string }> }) => {
    run.state.actors = deps.actors
    return {
      api: { audio: {} },
      readings: () => [],
      bus: () => null,
      step: () => {},
      dispose: run.said('sounds'),
    }
  },
}))
vi.mock('./sequences', async importOriginal => ({
  ...(await importOriginal<typeof import('./sequences')>()),
  createGameSequences: (_modules: unknown, _level: unknown, host: SequencePlayerHost) => {
    run.state.sequences = host
    return { find: () => null, step: () => {}, dispose: run.said('sequences') }
  },
}))
vi.mock('./animator', () => ({
  createAnimators: () => ({
    step: () => {},
    adopt: () => () => {},
    sequenceModel: () => null,
    control: () => null,
    dispose: run.said('animators'),
  }),
}))
vi.mock('./ragdolls', () => ({
  createRagdolls: () => ({
    step: () => {},
    adopt: () => () => {},
    control: () => null,
    dispose: run.said('ragdolls'),
  }),
}))

const PROJECT = Project.parse({
  format: 't3d-project',
  version: 1,
  id: 'leaks',
  name: 'Leaks',
  description: '',
  startLevel: 'Scenes/Main.scene.json',
  created: 1,
  template: 'blank',
})

type Hook = Parameters<World['onFrame']>[0]
// `as`: only the verdict of a frame's metrics is read (`freeAfterFrame`).
const DRAWN = { metrics: { frameVerdict: 'still' } } as unknown as Parameters<Hook>[0]

/** A world as a run reaches it once its parts are faked: its scene is the engine's own, its frames
 *  sent by the test, each one drawn. */
function world() {
  const scene = new engine.Scene()
  const frames = new Set<Hook>()
  const removed: unknown[] = []
  const camera = {
    getWorldPosition: vi.fn((out?: object) => out ?? { x: 0, y: 0, z: 0 }),
  }
  const held = {
    scene,
    camera,
    physics: {
      gravity: { x: 0, y: 0, z: 0 },
      add: () => {},
      remove: (item: unknown) => void removed.push(item),
    },
    quality: { get: () => undefined },
    onFrame: (hook: Hook) => {
      frames.add(hook)
      return () => void frames.delete(hook)
    },
    invalidate: () => {},
  }
  const frame = () => [...frames].forEach(hook => hook(DRAWN))
  // `as`: the members a run reaches of a world once its sky, terrain, rig and sounds are faked.
  return { world: held as unknown as World, scene, frames, frame, removed, camera }
}

function hostOf(world: World): SessionHost {
  const host = {
    engine,
    world,
    assets: NO_ASSETS,
    scripts: { load: async () => ({}) },
    input: {},
    ui: {},
    gui: {
      begin: () => run.made('gui'),
      end: run.said('gui'),
    },
    log: () => {},
    data: {},
    saved: {},
    restart: () => {},
    loadScene: () => {},
    newGame: () => {},
    paused: () => false,
    pause: () => {},
    wanted: () => true,
  }
  // `as`: the input, the interfaces, the data and the saved values no actor of these levels reads.
  return host as unknown as SessionHost
}

const levelOf = (...actors: Actor[]) =>
  playedLevel(PROJECT, { ...emptyLevel('Test'), actors: [...actors] })

async function started(held: World, ...actors: Actor[]) {
  const session = await startSession(hostOf(held), levelOf(...actors))
  if (!session) throw new Error('the run was let go')
  return session
}

function statue(name = 'Statue'): ActorOf<'model'> {
  const made = createActor('model', { name })
  if (made.kind !== 'model') throw new Error('a model actor')
  return { ...made, source: 'Models/statue.t3d' }
}

const box = (name = 'Crate') => createActor('mesh', { name, shape: 'box' })

/** The own material of the last mesh `made` saw built, its dispose heard. */
function lastMaterial(made: { mock: { results: { value: unknown }[] } }) {
  // `as`: `engine.object.mesh` hands back a mesh.
  const mesh = made.mock.results.at(-1)?.value as Object3D | undefined
  const material = mesh && ownOf(mesh)
  if (!material) throw new Error('a mesh wearing its own material')
  return { mesh, freed: vi.spyOn(material, 'dispose') }
}

afterEach(() => {
  run.state.gone = []
  run.state.refused = null
  run.state.sequences = null
  run.state.actors = null
  run.state.eye = null
  vi.restoreAllMocks()
})

describe('a run that ends', () => {
  it('takes its joints out of the world', async () => {
    const held = world()
    const session = await started(held.world)
    expect(held.removed).toEqual([])
    session.dispose()
    expect(held.removed).toEqual([run.state.joint])
  })

  // Its level's meshes were destroyed with their own materials held: a restart, or a scene loaded
  // on the same world, kept every one of them and its pictures.
  it("frees each level mesh's own material, after the world's next frame", async () => {
    const held = world()
    const meshes = vi.spyOn(engine.object, 'mesh')
    const session = await started(held.world, box())
    const { mesh, freed } = lastMaterial(meshes)

    session.dispose()
    expect(mesh._alive).toBe(false)
    expect(freed).not.toHaveBeenCalled()
    held.frame()
    expect(freed).toHaveBeenCalledOnce()
  })

  it('lets go of a car whose wheels went with it, at its end or destroyed before', async () => {
    const held = world()
    const meshes = vi.spyOn(engine.object, 'mesh')
    const car = box('Car')
    const session = await started(held.world, car, { ...box('Wheel'), parentId: car.id })
    const wheel = lastMaterial(meshes)

    session.dispose()
    expect(held.scene.children).toEqual([])
    held.frame()
    expect(wheel.freed).toHaveBeenCalledOnce()

    const again = await started(held.world, car, { ...box('Wheel'), parentId: car.id })
    again.game.find('Car')?.destroy()
    again.step(1 / 60)
    again.dispose()
    expect(held.scene.children).toEqual([])
  })

  it('reads the eye into one vector, frame after frame', async () => {
    const held = world()
    await started(held.world)
    for (let frame = 0; frame < 2; frame++) {
      held.frame()
      run.state.eye?.()
    }
    const into = held.camera.getWorldPosition.mock.calls.map(([out]) => out)
    expect(into).toHaveLength(4)
    expect(into[0]).toBeDefined()
    expect(new Set(into).size).toBe(1)
  })
})

describe('a run whose start fails', () => {
  it('lets go of every part it made, as a run that ends does', async () => {
    const ended = world()
    ;(await started(ended.world)).dispose()
    const atEnd = [...run.state.gone]
    run.state.gone = []

    const failed = world()
    run.state.refused = 'gui'
    await expect(started(failed.world)).rejects.toThrow('gui refused')
    expect(run.state.gone).toEqual(atEnd)
    expect(failed.frames.size).toBe(0)
    expect(failed.scene.children).toEqual([])
    expect(failed.removed).toEqual([run.state.joint])
  })

  it('takes away what was made before the part that refused, and says that refusal', async () => {
    const failed = world()
    run.state.refused = 'vehicles'
    await expect(started(failed.world)).rejects.toThrow('vehicles refused')
    expect(run.state.gone).toEqual(
      expect.arrayContaining(['post', 'sky', 'landscape', 'scatter', 'foliage']),
    )
    expect(run.state.gone).not.toContain('rig')
    expect(failed.frames.size).toBe(0)
    expect(failed.scene.children).toEqual([])
    expect(failed.removed).toEqual([run.state.joint])
  })
})

describe('what the scripts destroy', () => {
  it('a level model goes with the run, what it loaded included', async () => {
    const held = world()
    const { model } = compiledModel()
    vi.spyOn(held.scene, 'load').mockResolvedValue(model)
    const session = await started(held.world, statue())
    await vi.waitFor(() => expect(model.parent).not.toBeNull())

    session.game.find('Statue')?.destroy()
    session.dispose()
    // Destroyed itself or with a node above it.
    expect(model._alive).toBe(false)
  })

  it('a spawn is forgotten at the frame’s end, its material freed, the next named on', async () => {
    const held = world()
    const session = await started(held.world)
    const meshes = vi.spyOn(engine.object, 'mesh')
    const names: string[] = []
    const ids: string[] = []
    for (let shot = 0; shot < 3; shot++) {
      const box = session.game.spawn('box')
      names.push(box.name)
      ids.push(box.id)
      box.destroy()
      session.step(1 / 60)
    }
    expect(names).toEqual(['Box', 'Box 2', 'Box 3'])
    const standing = [...(run.state.actors?.() ?? [])].map(actor => actor.id)
    expect(standing.filter(id => ids.includes(id))).toEqual([])

    const ball = session.game.spawn('sphere')
    const { freed } = lastMaterial(meshes)
    ball.destroy()
    // Read in the frame it fell: its handle still answers.
    expect(ball.getPosition()).toEqual([0, 0.5, 0])
    session.step(1 / 60)
    // Its handle answers after it too: the run keeps no node of it, but does not destroy it.
    expect(ball.getPosition()).toEqual([0, 0.5, 0])
    held.frame()
    expect(freed).toHaveBeenCalledOnce()
  })

  it('a spawn named on never takes the name of an actor still standing', async () => {
    const held = world()
    const session = await started(held.world, box('Box'))
    const twin = session.game.spawn('box', { name: 'Box' })
    twin.destroy()
    session.step(1 / 60)
    expect(session.game.spawn('box').name).toBe('Box 2')
  })
})

describe('what a sequence spawned', () => {
  it('is destroyed with what it loaded once taken away, a model landing after included', async () => {
    const held = world()
    const early = compiledModel()
    const late = compiledModel()
    let land: (model: LoadedModel) => void = () => {}
    const loads = vi
      .spyOn(held.scene, 'load')
      .mockResolvedValueOnce(early.model)
      .mockImplementationOnce(() => new Promise(resolve => (land = resolve)))
    await started(held.world)
    const spawn = run.state.sequences?.spawn
    if (!spawn) throw new Error('the run builds what a sequence carries')

    const landed = spawn(statue('Early'))
    await vi.waitFor(() => expect(early.model.parent).not.toBeNull())
    landed?.remove()
    await vi.waitFor(() => expect(early.model._alive).toBe(false))

    const coming = spawn(statue('Late'))
    await vi.waitFor(() => expect(loads).toHaveBeenCalledTimes(2))
    coming?.remove()
    // Hung at the scene's root as it lands, as `scene.load` hangs it.
    held.scene.add(late.model)
    land(late.model)
    await vi.waitFor(() => expect(late.model._alive).toBe(false))
    expect(held.scene.children).not.toContain(late.model)
  })

  // Its node was destroyed with its own material held.
  it('frees its own material once taken away, after the next frame', async () => {
    const held = world()
    await started(held.world)
    const spawn = run.state.sequences?.spawn
    if (!spawn) throw new Error('the run builds what a sequence carries')
    const meshes = vi.spyOn(engine.object, 'mesh')
    const spawned = spawn(box())
    const { freed } = lastMaterial(meshes)

    spawned?.remove()
    expect(freed).not.toHaveBeenCalled()
    held.frame()
    expect(freed).toHaveBeenCalledOnce()
  })
})
