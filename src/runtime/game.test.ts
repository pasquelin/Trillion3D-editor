// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import type { ProjectModules } from '@/engine/projectModules'
import type { Engine } from '@/engine/loadEngine'
import { dataTableTemplate } from '@/model/dataTableTemplates'
import { createActor, emptyLevel } from '@/model/factory'
import { avatarFileOf } from '@/model/avatar'
import type { Actor, Level } from '@/model/level'
import { Project } from '@/model/project'
import type { GameOptions } from './contract'
import { createGame } from './game'
import { gameSaveKey, readGameSave, savedSceneOf } from './gameSave'
import { pageContext } from './audio/pageContext'
import type { CarriedPlay } from './sequences'
import type { SessionHost } from './session'
import { reliefLayer } from '@/shared/domain/world'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { parsedProject } from '@/testing/project-fixtures'

/**
 * The game's pause (`game.pause()`): the level's steps, the world's clock and the page's sound
 * held together, a few frames let through on demand, and everything given back at the end.
 */

/** How many steps the level ran, and what the game handed it. */
const run = vi.hoisted(() => {
  const held: {
    steps: number
    /** The seconds each step of the level was given. */
    dts: number[]
    host: SessionHost | null
    /** The levels the game started, in order. */
    levels: Level[]
    /** How many runs were stopped. */
    stopped: number
    /** The eye height and the camera each run found the world with. */
    views: { eye: unknown; camera: unknown }[]
    /** What a run's start waits for once it was asked — its scripts compiling —, if anything. */
    loading: Promise<void> | null
  } = {
    steps: 0,
    dts: [],
    host: null,
    levels: [],
    stopped: 0,
    views: [],
    loading: null,
  }
  return held
})

/**
 * What the game tells `applyEngineSettings`: what the world was made with, then each write, and
 * what the world holds as they leave it (`writtenOn`).
 */
const engineSettings = vi.hoisted(() => ({
  noted: [] as unknown[],
  applied: [] as unknown[],
  held: undefined as unknown,
}))
vi.mock('@/engine/engineSettings', async importOriginal => ({
  ...(await importOriginal<typeof import('@/engine/engineSettings')>()),
  noteEngineSettings: (_world: unknown, settings: unknown) => {
    engineSettings.noted.push(settings)
    engineSettings.held = settings
    return []
  },
  applyEngineSettings: (_world: unknown, _schema: unknown, settings: unknown) => {
    engineSettings.applied.push(settings)
    engineSettings.held = settings
    return []
  },
  writtenOn: () => engineSettings.held,
}))
vi.mock('./session', () => ({
  startSession: async (host: SessionHost, level: Level) => {
    // A scene named Broken cannot start, as one whose build the engine refuses.
    if (level.name === 'Broken') throw new Error('the engine refused it')
    run.host = host
    run.levels.push(level)
    // Only the members a rig writes, of the stand-in world below.
    const view = host.world as unknown as { camera: unknown; controls: { eyeHeight: unknown } }
    run.views.push({ eye: view.controls.eyeHeight, camera: view.camera })
    // A scene named Ortho plays through an orthographic camera actor, with a shorter character
    // its rig gives back as it goes, as `character.ts` does.
    const eye = view.controls.eyeHeight
    if (level.name === 'Ortho') {
      view.camera = { projection: 'orthographic' }
      view.controls.eyeHeight = 0.8
    }
    await run.loading
    return {
      game: {},
      time: 0,
      sounds: () => [],
      step: (dt: number) => {
        run.steps += 1
        run.dts.push(dt)
      },
      dispose: () => {
        view.controls.eyeHeight = eye
        run.stopped += 1
      },
    }
  },
}))
vi.mock('./ui/guiLayer', () => ({
  createGuiLayer: () => ({
    api: {},
    load: async () => {},
    update: () => {},
    dispose: () => {},
  }),
}))
vi.mock('./hud', () => ({
  createHud: () => ({
    text: () => {},
    message: () => {},
    clear: () => {},
    update: () => {},
    dispose: () => {},
  }),
}))
vi.mock('./input', () => ({
  createInput: () => ({
    sample: () => {},
    endFrame: () => {},
    useMaps: () => {},
    dispose: () => {},
  }),
}))
vi.mock('./inputMap', async importOriginal => ({
  ...(await importOriginal<typeof import('./inputMap')>()),
  loadInputMaps: async () => ({ listed: [], maps: [] }),
}))
/** Each time the engine's film camera was asked for: how many scenes had started by then. */
const cine = vi.hoisted(() => ({ asked: new Array<number>() }))
vi.mock('@/engine/loadEngine', async importOriginal => ({
  ...(await importOriginal<typeof import('@/engine/loadEngine')>()),
  loadFilmCamera: async () => void cine.asked.push(run.levels.length),
}))
/** How many times the game read its sequence files. */
const sequenceReads = vi.hoisted(() => ({ count: 0 }))
vi.mock('./sequences', async importOriginal => ({
  ...(await importOriginal<typeof import('./sequences')>()),
  loadSequences: async () => {
    sequenceReads.count += 1
    return []
  },
}))

/** The page's audio context, as far as a pause reaches it. */
class FakeContext {
  state = 'running'
  async suspend() {
    this.state = 'suspended'
  }
  async resume() {
    this.state = 'running'
  }
}

const PROJECT = parsedProject()

type FrameHook = (frame: { delta: number; realDelta: number }) => void

