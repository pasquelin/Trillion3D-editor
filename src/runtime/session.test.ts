import type { ActorHandle } from '@game'
import type { Camera, LoadedModel, Material, Mesh, Object3D, Texture, World } from 'trillion3d'
import { afterEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { patchedActor } from '@/model/edits'
import { createActor, createComponent, emptyLevel } from '@/model/factory'
import type { Actor, ActorOf } from '@/model/level'
import { newMaterial } from '@/model/materialAsset'
import { Project } from '@/model/project'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { compiledModel, testEngine as engine } from '@/testing/engine-fixtures'
import { NO_WORLD } from '@/testing/world-fixtures'
import { ownOf } from './actors'
import { createAnimators } from './animator'
import { isMesh } from './meshes'
import { playedLevel } from './gameSettings'
import { createLevelSync } from './levelSync'
import { wornMaterial } from './materialFiles'
import type { createPlayerRig, RigControls } from './character'
import type { SequencePlayerHost } from './sequencePlayer'
import type { GuiBridge } from './ui/guiLayer'
import type { SceneSequences, SequenceStage } from './sequences'
import { startSession, type Session, type SessionHost } from './session'

/**
 * A run of a level on a world that outlives it: what it made goes with it, whether it ends or its
 * start fails, and what its scripts destroy is not kept. The sky, the terrain, the rig, the sounds
 * and the other parts that draw or play are faked; each says when it is let go.
 */

/** What the fakes tell the tests. */
type RunState = {
  /** The parts let go, in the order they were. */
  gone: string[]
  /** The part that refuses to be made: the start fails there. */
  refused: string | null
  /** The part that throws as it is let go. */
  breaks: string | null
  /** The joint the constraints made. */
  joint: { joint: string }
  /** What the run hands its sequences: their spawnables are built and taken away through it. */
  sequences: SequencePlayerHost | null
  /** The scene's sequence players, and what they do to the game while they play. */
  sequencePlayers: { scene: SceneSequences; stage: SequenceStage } | null
  /** Told as the scene's sequences begin (`start`). */
  begun: (() => void) | null
  /** Each play begun anew (`launch`): the sequence named, the settings given, who asked it. */
  launched: [name: string, options: unknown, who: string | undefined][]
  /** What the rig reads of the player's controls. */
  rigInput: RigControls['input'] | null
  /** What the rig was told of a sequence holding its avatar, in order. */
  rigHolds: boolean[]
  /** How many times the rig was told the world's camera changed. */
  rigViewed: number
  /** The body the rig plays: none unless a test gives one. */
  rigAvatar: { visible: boolean; userData: Record<string, unknown>; parent: null } | null
  /** The actors the run's sounds hear: its own list. */
  actors: (() => Iterable<{ id: string }>) | null
  /** Where the foliage reads the eye. */
  eye: (() => unknown) | null
  /** The names of the actors the ragdolls were handed as edited while the run plays, in order. */
  tuned: string[]
}

const run = vi.hoisted(() => {
  const state: RunState = {
    gone: [],
    refused: null,
    breaks: null,
    joint: { joint: 'hinge' },
    sequences: null,
    sequencePlayers: null,
    begun: null,
    launched: [],
    rigInput: null,
    rigHolds: [],
    rigViewed: 0,
    rigAvatar: null,
    actors: null,
    eye: null,
    tuned: [],
  }
  /** A fake's let-go, said by name; or thrown, where the test breaks `name`. */
  const said = (name: string) => () => {
    if (state.breaks === name) throw new Error(`${name} broke`)
    state.gone.push(name)
  }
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
// The engine's own vehicles, on a world whose physics only notes what it is handed.
vi.mock('./vehicle', async importOriginal => {
  const { makeVehicles } = await importOriginal<typeof import('./vehicle')>()
  return {
    makeVehicles: (...made: Parameters<typeof makeVehicles>) => {
      run.made('vehicles')
      const vehicles = makeVehicles(...made)
      return {
        ...vehicles,
        dispose: () => {
          run.said('vehicles')()
          vehicles.dispose()
        },
      }
    },
  }
})
vi.mock('./character', () => ({
  createPlayerRig: (...made: Parameters<typeof createPlayerRig>) => {
    run.state.rigInput = made[4].input
    let disposed = false
    return {
      // A rig let go reads a body and a camera given back: it refuses to measure.
      distanceTo: () => {
        if (disposed) throw new Error('rig let go')
        return 0
      },
      avatar: run.state.rigAvatar,
      handle: {},
      step: () => {},
      hold: (held: boolean) => void run.state.rigHolds.push(held),
      viewed: () => void (run.state.rigViewed += 1),
      readingOf: () => null,
      feet: () => null,
      height: 1.8,
      dispose: () => {
        run.said('rig')()
        disposed = true
      },
    }
  },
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
  createGameSequences: (
    _modules: unknown,
    scene: SceneSequences,
    stage: SequenceStage,
    host: SequencePlayerHost,
  ) => {
    run.state.sequences = host
    run.state.sequencePlayers = { scene, stage }
    return {
      find: () => null,
      launch: (name: string, options: unknown, who?: string) => {
        run.state.launched.push([name, options, who])
        return null
      },
      triggers: new Set(),
      entered: () => {},
      start: () => run.state.begun?.(),
      step: () => {},
      dispose: run.said('sequences'),
    }
  },
}))
vi.mock('./animator', async importOriginal => ({
  ...(await importOriginal<typeof import('./animator')>()),
  createAnimators: vi.fn(() => ({
    step: () => {},
    adopt: () => run.said('animated spawn'),
    sequenceModel: () => null,
    control: () => null,
    dispose: run.said('animators'),
  })),
}))
vi.mock('./ragdolls', () => ({
  createRagdolls: () => ({
    step: () => {},
    adopt: () => run.said('ragdoll spawn'),
    control: () => null,
    tune: (actors: readonly { name: string }[]) =>
      void run.state.tuned.push(...actors.map(actor => actor.name)),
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

const settle = () => new Promise(resolve => setTimeout(resolve, 0))
// `as`: only the verdict of a frame's metrics is read (`freeAfterFrame`).
const DRAWN = { metrics: { frameVerdict: 'still' } } as unknown as Parameters<Hook>[0]

/** A world as a run reaches it once its parts are faked: its scene is the engine's own, its frames
 *  sent by the test, each one drawn. */
function world() {
  const scene = new engine.Scene()
  const frames = new Set<Hook>()
  const added: unknown[] = []
  const removed: unknown[] = []
  const camera = {
    getWorldPosition: vi.fn((out?: object) => out ?? { x: 0, y: 0, z: 0 }),
  }
  const held = {
    scene,
    camera,
    physics: {
      gravity: { x: 0, y: 0, z: 0 },
      add: (item: unknown) => void added.push(item),
      remove: (item: unknown) => void removed.push(item),
    },
    onFrame: (hook: Hook) => {
      frames.add(hook)
      return () => void frames.delete(hook)
    },
    invalidate: () => {},
    controls: { enabled: true, lookSpeed: 0.004 },
  }
  const frame = () => [...frames].forEach(hook => hook(DRAWN))
  // `as`: the members a run reaches of a world once its sky, terrain, rig and sounds are faked.
  return { world: held as unknown as World, scene, frames, frame, added, removed, camera }
}

/** A host on `world`, with what a test sets of its own. */
function hostOf(world: World, own: Partial<SessionHost> = {}): SessionHost {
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
    openScene: () => {},
    newGame: () => {},
    paused: () => false,
    pause: () => {},
    wanted: () => true,
  }
  // `as`: the input, the interfaces, the data and the saved values no actor of these levels reads.
  return { ...(host as unknown as SessionHost), ...own }
}

const levelOf = (...actors: Actor[]) =>
  playedLevel(PROJECT, { ...emptyLevel('Test'), actors: [...actors] })

async function started(held: World, ...actors: Actor[]) {
  const session = await startSession(hostOf(held), levelOf(...actors))
  if (!session) throw new Error('the run was let go')
  return session
}

/** A frame of the game: its step, then the world's frame drawn, which ends it. */
function played(session: Session, held: { frame(): void }) {
  session.step(1 / 60)
  held.frame()
}

function statue(name = 'Statue'): ActorOf<'model'> {
  const made = createActor('model', { name })
  if (made.kind !== 'model') throw new Error('a model actor')
  return { ...made, source: 'Models/statue.t3d' }
}

const box = (name = 'Crate') => createActor('mesh', { name, shape: 'box' })

/** A car the engine makes, and its four wheels: its children named `Wheel 1` to `Wheel 4`. */
function carOnWheels() {
  const made = createActor('mesh', { name: 'Car', shape: 'box' })
  if (made.kind !== 'mesh') throw new Error('a mesh actor')
  const names = ['Wheel 1', 'Wheel 2', 'Wheel 3', 'Wheel 4']
  const car: Actor = {
    ...made,
    physics: 'dynamic',
    engine: { vehicle: { kind: 'car', wheels: names } },
  }
  const [front, ...others] = names.map(name => ({ ...box(name), parentId: car.id }))
  if (!front) throw new Error('a wheel')
  return { car, front, wheels: [front, ...others] }
}

/** A rectangle light under `parentId`, multiplied by a picture it reads for itself. */
function windowLight(parentId: string): ActorOf<'light'> {
  const made = createActor('light', { light: 'rectArea' })
  if (made.kind !== 'light') throw new Error('a light actor')
  return { ...made, sourceTexture: 'Images/Window.png', parentId }
}

/** Every picture read from now on, its dispose heard. */
function pictures() {
  const freed: MockInstance<Texture['dispose']>[] = []
  vi.spyOn(engine.loader, 'texture').mockImplementation(async () => {
    const texture = engine.texture.data(new Uint8Array(4), 1, 1)
    freed.push(vi.spyOn(texture, 'dispose'))
    return texture
  })
  return freed
}

/** The own material of the last mesh `made` saw built, its dispose heard. */
function lastMaterial(made: { mock: { results: { value: unknown }[] } }) {
  // `as`: `engine.object.mesh` hands back a mesh.
  const mesh = made.mock.results.at(-1)?.value as Object3D | undefined
  const material = mesh && ownOf(mesh)
  if (!material) throw new Error('a mesh wearing its own material')
  return { mesh, material, freed: vi.spyOn(material, 'dispose') }
}

afterEach(() => {
  run.state.gone = []
  run.state.refused = null
  run.state.breaks = null
  run.state.sequences = null
  run.state.sequencePlayers = null
  run.state.begun = null
  run.state.launched = []
  run.state.rigInput = null
  run.state.rigHolds = []
  run.state.rigViewed = 0
  run.state.rigAvatar = null
  run.state.actors = null
  run.state.eye = null
  run.state.tuned = []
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

  it('lets go of a car and its wheels, at its end or destroyed before', async () => {
    const held = world()
    const meshes = vi.spyOn(engine.object, 'mesh')
    const { car, wheels } = carOnWheels()
    const session = await started(held.world, car, ...wheels)
    const drawn = lastMaterial(meshes)
    expect(held.added).toHaveLength(1)

    session.dispose()
    expect(held.removed).toContain(held.added[0])
    expect(held.scene.children).toEqual([])
    expect(drawn.mesh._alive).toBe(false)
    held.frame()
    expect(drawn.freed).toHaveBeenCalledOnce()

    const again = await started(held.world, car, ...wheels)
    again.game.find('Car')?.destroy()
    // Gone with its car, as a player sees it.
    expect(again.game.find('Wheel 4')).toBeNull()
    again.step(1 / 60)
    again.dispose()
    expect(held.scene.children).toEqual([])
  })

  // The car destroyed its wheels, and a lamp under one with them, which never let its picture go.
  it("frees the picture of a lamp under a car's wheel", async () => {
    const held = world()
    const read = pictures()
    const { car, front, wheels } = carOnWheels()
    const session = await started(held.world, car, ...wheels, windowLight(front.id))
    expect(read).toHaveLength(1)

    session.dispose()
    held.frame()
    expect(read[0]).toHaveBeenCalledOnce()
  })

  // The first car the physics refused to give back stopped the others: they kept driving the
  // next run.
  it('takes every car out of the physics though one refuses', async () => {
    const held = world()
    const said: string[] = []
    const one = carOnWheels()
    const other = carOnWheels()
    const session = await startSession(
      hostOf(held.world, { log: (_, text) => void said.push(text) }),
      levelOf(one.car, ...one.wheels, other.car, ...other.wheels),
    )
    if (!session) throw new Error('the run was let go')
    expect(held.added).toHaveLength(2)
    vi.spyOn(held.world.physics, 'remove').mockImplementationOnce(() => {
      throw new Error('vehicle refused')
    })

    session.dispose()
    expect(held.removed).toContain(held.added[1])
    expect(said).toEqual(['Ending the run, vehicles: vehicle refused'])
  })

  it('lets go once, however many times it is ended', async () => {
    const held = world()
    const said: string[] = []
    const session = await startSession(
      hostOf(held.world, { log: (_, text) => void said.push(text) }),
      levelOf(box()),
    )
    if (!session) throw new Error('the run was let go')
    session.dispose()
    const once = [...run.state.gone]

    session.dispose()
    expect(run.state.gone).toEqual(once)
    expect(held.removed).toEqual([run.state.joint])
    expect(said).toEqual([])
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

describe('a run edited while it plays', () => {
  // Only its vehicles heard the actors edited in Details: a ragdoll kept what the run began with.
  it('hands its ragdolls the actors as edited, as it hands its vehicles', async () => {
    const held = world()
    const session = await started(held.world)
    session.tune([statue('Hero'), statue('Guard')])
    expect(run.state.tuned).toEqual(['Hero', 'Guard'])
    session.dispose()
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

  // Its root, its sky, its post and the actors built before the refusal were made outside any
  // undo: they stayed in the world, and the next Play hung a second root beside the first.
  it('lets go of what it made before an actor of its level was refused', async () => {
    const failed = world()
    const make = engine.object.mesh.bind(engine.object)
    const built: Mesh[] = []
    const freed: MockInstance<Material['dispose']>[] = []
    vi.spyOn(engine.object, 'mesh')
      .mockImplementationOnce((...made) => {
        const mesh = make(...made)
        const own = ownOf(mesh)
        if (own) freed.push(vi.spyOn(own, 'dispose'))
        built.push(mesh)
        return mesh
      })
      .mockImplementationOnce(() => {
        throw new Error('mesh refused')
      })

    await expect(started(failed.world, box('First'), box('Second'))).rejects.toThrow('mesh refused')
    expect(run.state.gone).toEqual(expect.arrayContaining(['post', 'sky']))
    expect(failed.scene.children).toEqual([])
    expect(built.map(mesh => mesh._alive)).toEqual([false])
    failed.frame()
    expect(freed).toHaveLength(1)
    expect(freed[0]).toHaveBeenCalledOnce()
  })
})

describe('a run whose letting go breaks', () => {
  // One part that threw — a joint whose body a script destroyed, a world gone first — skipped
  // every later one.
  it('lets every other part go, and says the one that broke', async () => {
    const held = world()
    const said: string[] = []
    const session = await startSession(
      hostOf(held.world, { log: (_, text) => void said.push(text) }),
      levelOf(box()),
    )
    if (!session) throw new Error('the run was let go')
    run.state.breaks = 'sky'

    session.dispose()
    expect(run.state.gone).toEqual(
      expect.arrayContaining(['post', 'landscape', 'rig', 'sounds', 'foliage', 'gui']),
    )
    expect(held.removed).toEqual([run.state.joint])
    expect(held.scene.children).toEqual([])
    expect(said).toEqual(['Ending the run, sky: sky broke'])
    // Its box's own material is freed once the next frame is drawn: nothing else hears frames.
    held.frame()
    expect(held.frames.size).toBe(0)
  })

  // The start's own failure was replaced by what broke as it was let go.
  it("rethrows the start's own failure", async () => {
    const failed = world()
    run.state.refused = 'gui'
    run.state.breaks = 'rig'
    await expect(started(failed.world)).rejects.toThrow('gui refused')
    expect(run.state.gone).toEqual(expect.arrayContaining(['vehicles', 'foliage']))
    expect(failed.removed).toEqual([run.state.joint])
    expect(failed.scene.children).toEqual([])
  })
})

describe('a run whose level objects let go badly', () => {
  // The first object that threw as it left skipped every later one: their own materials stayed
  // held, and each was destroyed with the level's root, then once more, said each time.
  it('lets every other object go, each destroyed once, and says the one that broke', async () => {
    const held = world()
    const said: string[] = []
    const { model, destroyed } = compiledModel()
    destroyed.mockImplementationOnce(() => {
      throw new Error('model refused')
    })
    vi.spyOn(held.scene, 'load').mockResolvedValue(model)
    const meshes = vi.spyOn(engine.object, 'mesh')
    const session = await startSession(
      hostOf(held.world, { log: (_, text) => void said.push(text) }),
      levelOf(statue(), box()),
    )
    if (!session) throw new Error('the run was let go')
    await vi.waitFor(() => expect(model.parent).not.toBeNull())
    const { mesh, freed } = lastMaterial(meshes)

    session.dispose()
    held.frame()
    expect(freed).toHaveBeenCalledOnce()
    expect(mesh._alive).toBe(false)
    expect(held.scene.children).toEqual([])
    expect(said).toEqual(['Ending the run, level: model refused'])
  })
})

describe('a run the game left while it was made', () => {
  // Its intro played while its scripts compiled, its world's frames already running: half over,
  // its camera cut gone, as the game began.
  it('begins its sequences once its scripts compiled, just before their onStart', async () => {
    const held = world()
    let compiling = false
    let compiled: () => void = () => {}
    const heard: string[] = []
    run.state.begun = () => void heard.push('sequences')
    const hello = { onStart: () => void heard.push('onStart') }
    const host = hostOf(held.world, {
      scripts: {
        load: () =>
          new Promise(resolve => {
            compiling = true
            compiled = () => resolve({ default: hello })
          }),
      },
    })
    const scripted = { ...box(), components: [createComponent('script', { source: 'Hello.ts' })] }
    const starting = startSession(host, levelOf(scripted))
    await vi.waitFor(() => expect(compiling).toBe(true))
    // The world draws while the scripts compile: the game has not begun.
    held.frame()
    expect(heard).toEqual([])

    compiled()
    const session = await starting
    expect(heard).toEqual(['sequences', 'onStart'])
    session?.dispose()
  })

  // Its interface opened and its scripts started on a game and a world that were gone.
  it('opens nothing and starts no script once the game went while its scripts compiled', async () => {
    const held = world()
    let wanted = true
    let compiling = false
    let compiled: () => void = () => {}
    const heard: string[] = []
    run.state.begun = () => void heard.push('sequences')
    const hello = {
      onStart: () => void heard.push('onStart'),
      onDestroy: () => void heard.push('onDestroy'),
    }
    const host = hostOf(held.world, {
      wanted: () => wanted,
      gui: { ...hostOf(held.world).gui, begin: () => void heard.push('gui') },
      scripts: {
        load: () =>
          new Promise(resolve => {
            compiling = true
            compiled = () => resolve({ default: hello })
          }),
      },
    })
    const scripted = { ...box(), components: [createComponent('script', { source: 'Hello.ts' })] }
    const starting = startSession(host, levelOf(scripted))
    // Its scripts are compiling.
    await vi.waitFor(() => expect(compiling).toBe(true))

    wanted = false
    compiled()
    await expect(starting).resolves.toBeNull()
    expect(heard).toEqual([])
    expect(run.state.gone).toEqual(expect.arrayContaining(['rig', 'sounds', 'foliage']))
    expect(held.scene.children).toEqual([])
    held.frame()
    expect(held.frames.size).toBe(0)
  })
})

describe('a button of an interface, clicked', () => {
  // What it does itself, no script needed: through the paths game.playSequence and a trigger's
  // door take — a step with no code, which a change of scene under way silences —, once a click,
  // and never once the run is over. Closing its interface is the interfaces' own.
  it('plays its sequence with its settings, opens its scene once, and does nothing after the run', async () => {
    const held = world()
    const heard: { bridge: GuiBridge | null; scenes: [string, string | undefined][] } = {
      bridge: null,
      scenes: [],
    }
    const host = hostOf(held.world, {
      // As the game's interfaces: their bridge let go as the run ends them.
      gui: {
        ...hostOf(held.world).gui,
        begin: (_paths, bridge) => void (heard.bridge = bridge),
        end: () => void (heard.bridge = null),
      },
      openScene: (scene, start) => void heard.scenes.push([scene, start]),
    })
    const session = await startSession(host, levelOf())
    const button = { gui: 'GUI/Menu.ui.json', name: 'Play' }
    const click = (bridge: GuiBridge | null) => {
      bridge?.click(
        {
          kind: 'playSequence',
          sequence: 'Intro',
          loop: true,
          hideHud: true,
          closeInterface: true,
        },
        button,
      )
      bridge?.click(
        { kind: 'openScene', travel: { scene: 'Scenes/House.scene.json', start: 'Door' } },
        button,
      )
      // Left naming nothing, a click does nothing.
      bridge?.click({ kind: 'playSequence' }, button)
      bridge?.click({ kind: 'openScene' }, button)
    }
    click(heard.bridge)

    // The log names the button, not a script's call, for a sequence the game lacks.
    expect(run.state.launched).toEqual([
      ['Intro', { loop: true, hideHud: true }, "button 'Play' of interface GUI/Menu.ui.json"],
    ])
    expect(heard.scenes).toEqual([['Scenes/House.scene.json', 'Door']])

    session?.dispose()
    click(heard.bridge)
    expect(run.state.launched).toHaveLength(1)
    expect(heard.scenes).toHaveLength(1)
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
      played(session, held)
    }
    expect(names).toEqual(['Box', 'Box 2', 'Box 3'])
    const standing = [...(run.state.actors?.() ?? [])].map(actor => actor.id)
    expect(standing.filter(id => ids.includes(id))).toEqual([])

    const ball = session.game.spawn('sphere')
    const { freed } = lastMaterial(meshes)
    ball.destroy()
    // Read in the frame it fell: its handle still answers.
    expect(ball.getPosition()).toEqual([0, 0.5, 0])
    played(session, held)
    // Its handle answers after it too, its node gone.
    expect(ball.getPosition()).toEqual([0, 0.5, 0])
    held.frame()
    expect(freed).toHaveBeenCalledOnce()
  })

  // Each spawn destroyed kept its node, for its handle to read, until the run ended, and each spawn
  // read every name the run gave: a shooter piled thousands of bullets.
  it('keeps nothing of a spawn once destroyed, its handle reading what it was', async () => {
    const held = world()
    const session = await started(held.world)
    const meshes = vi.spyOn(engine.object, 'mesh')
    const shots = Array.from({ length: 40 }, (_, shot) => {
      const bullet = session.game.spawn('sphere')
      const { mesh } = lastMaterial(meshes)
      bullet.setPosition(shot, 2, 3)
      bullet.setScale(2, 2, 2)
      bullet.visible = false
      bullet.destroy()
      played(session, held)
      return { bullet, mesh }
    })

    expect(shots.filter(({ mesh }) => mesh._alive)).toEqual([])
    expect(held.scene.children).toHaveLength(1)
    expect([...(run.state.actors?.() ?? [])]).toEqual([])
    expect(session.game.find('Sphere')).toBeNull()
    expect(session.game.spawn('sphere').name).toBe('Sphere 41')
    const last = shots.at(-1)?.bullet
    expect(last?.name).toBe('Sphere 40')
    expect(last?.getPosition()).toEqual([39, 2, 3])
    expect(last?.getScale()).toEqual([2, 2, 2])
    expect(last?.visible).toBe(false)
    expect(last?.distanceTo(shots.at(-2)?.bullet)).toBe(1)
    session.dispose()
  })

  // Its handle painted the material its run had freed.
  it("a spawn's handle writes nothing once it is destroyed, its material freed", async () => {
    const held = world()
    const session = await started(held.world)
    const meshes = vi.spyOn(engine.object, 'mesh')
    const ball = session.game.spawn('sphere', { color: '#ff0000' })
    const { material, freed } = lastMaterial(meshes)
    const painted = material.color.getHexString()
    ball.destroy()
    played(session, held)
    held.frame()
    expect(freed).toHaveBeenCalledOnce()

    ball.setColor('#00ff00')
    ball.setPosition(4, 4, 4)
    expect(material.color.getHexString()).toBe(painted)
    expect(ball.getPosition()).toEqual([0, 0.5, 0])
  })

  // Its file was let go by a sweep of every wearer hung in no scene, which reached another view's
  // mesh built anew and not hung yet: that one was put in without its file.
  it("a level mesh lets go of its own material file, and of no other view's", async () => {
    const files = {
      url: async (path: string) => path,
      read: async () => newMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0 }),
    }
    const wearing = (actor: Actor) => patchedActor(actor, { materialFile: 'Materials/White.mtlx' })
    const held = world()
    const meshes = vi.spyOn(engine.object, 'mesh')
    const session = await startSession(
      hostOf(held.world, { assets: files }),
      levelOf(wearing(box())),
    )
    if (!session) throw new Error('the run was let go')
    const { mesh } = lastMaterial(meshes)
    await settle()
    await settle()
    if (!isMesh(mesh) || Array.isArray(mesh.material)) throw new Error('a mesh wearing its file')
    const freed = vi.spyOn(mesh.material, 'dispose')
    const otherRoot = engine.object.group()
    new engine.Scene().add(otherRoot)
    const models = { load: () => Promise.reject(new Error('no model here')) }
    const other = createLevelSync(engine, models, otherRoot, files, {
      editor: true,
      world: NO_WORLD,
    })
    const group = createActor('group', {})
    other.sync({ ...emptyLevel('Other'), actors: [group] })

    other.sync({ ...emptyLevel('Other'), actors: [{ ...wearing(box()), id: group.id }] })
    session.game.find('Crate')?.destroy()
    played(session, held)
    await settle()
    await settle()
    // After the next frame, which may still draw it.
    expect(freed).not.toHaveBeenCalled()
    held.frame()

    expect(freed).toHaveBeenCalledOnce()
    const rebuilt = other.objectOf(group.id)
    if (!rebuilt || !isMesh(rebuilt)) throw new Error('the mesh built anew is in')
    expect(wornMaterial(rebuilt)?.path).toBe('Materials/White.mtlx')
  })

  // Its node was destroyed at once, while a contact heard earlier in its frame still named it: a
  // script reading it there threw.
  it('a spawn is read whole in the frame it fell, and given out no more after it', async () => {
    const held = world()
    const said: string[] = []
    const read: unknown[] = []
    let ball: ActorHandle | null = null
    const watcher = {
      onUpdate: () => {
        // `as`: the engine object a handle gives out, which the scripts' API leaves unknown.
        const node = ball?.object as Object3D | null | undefined
        read.push(node?.parent, node?.position.y)
      },
    }
    const session = await startSession(
      hostOf(held.world, {
        log: (_, text) => void said.push(text),
        scripts: { load: async () => ({ default: watcher }) },
      }),
      levelOf({ ...box(), components: [createComponent('script', { source: 'Watcher.ts' })] }),
    )
    if (!session) throw new Error('the run was let go')
    ball = session.game.spawn('sphere')

    ball.destroy()
    played(session, held)
    expect(read).toEqual([null, 0.5])
    expect(ball.object).toBeNull()
    session.step(1 / 60)
    expect(read).toEqual([null, 0.5, undefined, undefined])
    expect(said).toEqual([])
  })

  // Its body refused, a spawn stayed hung in the scene, in no list of the run: a ghost that
  // outlived its run.
  it('a spawn whose body the engine refuses leaves nothing behind, its script told', async () => {
    const held = world()
    const session = await started(held.world)
    const make = engine.object.mesh.bind(engine.object)
    const built: Mesh[] = []
    const freed: MockInstance<Material['dispose']>[] = []
    vi.spyOn(engine.object, 'mesh').mockImplementationOnce((...made) => {
      const mesh = make(...made)
      Object.defineProperty(mesh, 'physics', {
        get: () => null,
        set: () => {
          throw new Error('PHYSICS_REFUSED')
        },
      })
      const own = ownOf(mesh)
      if (own) freed.push(vi.spyOn(own, 'dispose'))
      built.push(mesh)
      return mesh
    })

    expect(() => session.game.spawn('box', { physics: 'dynamic' })).toThrow('PHYSICS_REFUSED')
    expect(held.scene.children).toHaveLength(1)
    expect(built.map(mesh => mesh._alive)).toEqual([false])
    expect(freed).toHaveLength(1)
    expect(freed[0]).toHaveBeenCalledOnce()
    session.dispose()
    expect(held.scene.children).toEqual([])
  })

  // The material a script put on was the one let go, which held nothing to free, and the one the
  // spawn was built in stayed held.
  it('frees the material a spawn was built in, not one a script put on it', async () => {
    const held = world()
    const session = await started(held.world)
    const meshes = vi.spyOn(engine.object, 'mesh')
    const shot = (handle: ActorHandle) => {
      const built = lastMaterial(meshes)
      // `as`: the engine object a handle gives out, which the scripts' API leaves unknown.
      const mesh = handle.object as Mesh
      mesh.material = engine.material.meshStandard({ color: '#00ff00' })
      return built.freed
    }
    const destroyed = session.game.spawn('sphere')
    const fell = shot(destroyed)
    const standing = shot(session.game.spawn('box'))

    destroyed.destroy()
    played(session, held)
    held.frame()
    expect(fell).toHaveBeenCalledOnce()
    session.dispose()
    held.frame()
    expect(standing).toHaveBeenCalledOnce()
  })

  it('a spawn named on never takes the name of an actor still standing', async () => {
    const held = world()
    const session = await started(held.world, box('Box'))
    const twin = session.game.spawn('box', { name: 'Box' })
    twin.destroy()
    played(session, held)
    expect(session.game.spawn('box').name).toBe('Box 2')
  })

  // Buried at the end of the game's step, a spawn destroyed while the game was paused — by a
  // pause menu's script — kept its node and its material until the game went on.
  it('a spawn destroyed while the game is paused is given out no more once the frame ends', async () => {
    const held = world()
    const session = await started(held.world)
    const meshes = vi.spyOn(engine.object, 'mesh')
    const ball = session.game.spawn('sphere')
    const { mesh, freed } = lastMaterial(meshes)

    ball.destroy()
    held.frame()
    expect(ball.object).toBeNull()
    expect(mesh._alive).toBe(false)
    held.frame()
    expect(freed).toHaveBeenCalledOnce()
  })

  // Buried at the end of a frame, which a paused world drawing on demand never drew: its node
  // stayed, and its handle gave it out.
  it('a spawn destroyed asks the world for the frame that buries it', async () => {
    const held = world()
    const session = await started(held.world)
    const ball = session.game.spawn('sphere')
    const asked = vi.spyOn(held.world, 'invalidate')

    ball.destroy()
    expect(asked).toHaveBeenCalled()
  })

  // The first that threw stopped the others, which kept their nodes, and stayed listed to throw
  // again at every frame.
  it('a spawn that refuses to go leaves the others buried, and is said once', async () => {
    const held = world()
    const said: string[] = []
    const session = await startSession(
      hostOf(held.world, { log: (_, text) => void said.push(text) }),
      levelOf(),
    )
    if (!session) throw new Error('the run was let go')
    const refusing = session.game.spawn('box')
    const ball = session.game.spawn('sphere')
    // `as`: the engine object a handle gives out, which the scripts' API leaves unknown.
    const node = refusing.object as Object3D
    vi.spyOn(node, 'destroy').mockImplementationOnce(() => {
      throw new Error('node refused')
    })

    refusing.destroy()
    ball.destroy()
    expect(() => played(session, held)).not.toThrow()
    expect(ball.object).toBeNull()
    expect(refusing.object).toBeNull()
    played(session, held)
    expect(said).toEqual(['Box could not be let go: node refused'])
  })

  // Buried only on a frame the world drew: a hidden page, or a stalled device, kept every spawn
  // destroyed — its node, its body, its material and its name.
  it('a spawn destroyed is buried a second after at the latest, no frame drawn', async () => {
    const held = world()
    const session = await started(held.world)
    const meshes = vi.spyOn(engine.object, 'mesh')
    vi.useFakeTimers()
    try {
      const ball = session.game.spawn('sphere')
      const { mesh } = lastMaterial(meshes)

      ball.destroy()
      vi.advanceTimersByTime(1000)
      expect(ball.object).toBeNull()
      expect(mesh._alive).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  // Every frame drawn emptied and walked the list of the fallen, though none fell.
  it("hears the world's frames only while an actor destroyed waits for one", async () => {
    const held = world()
    const session = await started(held.world, box())
    const hooks = held.frames.size

    session.game.find('Crate')?.destroy()
    expect(held.frames.size).toBe(hooks + 1)
    held.frame()
    expect(held.frames.size).toBe(hooks)
  })
})

describe('a run that ended, as a script heard late', () => {
  // A timer or a promise of a script that came due after the end built a spawn into the world,
  // which outlives the run: no one took it away.
  it('spawns nothing, the handle it gives back fallen where it was asked', async () => {
    const held = world()
    const session = await started(held.world)
    const { game } = session
    session.dispose()
    const meshes = vi.spyOn(engine.object, 'mesh')

    const late = game.spawn('box', { position: [1, 2, 3] })

    expect(meshes).not.toHaveBeenCalled()
    expect(held.scene.children).toEqual([])
    expect(late.alive).toBe(false)
    expect(late.object).toBeNull()
    expect(late.getPosition()).toEqual([1, 2, 3])
  })

  // It read where its actor stood, a node its end had destroyed: it threw into the script.
  it('lets a destroy do nothing', async () => {
    const held = world()
    const session = await started(held.world, box())
    const crate = session.game.find('Crate')
    session.dispose()

    expect(() => crate?.destroy()).not.toThrow()
  })

  // Destroyed in the run's last frame, it waited for a burial its end called off: its handle gave
  // out the node the end destroyed.
  it('gives out no node of a spawn destroyed in its last frame', async () => {
    const held = world()
    const session = await started(held.world)
    const ball = session.game.spawn('sphere')

    ball.destroy()
    session.dispose()
    expect(ball.object).toBeNull()
  })

  // A handle measured from the player through the rig the end let go, and threw into the script.
  it('measures no player once the run ended: Infinity, the rig untouched', async () => {
    const held = world()
    const session = await started(held.world, box())
    const crate = session.game.find('Crate')
    session.dispose()
    const late = session.game.spawn('sphere')

    expect(crate?.distanceTo()).toBe(Infinity)
    expect(late.distanceTo()).toBe(Infinity)
  })

  // Its handle read the node the end destroyed, and threw into the script.
  it("lets a level actor's handle read where it stood as the run ended", async () => {
    const held = world()
    const session = await started(held.world, box())
    const crate = session.game.find('Crate')
    crate?.setPosition(1, 2, 3)

    session.dispose()
    expect(crate?.getPosition()).toEqual([1, 2, 3])
    expect(crate?.alive).toBe(false)
    expect(crate?.object).toBeNull()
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

    const landed = spawn(statue('Early'), null)
    await vi.waitFor(() => expect(early.model.parent).not.toBeNull())
    landed?.remove()
    await vi.waitFor(() => expect(early.model._alive).toBe(false))

    const coming = spawn(statue('Late'), null)
    await vi.waitFor(() => expect(loads).toHaveBeenCalledTimes(2))
    coming?.remove()
    // Hung at the scene's root as it lands, as `scene.load` hangs it.
    held.scene.add(late.model)
    land(late.model)
    await vi.waitFor(() => expect(late.model._alive).toBe(false))
    expect(held.scene.children).not.toContain(late.model)
  })

  it('is hidden by a mirror that names it, for as long as it stands', async () => {
    const held = world()
    const mirror = createActor('planarReflection')
    if (mirror.kind !== 'planarReflection') throw new Error('not a mirror')
    const crate = box()
    await started(held.world, { ...mirror, hiddenActors: [crate.id] })
    const hidden = () => {
      const found: (readonly Object3D[])[] = []
      held.scene.traverse(node => {
        // `as`: read where a node holds a mirror's settings alone.
        const { settings } = node as { settings?: { hidden?: readonly Object3D[] } }
        if (settings?.hidden) found.push(settings.hidden)
      })
      return found.flat()
    }
    const carried = run.state.sequences?.spawn?.(crate, null)
    expect(carried && hidden()).toEqual([carried?.object])
    carried?.remove()
    expect(hidden()).toEqual([])
  })

  // A part that refused to let it go — its ragdoll already let go — skipped the others and the
  // stand-in itself: hung in the scene with its model and the material file it wore.
  it('is taken away though a part of it refuses to let go, the refusal said after', async () => {
    const held = world()
    const dancer = compiledModel()
    vi.spyOn(held.scene, 'load').mockResolvedValueOnce(dancer.model)
    await started(held.world)
    const spawn = run.state.sequences?.spawn
    if (!spawn) throw new Error('the run builds what a sequence carries')
    const spawned = spawn(statue('Dancer'), null)
    await vi.waitFor(() => expect(dancer.model.parent).not.toBeNull())
    run.state.breaks = 'animated spawn'

    expect(() => spawned?.remove()).toThrow('animated spawn broke')
    expect(run.state.gone).toContain('ragdoll spawn')
    expect(spawned?.object._alive).toBe(false)
    expect(dancer.model._alive).toBe(false)
  })

  // Its node rides the one it hangs under out of the world: what its own switch stops, stops too.
  it('streams round nothing while the one it hangs under is out of the world', async () => {
    const held = world()
    const standing = new Set<object>()
    const partition = {
      addSource: (options: { object: object }) => {
        const source = { object: options.object }
        standing.add(source)
        return source
      },
      removeSource: (source: object) => standing.delete(source),
    }
    Object.assign(held.world, { partition: async () => partition })
    await started(held.world)
    const spawn = run.state.sequences?.spawn
    if (!spawn) throw new Error('the run builds what a sequence carries')
    const rig = spawn(box('Rig'), null)
    if (!rig) throw new Error('the rig built')
    const scout = {
      ...box('Scout'),
      parentId: rig.actor.id,
      components: [createComponent('streamingSource')],
    }
    const carried = spawn(scout, rig.object)
    await vi.waitFor(() => expect(standing.size).toBe(1))

    rig.presence.spawned = false
    expect(standing.size).toBe(0)
    rig.presence.spawned = true
    await vi.waitFor(() => expect(standing.size).toBe(1))
    carried?.remove()
    expect(standing.size).toBe(0)
    rig.remove()
  })

  // Its node was destroyed with its own material held.
  it('frees its own material once taken away, after the next frame', async () => {
    const held = world()
    await started(held.world)
    const spawn = run.state.sequences?.spawn
    if (!spawn) throw new Error('the run builds what a sequence carries')
    const meshes = vi.spyOn(engine.object, 'mesh')
    const spawned = spawn(box(), null)
    const { freed } = lastMaterial(meshes)

    spawned?.remove()
    expect(freed).not.toHaveBeenCalled()
    held.frame()
    expect(freed).toHaveBeenCalledOnce()
  })
})

describe('a Sequence Player of the scene', () => {
  const player = () => {
    const made = createActor('sequencePlayer', { name: 'Intro' })
    if (made.kind !== 'sequencePlayer') throw new Error('a sequence player')
    return made
  }

  it('is handed to the sequences with the avatar a Player binding plays', async () => {
    const intro = player()
    await started(world().world, intro, box())
    expect(run.state.sequencePlayers?.scene).toEqual({ players: [intro], avatar: null })
  })

  it('locks the controls, the rig’s and the look, and gives them back', async () => {
    const held = world()
    await started(held.world)
    const { stage } = run.state.sequencePlayers ?? {}
    const input = run.state.rigInput
    if (!stage || !input) throw new Error('the run hands its stage and its rig the controls')
    stage.lockControls(true)
    // The engine's controller runs on — the body falls, the pointer stays locked —, its look still.
    expect(held.world.controls.enabled).toBe(true)
    expect(held.world.controls.lookSpeed).toBe(0)
    // The rig reads the control map's actions at rest: no walk, no jump, no drive.
    expect(input.actions.axis2('move')).toEqual({ x: 0, y: 0 })
    expect(input.actions.button('jump')).toBe(false)
    expect(input.actions.axis('steer')).toBe(0)
    stage.lockControls(false)
    expect(held.world.controls.lookSpeed).toBe(0.004)
  })

  // The look speed saved as the hold began came back over the one a settings menu set meanwhile.
  it('gives back the look and the avatar only where no script changed them during the hold', async () => {
    const held = world()
    const body = { visible: true, userData: {}, parent: null }
    run.state.rigAvatar = body
    await started(held.world)
    const { stage } = run.state.sequencePlayers ?? {}
    if (!stage) throw new Error('the run hands its stage')
    stage.lockControls(true)
    stage.hideAvatar(true)
    expect(body.visible).toBe(false)
    held.world.controls.lookSpeed = 0.01
    body.visible = true
    stage.lockControls(false)
    stage.hideAvatar(false)
    expect(held.world.controls.lookSpeed).toBe(0.01)
    expect(body.visible).toBe(true)
    // Left as the hold set them, they come back as they were.
    stage.lockControls(true)
    stage.hideAvatar(true)
    stage.lockControls(false)
    stage.hideAvatar(false)
    expect(held.world.controls.lookSpeed).toBe(0.01)
    expect(body.visible).toBe(true)
  })

  it('tells the rig when a sequence holds its avatar and lets it go', async () => {
    await started(world().world)
    const { stage } = run.state.sequencePlayers ?? {}
    stage?.driveAvatar(true)
    stage?.driveAvatar(false)
    expect(run.state.rigHolds).toEqual([true, false])
  })

  it('lends the world a cut camera through the rig, which hears each change of camera', async () => {
    const held = world()
    await started(held.world)
    const view = run.state.sequences?.view
    if (!view) throw new Error('the run hands its sequences a view')
    // `as`: a camera the cut track puts on air, which only the world holds.
    const cut = {} as Camera
    view.camera = cut
    expect(held.world.camera).toBe(cut)
    expect(view.camera).toBe(cut)
    expect(run.state.rigViewed).toBe(1)
  })

  it('hides the HUD through the game, and shows it again', async () => {
    const shown: boolean[] = []
    const session = await startSession(
      hostOf(world().world, { showHud: on => void shown.push(on) }),
      levelOf(),
    )
    const { stage } = run.state.sequencePlayers ?? {}
    stage?.hideHud(true)
    stage?.hideHud(false)
    expect(shown).toEqual([false, true])
    session?.dispose()
  })
})

describe('a run whose project switches the animation off', () => {
  // `self.anim.play('Wave')` played the clip, each model asking the engine for a mixer and its
  // clips, though nothing plays while the animation is off.
  it('makes no animator: a model’s anim is still, keeps its speed, ends a clip asked once', async () => {
    vi.mocked(createAnimators).mockClear()
    const held = world()
    const walker = statue('Walker')
    const session = await startSession(hostOf(held.world, { sequences: null }), levelOf(walker))
    if (!session) throw new Error('the run was let go')
    const heard: unknown[] = []
    session.game.on('AnimationFinished', data => void heard.push(data))
    const anim = session.game.find('Walker')?.anim

    expect(createAnimators).not.toHaveBeenCalled()
    expect(anim).toMatchObject({ state: '', time: 0, playing: false, clips: [] })
    if (anim) anim.speed = 0.5
    expect(session.game.find('Walker')?.anim.speed).toBe(0.5)
    anim?.play('Wave')
    anim?.play('Jump', { loop: false })
    expect(heard).toEqual([])
    played(session, held)
    expect(heard).toEqual([{ actor: 'Walker', clip: 'Jump' }])
    played(session, held)
    expect(heard).toHaveLength(1)
    session.dispose()
  })
})