function world() {
  let hook: FrameHook = () => {}
  let heard: (loading: { fault: unknown }) => void = () => {}
  // The listener as the engine makes it: what a change of scene gives back.
  const listener: {
    node: object | null
    volume: number
    paused: boolean
    timeScale: number
    maxVoices: number
    occlusionTraces: number
    hrtf: boolean
  } = {
    node: null,
    volume: 1,
    paused: false,
    timeScale: 1,
    maxVoices: 32,
    occlusionTraces: 8,
    hrtf: false,
  }
  return {
    camera: { fov: 50, near: 0.1, far: 2000, zoom: 1 },
    controls: { kind: 'none', eyeHeight: 1.6 },
    scene: {},
    clock: { paused: false, timeDilation: 1 },
    listener,
    /** One frame of the world's loop, a sixtieth of a second long. */
    frame: () => hook({ delta: 1 / 60, realDelta: 1 / 60 }),
    /** One frame of `real` seconds, of which the world lived `lived`. */
    pacedFrame: (real: number, lived: number) => hook({ delta: lived, realDelta: real }),
    /** One frame of a world whose clock stands: none of its seconds, the page's still going. */
    stoodFrame: () => hook({ delta: 0, realDelta: 1 / 60 }),
    beforeFrame(next: FrameHook) {
      hook = next
      return () => {}
    },
    invalidate: () => {},
    ready: Promise.resolve(),
    dispose: () => {},
    // Its loading, as the game hears it: a fault told through `fault`.
    loading: { fault: null },
    onLoading(next: (loading: { fault: unknown }) => void) {
      heard = next
      return () => void (heard = () => {})
    },
    fault: (fault: { code: string; message: string } | null) => heard({ fault }),
  }
}

/** The game's options on `shown`, its one world. */
const optionsOf = (
  shown: ReturnType<typeof world>,
  onPause: (paused: boolean) => void,
  documents: Pick<GameOptions, 'dataTables' | 'dataFiles'> = {},
): GameOptions => ({
  // Only the world is reached once the session, the HUD, the input and the interfaces are faked.
  engine: { createWorld: () => shown } as unknown as Engine,
  canvas: document.createElement('canvas'),
  overlay: document.createElement('div'),
  level: emptyLevel('Main'),
  assets: NO_ASSETS,
  scripts: { load: async () => ({}) },
  log: () => {},
  project: PROJECT,
  scenes: { list: async () => [], read: async () => emptyLevel('Main') },
  engineSchema: () => Promise.reject(new Error('no engine schema in these tests')),
  onPause,
  ...documents,
})

async function started(
  onPause: (paused: boolean) => void,
  documents: Pick<GameOptions, 'dataTables' | 'dataFiles'> = {},
) {
  const shown = world()
  const game = createGame(optionsOf(shown, onPause, documents))
  // Let the level start, then draw its first frame: `ready` waits for both.
  await vi.waitFor(() => expect(run.host).not.toBeNull())
  shown.frame()
  await game.ready
  return { game, frame: shown.frame, pacedFrame: shown.pacedFrame, clock: shown.clock }
}

let context: FakeContext

beforeEach(() => {
  vi.stubGlobal('AudioContext', FakeContext)
  const made = pageContext()
  // The fake above is what `pageContext` made, the page's one context.
  context = made as unknown as FakeContext
  run.steps = 0
  run.dts = []
  run.host = null
  run.levels = []
  run.stopped = 0
  run.views = []
  run.loading = null
  cine.asked = []
  engineSettings.noted = []
  engineSettings.applied = []
  engineSettings.held = undefined
})

afterEach(() => vi.unstubAllGlobals())

describe('a fault of the game’s world', () => {
  it('is said in the game’s log, once, in words and with its code', async () => {
    const shown = world()
    const said: [string, string][] = []
    const game = createGame({
      ...optionsOf(shown, () => {}),
      log: (level, text) => void said.push([level, text]),
    })
    await vi.waitFor(() => expect(run.host).not.toBeNull())
    const fault = { code: 'SCENE_UNREADABLE', message: 'The scene file is not valid' }
    shown.fault(fault)
    shown.fault(fault)
    expect(said.filter(([, text]) => text.includes('could not open'))).toEqual([
      ['error', 'The game could not open: The scene file is not valid (SCENE_UNREADABLE)'],
    ])
    game.dispose()
  })
})

describe('a game’s data', () => {
  it('is read before the level starts, and handed to its scripts', async () => {
    const reads: string[] = []
    await started(() => {}, {
      dataTables: {
        list: async () => ['Data/Items.table.json'],
        read: async path => {
          reads.push(path)
          return dataTableTemplate('items')
        },
      },
      dataFiles: { list: async () => ['Data/config.json'], read: async () => ({ speed: 3 }) },
    })
    expect(reads).toEqual(['Data/Items.table.json'])
    expect(run.host?.data.table('Items')?.keys()).toEqual(['Sword', 'Potion', 'Key'])
    expect(run.host?.data.json('config')).toEqual({ speed: 3 })
  })

  it('is empty in a game that lists none', async () => {
    await started(() => {})
    expect(run.host?.data.table('Items')).toBeUndefined()
  })
})

describe('a paused game', () => {
  it('steps nothing, holds its world’s clock and its sound, and runs the frames asked of it', async () => {
    const onPause = vi.fn()
    const { game, frame, clock } = await started(onPause)
    const before = run.steps

    game.paused = true
    frame()
    frame()
    expect(run.steps).toBe(before)
    expect(clock.paused).toBe(true)
    expect(context.state).toBe('suspended')
    expect(onPause).toHaveBeenLastCalledWith(true)

    const stepped = game.step(2)
    expect(clock.paused).toBe(false)
    frame()
    frame()
    frame()
    expect(await stepped).toBe(2)
    expect(run.steps).toBe(before + 2)
    expect(clock.paused).toBe(true)
    expect(context.state).toBe('suspended')

    game.paused = false
    frame()
    expect(run.steps).toBe(before + 3)
    expect(context.state).toBe('running')
    expect(onPause).toHaveBeenLastCalledWith(false)
    game.dispose()
  })

  it('is the one a script pauses, and gives the page its sound back when it stops', async () => {
    const onPause = vi.fn()
    const { game } = await started(onPause)

    run.host?.pause(true)
    expect(game.paused).toBe(true)
    expect(run.host?.paused()).toBe(true)
    expect(onPause).toHaveBeenLastCalledWith(true)
    expect(context.state).toBe('suspended')

    game.dispose()
    expect(context.state).toBe('running')
  })
})

describe('a scene loading', () => {
  /** A game whose first scene's start waits, as its scripts compile, until `compiled`. */
  async function loading() {
    let compiled = () => {}
    run.loading = new Promise<void>(resolve => (compiled = resolve))
    const shown = world()
    const game = createGame(optionsOf(shown, () => {}))
    await vi.waitFor(() => expect(run.host).not.toBeNull())
    return { game, shown, compiled }
  }

  // Its bodies fell, its clips and effects ran while its scripts compiled: the first frame the
  // player saw was not the scene's first moment.
  it("stands its world's time while its scripts compile, and runs it once its game begins", async () => {
    const { game, shown, compiled } = await loading()
    // The world draws meanwhile.
    shown.frame()
    expect(shown.clock.paused).toBe(true)
    expect(run.steps).toBe(0)

    compiled()
    await game.ready
    expect(shown.clock.paused).toBe(false)
    shown.frame()
    expect(run.steps).toBe(1)
    game.dispose()
  })

  it('keeps the time standing through a pause and a step asked meanwhile, then plays as paused', async () => {
    const { game, shown, compiled } = await loading()
    game.paused = true
    game.paused = false
    expect(shown.clock.paused).toBe(true)
    game.paused = true
    const stepped = game.step(1)
    expect(shown.clock.paused).toBe(true)
    shown.frame()
    shown.frame()
    expect(await stepped).toBe(1)

    compiled()
    await game.ready
    // Paused as the game begins: it stands until it is resumed.
    expect(shown.clock.paused).toBe(true)
    game.paused = false
    expect(shown.clock.paused).toBe(false)
    game.dispose()
  })
})

describe('a game’s slow motion', () => {
  it('gives the level a real frame, capped, times the dilation: a pace of 20 holds', async () => {
    const { game, pacedFrame, clock } = await started(() => {})
    clock.timeDilation = 20
    run.dts = []
    // A sixtieth of a second at 20 times, then a frame of a background tab (1 s) at 20 times.
    pacedFrame(1 / 60, 20 / 60)
    pacedFrame(1, 20)
    expect(run.dts[0]).toBeCloseTo(20 / 60)
    expect(run.dts[1]).toBeCloseTo(2)
    game.dispose()
  })
})

describe('a game of several scenes', () => {
  const MAIN = 'Scenes/Main.scene.json'
  const HOUSE = 'Scenes/Maison.scene.json'
  const scenes = (reads: string[] = []): Pick<GameOptions, 'scenes' | 'levelPath'> => ({
    levelPath: MAIN,
    scenes: {
      list: async () => [MAIN, HOUSE, 'Old/Maison 2.scene.json'],
      read: async path => {
        reads.push(path)
        return emptyLevel(path === HOUSE ? 'Maison' : 'Main')
      },
    },
  })

  async function playing(extra: Partial<GameOptions>) {
    const shown = world()
    const said: string[] = []
    const game = createGame({
      ...optionsOf(shown, () => {}),
      log: (_kind, text) => void said.push(text),
      ...extra,
    })
    await vi.waitFor(() => expect(run.host).not.toBeNull())
    shown.frame()
    await game.ready
    /** A frame ends, then what a script asked during it is done. */
    const frame = async () => {
      shown.frame()
      await vi.waitFor(() => expect(run.levels.length).toBeGreaterThan(0))
      await new Promise(resolve => setTimeout(resolve, 0))
    }
    return { game, said, frame, stoodFrame: shown.stoodFrame, shown }
  }

  it('goes to another scene by name, between two frames, at the start asked', async () => {
    const { frame } = await playing(scenes())
    run.host?.loadScene('Maison', 'Porte')
    expect(run.levels).toHaveLength(1)
    await frame()
    expect(run.stopped).toBe(1)
    expect(run.levels.map(level => level.name)).toEqual(['Main', 'Maison'])
    expect(run.levels[1]?.settings.player.start).toBe('Porte')
  })

  it("stands its world's time from the scene left to the next one's start, a pause dropped", async () => {
    const { game, shown } = await playing(scenes())
    game.paused = true
    let compiled = () => {}
    run.loading = new Promise<void>(resolve => (compiled = resolve))
    run.host?.loadScene('Maison')
    shown.stoodFrame()
    await vi.waitFor(() => expect(run.levels).toHaveLength(2))
    expect(run.stopped).toBe(1)
    expect(game.paused).toBe(false)
    expect(shown.clock.paused).toBe(true)
    shown.stoodFrame()

    compiled()
    await vi.waitFor(() => expect(shown.clock.paused).toBe(false))
    const before = run.steps
    shown.frame()
    expect(run.steps).toBe(before + 1)
    game.dispose()
  })

  it('leaves no slow motion nor listener setting behind a change of scene', async () => {
    const { frame, shown } = await playing(scenes())
    // What a script may write on the world: the clock's pace and every field of the listener.
    shown.clock.timeDilation = 0.25
    Object.assign(shown.listener, {
      node: {},
      volume: 0.3,
      paused: true,
      timeScale: 0.5,
      maxVoices: 4,
      occlusionTraces: 1,
      hrtf: true,
    })
    run.host?.loadScene('Maison')
    await frame()
    expect(shown.clock.timeDilation).toBe(1)
    expect(shown.listener).toEqual({
      node: null,
      volume: 1,
      paused: false,
      timeScale: 1,
      maxVoices: 32,
      occlusionTraces: 8,
      hrtf: false,
    })
  })

  it('gives a scene that could not start its pace back when the old one is entered', async () => {
    const { frame, shown } = await playing({
      levelPath: 'Scenes/Main.scene.json',
      scenes: {
        list: async () => ['Scenes/Main.scene.json', 'Scenes/Broken.scene.json'],
        read: async path => emptyLevel(path.includes('Broken') ? 'Broken' : 'Main'),
      },
    })
    shown.clock.timeDilation = 0.25
    shown.listener.volume = 0.3
    run.host?.loadScene('Broken')
    await frame()
    expect(run.levels.map(level => level.name)).toEqual(['Main', 'Main'])
    expect(shown.clock.timeDilation).toBe(0.25)
    expect(shown.listener.volume).toBe(0.3)
  })

  it('goes back to the scene it left though the pace cannot be written', async () => {
    const { frame, shown } = await playing({
      levelPath: 'Scenes/Main.scene.json',
      scenes: {
        list: async () => ['Scenes/Main.scene.json', 'Scenes/Broken.scene.json'],
        read: async path => emptyLevel(path.includes('Broken') ? 'Broken' : 'Main'),
      },
    })
    const node = { parent: shown.scene }
    shown.listener.node = node
    Object.defineProperty(shown.clock, 'timeDilation', {
      get: () => 0.5,
      set: () => {
        throw new TypeError('refused')
      },
    })
    run.host?.loadScene('Broken')
    await frame()
    expect(run.levels.map(level => level.name)).toEqual(['Main', 'Main'])
    expect(shown.listener.node).toBe(node)
  })

  it('does not bring back a listener node that left the scene with a failed change', async () => {
    const { frame, shown } = await playing({
      levelPath: 'Scenes/Main.scene.json',
      scenes: {
        list: async () => ['Scenes/Main.scene.json', 'Scenes/Broken.scene.json'],
        read: async path => emptyLevel(path.includes('Broken') ? 'Broken' : 'Main'),
      },
    })
    shown.listener.node = { parent: null }
    run.host?.loadScene('Broken')
    await frame()
    expect(shown.listener.node).toBeNull()
  })

  it('says a name it does not know, and leaves the scene playing', async () => {
    const { said, frame } = await playing(scenes())
    run.host?.loadScene('Grenier')
    await frame()
    expect(run.stopped).toBe(0)
    expect(run.levels).toHaveLength(1)
    expect(said.join('\n')).toContain('the game has no scene Grenier')
  })

  it('restarts the scene it is in, from its file, at the start it came in by', async () => {
    const reads: string[] = []
    const { game, frame } = await playing(scenes(reads))
    run.host?.loadScene(HOUSE, 'Porte')
    await frame()
    await game.restart()
    expect(reads).toEqual([HOUSE, HOUSE])
    expect(run.levels[2]?.settings.player.start).toBe('Porte')
  })

  it('keeps saved values across scenes, and a new game forgets them on the start scene', async () => {
    const { frame } = await playing(scenes())
    run.host?.saved.set('score', 12)
    run.host?.loadScene('Maison')
    await frame()
    expect(run.host?.saved.get('score')).toBe(12)
    run.host?.newGame()
    await frame()
    expect(run.host?.saved.get('score')).toBeUndefined()
    expect(run.levels.at(-1)?.name).toBe('Main')
  })

  it('keeps the scene the player is in for the next visit, with resume', async () => {
    const saveKey = gameSaveKey(PROJECT.id, 'game')
    try {
      const { frame } = await playing({ ...scenes(), save: readGameSave(saveKey), resume: true })
      expect(savedSceneOf(readGameSave(saveKey))).toEqual({ path: MAIN })
      run.host?.loadScene('Maison', 'Porte')
      await frame()
      expect(savedSceneOf(readGameSave(saveKey))).toEqual({ path: HOUSE, start: 'Porte' })
    } finally {
      localStorage.clear()
    }
  })

  // A switch during Play (Edit › Modules, an agent) is heard by the next scene entered.
  it('builds each scene it enters by the project’s word on the modules then', async () => {
    let word: ProjectModules = undefined
    const hilly = (name: string): Level => ({
      ...emptyLevel(name),
      world: { layers: [reliefLayer({ assetId: 'Terrain/Hills/height.exr' }, { id: 'hills' })] },
    })
    const { frame } = await playing({
      level: hilly('Main'),
      levelPath: MAIN,
      scenes: {
        list: async () => [MAIN, HOUSE],
        read: async path => hilly(path === HOUSE ? 'Maison' : 'Main'),
      },
      modules: () => word,
    })
    word = { terrain: false }
    run.host?.loadScene('Maison')
    await frame()
    word = undefined
    run.host?.loadScene('Main')
    await frame()

    expect(run.levels.map(level => level.world?.layers.length ?? 0)).toEqual([1, 0, 1])
  })

  // Begun with the animation off, which fetched no film camera: switched on since, a scene with a
  // lens could not start — its camera is the film camera's.
  it('fetches the film camera before the scene it enters once the animation is on', async () => {
    let word: ProjectModules = { animation: false }
    const { frame } = await playing({ ...scenes(), modules: () => word })
    expect(cine.asked).toEqual([])

    word = undefined
    run.host?.loadScene('Maison')
    await frame()

    expect(run.levels.map(level => level.name)).toEqual(['Main', 'Maison'])
    expect(cine.asked).toEqual([1])
  })

  it('begins at the start it is given, and restarts there', async () => {
    const { game } = await playing({ ...scenes(), start: 'Porte' })
    await game.restart()
    expect(run.levels.map(level => level.settings.player.start)).toEqual(['Porte', 'Porte'])
  })

  it('hands each scene it runs its one carry of sequences, the start sequence from its project', async () => {
    const opening = { sequence: 'Sequences/Intro.seq.json', hideHud: true }
    const project = Project.parse({ ...PROJECT, game: { startSequence: opening } })
    const { frame } = await playing({ ...scenes(), project })
    const carry = run.host?.carry
    expect(carry).toEqual({ opening, carried: [] })
    run.host?.loadScene('Maison')
    await frame()
    // The same from scene to scene: what one run takes and writes back, the next finds there.
    expect(run.levels).toHaveLength(2)
    expect(run.host?.carry).toBe(carry)
  })

  describe('the start sequence and the plays carried over', () => {
    const opening = { sequence: 'Sequences/Intro.seq.json' }
    const project = Project.parse({ ...PROJECT, game: { startSequence: opening } })
    /** A play the run before carried over, as its sequences wrote it back. */
    const carried: CarriedPlay = {
      path: 'Sequences/Music.seq.json',
      settings: { carryOver: true },
      who: 'Music',
      launched: false,
      overrides: {},
      from: MAIN,
      time: 1,
      playing: true,
      told: true,
    }
    /** The game's carry, as the first run took its start sequence and carried a play over. */
    const tookAndCarried = () => {
      const carry = run.host?.carry
      if (!carry) throw new Error('the game hands its runs a carry')
      carry.opening = null
      carry.carried = [carried]
      return carry
    }

    // A new game went on with what the last one played, and never played its start sequence.
    it('plays it as a game begins anew, not on a change of scene nor a restart', async () => {
      const { game, frame } = await playing({ ...scenes(), project })
      expect(run.host?.carry).toEqual({ opening, carried: [] })
      // Each run knows its scene: a play carried back into it plays its actors.
      expect(run.host?.scene).toBe(MAIN)
      const carry = tookAndCarried()
      run.host?.loadScene('Maison')
      await frame()
      expect(run.host?.scene).toBe(HOUSE)
      await game.restart()
      expect(carry).toEqual({ opening: null, carried: [carried] })
      run.host?.newGame()
      await frame()
      expect(run.levels.map(level => level.name)).toEqual(['Main', 'Maison', 'Maison', 'Main'])
      expect(carry).toEqual({ opening, carried: [] })
    })

    it('gives back what played on when a new game cannot start', async () => {
      const broken = 'Scenes/Broken.scene.json'
      const { frame } = await playing({
        project: { ...project, startLevel: broken },
        levelPath: MAIN,
        scenes: {
          list: async () => [MAIN, broken],
          read: async path => emptyLevel(path === broken ? 'Broken' : 'Main'),
        },
      })
      const carry = tookAndCarried()
      run.host?.newGame()
      await frame()
      expect(run.levels.map(level => level.name)).toEqual(['Main', 'Main'])
      expect(carry).toEqual({ opening: null, carried: [carried] })
    })

    it('plays none when a visit goes on with a saved game, as on the first', async () => {
      const saveKey = gameSaveKey(PROJECT.id, 'game')
      try {
        const visit = () =>
          playing({ ...scenes(), project, save: readGameSave(saveKey), resume: true })
        await visit()
        expect(run.host?.carry?.opening).toEqual(opening)
        // The first visit kept its scene: the next goes on with the game saved.
        await visit()
        expect(run.host?.carry?.opening).toBeNull()
      } finally {
        localStorage.clear()
      }
    })
  })

  it('writes what a paused game saved within a second, its world’s clock standing', async () => {
    const saveKey = gameSaveKey(PROJECT.id, 'game')
    try {
      const { game, stoodFrame } = await playing({ save: readGameSave(saveKey) })
      game.paused = true
      run.host?.saved.set('score', 7)
      for (let i = 0; i < 61; i++) stoodFrame()
      expect(readGameSave(saveKey).file?.values).toMatchObject({ score: 7 })
      game.dispose()
    } finally {
      localStorage.clear()
    }
  })

  it('builds nothing and saves nothing once stopped during a change', async () => {
    let reading = () => {}
    const held = new Promise<void>(resolve => (reading = resolve))
    const saveKey = gameSaveKey(PROJECT.id, 'game')
    try {
      const { game, frame } = await playing({
        levelPath: MAIN,
        save: readGameSave(saveKey),
        resume: true,
        scenes: {
          list: async () => [MAIN, HOUSE],
          read: async path => {
            if (path === HOUSE) await held
            return emptyLevel(path === HOUSE ? 'Maison' : 'Main')
          },
        },
      })
      run.host?.loadScene('Maison')
      await frame()
      game.dispose()
      reading()
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(run.levels).toHaveLength(1)
      expect(savedSceneOf(readGameSave(saveKey))).toEqual({ path: MAIN })
    } finally {
      localStorage.clear()
    }
  })

  it("forgets its saved values when the editor's save is cleared, and writes none back", async () => {
    const saveKey = gameSaveKey(PROJECT.id, 'play')
    try {
      const { game, frame } = await playing({ ...scenes(), save: readGameSave(saveKey) })
      run.host?.saved.set('score', 12)
      await frame()
      game.forgetSave(PROJECT.id)
      expect(run.host?.saved.get('score')).toBeUndefined()
      await frame()
      expect(localStorage.getItem(saveKey)).toBeNull()
    } finally {
      localStorage.clear()
    }
  })

  it("never records the scene in the editor's Play, which always begins on its own", async () => {
    const saveKey = gameSaveKey(PROJECT.id, 'play')
    try {
      const { frame } = await playing({ ...scenes(), save: readGameSave(saveKey) })
      run.host?.loadScene('Maison')
      await frame()
      expect(localStorage.getItem(saveKey)).toBeNull()
    } finally {
      localStorage.clear()
    }
  })

  it('lets the latest scene asked in a frame win, and says which it dropped', async () => {
    const { said, frame } = await playing(scenes())
    run.host?.loadScene('Main')
    run.host?.loadScene('Maison')
    await frame()
    expect(run.levels.map(level => level.name)).toEqual(['Main', 'Maison'])
    expect(said.join('\n')).toContain("game.loadScene('Main') is dropped")
  })

  it('runs a change asked during another once it ends', async () => {
    let reading = () => {}
    const held = new Promise<void>(resolve => (reading = resolve))
    const { game, frame } = await playing({
      levelPath: MAIN,
      scenes: {
        list: async () => [MAIN, HOUSE],
        read: async path => {
          if (path === HOUSE) await held
          return emptyLevel(path === HOUSE ? 'Maison' : 'Main')
        },
      },
    })
    run.host?.loadScene('Maison')
    await frame()
    const restarted = game.restart()
    reading()
    await restarted
    expect(run.levels.map(level => level.name)).toEqual(['Main', 'Maison', 'Maison'])
  })

  it('travels once to a scene a script asks again while it waits or is read', async () => {
    let reading = () => {}
    const held = new Promise<void>(resolve => (reading = resolve))
    const { said, frame } = await playing({
      levelPath: MAIN,
      scenes: {
        list: async () => [MAIN, HOUSE],
        read: async path => {
          if (path === HOUSE) await held
          return emptyLevel(path === HOUSE ? 'Maison' : 'Main')
        },
      },
    })
    // Twice in a frame, then again while the house is read: the scene left still runs its scripts.
    run.host?.loadScene('Maison', 'Porte')
    run.host?.loadScene('Maison', 'Porte')
    await frame()
    run.host?.loadScene('Maison', 'Porte')
    reading()
    await vi.waitFor(() => expect(run.levels).toHaveLength(2))
    await frame()
    await frame()
    expect(run.levels.map(level => level.name)).toEqual(['Main', 'Maison'])
    expect(run.stopped).toBe(1)
    expect(said.join('\n')).not.toContain('is dropped')
  })

  // Seen in review: an event opened the house; while it was read, the sequence's end opened the
  // main scene, and the player saw the house, then at once the main scene.
  it('takes a no-code step of the scene left nowhere once a change of scene is under way', async () => {
    let reading = () => {}
    const held = new Promise<void>(resolve => (reading = resolve))
    const { said, frame } = await playing({
      levelPath: MAIN,
      scenes: {
        list: async () => [MAIN, HOUSE],
        read: async path => {
          if (path === HOUSE) await held
          return emptyLevel(path === HOUSE ? 'Maison' : 'Main')
        },
      },
    })
    run.host?.openScene('Maison', 'Porte')
    await frame()
    // The scene left still plays while the house is read: its next step asks for another.
    run.host?.openScene('Main')
    reading()
    await vi.waitFor(() => expect(run.levels).toHaveLength(2))
    await frame()
    await frame()
    expect(run.levels.map(level => level.name)).toEqual(['Main', 'Maison'])
    expect(said.join('\n')).not.toContain('is dropped')
  })

  it('travels once to a scene asked by its path while it is read by its name', async () => {
    let reading = () => {}
    const held = new Promise<void>(resolve => (reading = resolve))
    const { frame } = await playing({
      levelPath: MAIN,
      scenes: {
        list: async () => [MAIN, HOUSE],
        read: async path => {
          if (path === HOUSE) await held
          return emptyLevel(path === HOUSE ? 'Maison' : 'Main')
        },
      },
    })
    run.host?.loadScene('Maison')
    await frame()
    run.host?.loadScene(HOUSE)
    reading()
    await vi.waitFor(() => expect(run.levels).toHaveLength(2))
    await frame()
    await frame()
    expect(run.levels.map(level => level.name)).toEqual(['Main', 'Maison'])
  })

  it('keeps the saved values when the start scene of a new game cannot be read', async () => {
    const { said, frame } = await playing({
      levelPath: MAIN,
      scenes: {
        list: async () => [MAIN],
        read: async () => {
          throw new Error('gone')
        },
      },
    })
    run.host?.saved.set('score', 12)
    run.host?.newGame()
    await frame()
    expect(run.host?.saved.get('score')).toBe(12)
    expect(said.join('\n')).toContain('The game could not start again')
  })

  it("writes the next scene's engine settings over what the scene left had set", async () => {
    const withBloom: Level = {
      ...emptyLevel('Main'),
      settings: {
        ...emptyLevel('Main').settings,
        engine: { values: { bloom: true }, quality: { preset: 'max' } },
      },
    }
    const { frame } = await playing({
      level: withBloom,
      levelPath: MAIN,
      scenes: {
        list: async () => [MAIN, HOUSE],
        read: async path => (path === HOUSE ? emptyLevel('Maison') : withBloom),
      },
      // Only what a scene change reads of the schema.
      engineSchema: async () => ({ objects: { physicsWorld: {} } }) as unknown as EngineSchema,
    })
    run.host?.loadScene('Maison')
    await frame()
    // Noted what the world was made with, then written what the house sets: what it leaves out
    // goes back to the engine's own in `applyEngineSettings`.
    expect(engineSettings.noted).toEqual([
      { values: { bloom: true }, quality: { preset: 'max', groups: {} }, physics: {} },
    ])
    expect(engineSettings.applied).toEqual([{ values: {}, quality: { groups: {} }, physics: {} }])
  })

  it('puts the scene that played back when the next one cannot start', async () => {
    const { said, frame } = await playing({
      levelPath: MAIN,
      scenes: {
        list: async () => [MAIN, HOUSE],
        read: async path => emptyLevel(path === HOUSE ? 'Broken' : 'Main'),
      },
    })
    run.host?.loadScene('Maison')
    await frame()
    expect(run.levels.map(level => level.name)).toEqual(['Main', 'Main'])
    expect(said.join('\n')).toContain('the engine refused it')
    // The scene it is in is still the first: a restart reads it again.
    run.host?.restart()
    await frame()
    expect(run.levels.map(level => level.name)).toEqual(['Main', 'Main', 'Main'])
  })

  it('gives the saved values back when the start scene of a new game cannot start', async () => {
    const { frame } = await playing({
      level: emptyLevel('Maison'),
      levelPath: HOUSE,
      scenes: {
        list: async () => [MAIN, HOUSE],
        read: async path => emptyLevel(path === MAIN ? 'Broken' : 'Maison'),
      },
    })
    run.host?.saved.set('score', 12)
    run.host?.newGame()
    await frame()
    expect(run.host?.saved.get('score')).toBe(12)
    expect(run.levels.at(-1)?.name).toBe('Maison')
  })

  it('writes what the scripts save at most once a second, and at once when it stops', async () => {
    const saveKey = gameSaveKey(PROJECT.id, 'play')
    try {
      const shown = world()
      const game = createGame({
        ...optionsOf(shown, () => {}),
        ...scenes(),
        save: readGameSave(saveKey),
      })
      await vi.waitFor(() => expect(run.host).not.toBeNull())
      shown.frame()
      await game.ready
      run.host?.saved.set('x', 1)
      shown.frame()
      expect(localStorage.getItem(saveKey)).toBeNull()
      for (let at = 0; at < 60; at++) shown.frame()
      expect(JSON.parse(localStorage.getItem(saveKey) ?? '{}').values).toEqual({ x: 1 })
      run.host?.saved.set('x', 2)
      game.dispose()
      expect(JSON.parse(localStorage.getItem(saveKey) ?? '{}').values).toEqual({ x: 2 })
    } finally {
      localStorage.clear()
    }
  })

  it('waits for the first scene to start before a restart asked meanwhile, and builds one at a time', async () => {
    const shown = world()
    const game = createGame({ ...optionsOf(shown, () => {}), ...scenes() })
    // Asked before the first scene has even been read.
    const restarted = game.restart()
    shown.frame()
    await game.ready
    await restarted
    expect(run.levels).toHaveLength(2)
    // The first run was let go before the second was built: none is left running unseen.
    expect(run.stopped).toBe(1)
  })

  it("writes a scene's engine settings it could not write before, once the schema is read", async () => {
    const withBloom: Level = {
      ...emptyLevel('Maison'),
      settings: { ...emptyLevel('Maison').settings, engine: { values: { bloom: true } } },
    }
    let schemaRead = false
    const { said, frame } = await playing({
      levelPath: MAIN,
      scenes: {
        list: async () => [MAIN, HOUSE],
        read: async path => (path === HOUSE ? withBloom : emptyLevel('Main')),
      },
      engineSchema: async () => {
        if (!schemaRead) throw new Error('not reached')
        // Only what a scene change reads of the schema.
        return { objects: { physicsWorld: {} } } as unknown as EngineSchema
      },
    })
    run.host?.loadScene('Maison')
    await frame()
    expect(engineSettings.applied).toEqual([])
    expect(said.join('\n')).toContain("the engine's schema could not be read")
    // The same scene again: the world still holds the first one's settings, so they are written.
    schemaRead = true
    run.host?.restart()
    await frame()
    expect(engineSettings.applied).toEqual([
      { values: { bloom: true }, quality: { groups: {} }, physics: {} },
    ])
  })

  it('starts each scene from the camera and controls the world was made with', async () => {
    const { frame } = await playing({
      level: emptyLevel('Ortho'),
      levelPath: MAIN,
      scenes: {
        list: async () => [MAIN, HOUSE],
        read: async path => emptyLevel(path === HOUSE ? 'Maison' : 'Ortho'),
      },
    })
    const [made] = run.views
    run.host?.loadScene('Maison')
    await frame()
    expect(run.views[1]).toEqual(made)
    expect(run.views[1]?.eye).toBe(1.6)
  })

  it('keeps one request: the latest asked, during a frame or a change, with the dropped one said', async () => {
    let reading = () => {}
    const held = new Promise<void>(resolve => (reading = resolve))
    const { said, frame } = await playing({
      levelPath: MAIN,
      scenes: {
        list: async () => [MAIN, HOUSE],
        read: async path => {
          if (path === HOUSE) await held
          return emptyLevel(path === HOUSE ? 'Maison' : 'Main')
        },
      },
    })
    run.host?.loadScene('Maison')
    await frame()
    // Asked while the house is being read: the second replaces the first.
    run.host?.restart()
    run.host?.newGame()
    reading()
    await vi.waitFor(() => expect(run.levels).toHaveLength(3))
    expect(said.join('\n')).toContain(
      'game.restart() is dropped: game.newGame() was asked after it',
    )
    expect(run.levels.map(level => level.name)).toEqual(['Main', 'Maison', 'Main'])
  })

  it('begins on the start scene when the scene a visit resumes on no longer starts', async () => {
    const { said } = await playing({
      level: emptyLevel('Broken'),
      levelPath: HOUSE,
      resume: true,
      scenes: { list: async () => [MAIN, HOUSE], read: async () => emptyLevel('Main') },
    })
    expect(run.levels.map(level => level.name)).toEqual(['Main'])
    expect(said.join('\n')).toContain('Broken could not start')
  })
})

describe('the avatar a scene plays on foot', () => {
  it('is spawned at its Player Start, the start a mark holding it', async () => {
    const start = { ...createActor('playerStart'), id: 'start' }
    const body = { ...createActor('group'), id: 'body', name: 'Player' }
    const camera = { ...createActor('camera'), id: 'camera', parentId: 'body' }
    const avatar = avatarFileOf('Player', [body, camera])
    const main = emptyLevel('Main')
    const level: Level = {
      ...main,
      actors: [start],
      settings: { ...main.settings, player: { avatar: 'Avatars/Player.avatar.json' } },
    }
    const shown = world()
    createGame({
      ...optionsOf(shown, () => {}),
      level,
      assets: {
        url: async path => path,
        read: async path => (path.endsWith('.avatar.json') ? avatar : null),
      },
    })
    await vi.waitFor(() => expect(run.levels).toHaveLength(1))
    const played = run.levels[0]
    const root = played?.actors.find(actor => actor.name === 'Player')
    expect(root?.parentId).toBe('start')
    expect(played?.actors.find(actor => actor.kind === 'camera')?.parentId).toBe(root?.id)
  })
})

describe('the modules a project switched off', () => {
  // Play and the exported game alike: no script, nor the world's own options, switches one on.
  it('are the editor’s word on the world, written as it is made, its physics left unfetched', async () => {
    const said: string[] = []
    const made: unknown[] = []
    const physics = {
      set enabled(on: boolean) {
        said.push(`page physics ${String(on)}`)
      },
    }
    const shown = Object.assign(world(), {
      physics,
      modules: {
        list: () => [{ name: 'sky' }, { name: 'stats' }, { name: 'physics' }],
        editor: {
          set: (name: string, value: unknown) => void said.push(`editor ${name} ${String(value)}`),
          clear: (name: string) => void said.push(`editor clear ${name}`),
        },
      },
    })
    const project = { ...PROJECT, modules: { physics: false } }
    const createWorld = (_canvas: unknown, options: unknown) => {
      made.push(options)
      said.push('made')
      return shown
    }
    createGame({
      ...optionsOf(shown, () => {}),
      // `as`: the world is all the game asks of the engine once the session is faked.
      engine: { createWorld } as unknown as Engine,
      project,
    })
    await vi.waitFor(() => expect(run.levels).toHaveLength(1))

    expect(said).toEqual(['made', 'editor physics false', 'page physics true'])
    expect(made[0]).not.toHaveProperty('physics')
  })

  // The exported game: no editor's word, the project's own read as each scene is entered.
  it('build a scene by the project’s own word when the game is given none', async () => {
    const shown = Object.assign(world(), {
      modules: { list: () => [], editor: { set: () => {}, clear: () => {} } },
    })
    const hills = reliefLayer({ assetId: 'Terrain/Hills/height.exr' }, { id: 'hills' })
    createGame({
      ...optionsOf(shown, () => {}),
      project: { ...PROJECT, modules: { terrain: false } },
      level: { ...emptyLevel('Main'), world: { layers: [hills] } },
    })
    await vi.waitFor(() => expect(run.levels).toHaveLength(1))

    expect(run.levels[0]?.world).toBeUndefined()
  })

  // The engine is asked for no sequence while the animation is off: none read, none started.
  it('reads no sequence and hands a scene still ones while the animation is off', async () => {
    const shown = Object.assign(world(), {
      modules: { list: () => [], editor: { set: () => {}, clear: () => {} } },
    })
    const made = createActor('model')
    const walker: Actor = made.kind === 'model' ? { ...made, animation: { mode: 'graph' } } : made
    const game = { startSequence: { sequence: 'Sequences/Intro.seq.json' } }
    sequenceReads.count = 0
    createGame({
      ...optionsOf(shown, () => {}),
      project: Project.parse({ ...PROJECT, game, modules: { animation: false } }),
      level: { ...emptyLevel('Main'), actors: [walker] },
    })
    await vi.waitFor(() => expect(run.levels).toHaveLength(1))

    expect(run.host?.sequences).toBeNull()
    expect(sequenceReads.count).toBe(0)
    // The start sequence is handed to the scene in the carry, whose still sequences end it there
    // as the game begins, what its end asks done (`stillSequences`).
    expect(run.host?.carry).toEqual({ opening: game.startSequence, carried: [] })
    // Its model stands still, the scene's own keeping what it plays.
    expect(run.levels[0]?.actors[0]).not.toHaveProperty('animation')
    expect(walker).toHaveProperty('animation')
  })
})

describe('a game while the project switches the audio off', () => {
  // Its scenes' sounds, its scripts' and its sequences' all reach the page's through it.
  it('hands each scene a sound of no audio context, the page’s once back on', async () => {
    let word: ProjectModules = { audio: false }
    const shown = Object.assign(world(), {
      modules: { list: () => [], editor: { set: () => {}, clear: () => {} } },
    })
    createGame({
      ...optionsOf(shown, () => {}),
      project: { ...PROJECT, modules: { audio: false } },
      modules: () => word,
    })
    await vi.waitFor(() => expect(run.levels).toHaveLength(1))

    expect(run.host?.sound.on()).toBe(false)
    expect(run.host?.sound.context()).toBeNull()
    expect(run.host?.sound.mixer()).toBeNull()

    word = undefined

    expect(run.host?.sound.context()).toBe(context)
  })
})
