// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import type { Engine } from '@/engine/loadEngine'
import { dataTableTemplate } from '@/model/dataTableTemplates'
import { emptyLevel } from '@/model/factory'
import type { Level } from '@/model/level'
import { Project } from '@/model/project'
import type { GameOptions } from './contract'
import { createGame } from './game'
import { gameSaveKey, readGameSave, savedSceneOf } from './gameSave'
import { pageContext } from './audio/pageContext'
import type { SessionHost } from './session'

/**
 * The game's pause (`game.pause()`): the level's steps, its physics and the page's sound
 * held together, a few frames let through on demand, and everything given back at the end.
 */

/** How many steps the level ran, and what the game handed it. */
const run = vi.hoisted(() => {
  const held: {
    steps: number
    host: SessionHost | null
    held: boolean
    /** Every model the level asked for has settled, loaded or failed. */
    idle: Promise<void>
    /** The levels the game started, in order. */
    levels: Level[]
    /** How many runs were stopped. */
    stopped: number
    /** The eye height and the camera each run found the world with. */
    views: { eye: unknown; camera: unknown }[]
  } = {
    steps: 0,
    host: null,
    held: false,
    idle: Promise.resolve(),
    levels: [],
    stopped: 0,
    views: [],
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
    // A scene named Ortho plays through an orthographic camera actor, with a shorter character.
    if (level.name === 'Ortho') {
      view.camera = { projection: 'orthographic' }
      view.controls.eyeHeight = 0.8
    }
    return {
      game: {},
      time: 0,
      sounds: () => [],
      step: () => void (run.steps += 1),
      hold: (held: boolean) => void (run.held = held),
      idle: () => run.idle,
      dispose: () => void (run.stopped += 1),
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
vi.mock('./sequences', async importOriginal => ({
  ...(await importOriginal<typeof import('./sequences')>()),
  loadSequences: async () => [],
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

const PROJECT = Project.parse({
  format: 't3d-project',
  version: 1,
  id: 'pause',
  name: 'Pause',
  description: '',
  startLevel: 'Scenes/Main.scene.json',
  created: 1,
  template: 'blank',
})

type FrameHook = (frame: { delta: number }) => void

type Node = { isMesh?: boolean; isLoadedModel?: boolean; visible?: boolean }

function world() {
  let hook: FrameHook = () => {}
  const held: Node[] = []
  return {
    camera: { fov: 50, near: 0.1, far: 2000, zoom: 1 },
    controls: { kind: 'none', eyeHeight: 1.6 },
    physics: { paused: false },
    scene: {
      held,
      add: (node: Node) => void held.push(node),
      traverse: (visit: (node: Node) => void) => held.forEach(visit),
    },
    /** One frame of the world's loop, a sixtieth of a second long. */
    frame: () => hook({ delta: 1 / 60 }),
    beforeFrame(next: FrameHook) {
      hook = next
      return () => {}
    },
    invalidate: () => {},
    ready: Promise.resolve(),
    dispose: () => {},
  }
}

/** The game's options on `shown`, its one world. */
const optionsOf = (
  shown: ReturnType<typeof world>,
  onPause: (paused: boolean) => void,
  documents: Pick<GameOptions, 'dataTables' | 'dataFiles'> = {},
): GameOptions => ({
  // Only these are reached once the session, the HUD, the input and the interfaces are faked.
  engine: {
    createWorld: () => shown,
    geometry: { box: () => ({}) },
    material: { meshBasic: () => ({}) },
    object: { mesh: () => ({ isMesh: true, visible: true }) },
  } as unknown as Engine,
  canvas: document.createElement('canvas'),
  overlay: document.createElement('div'),
  level: emptyLevel('Main'),
  assets: { url: async path => path, read: async () => null },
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
  return { game, frame: shown.frame, physics: shown.physics }
}

let context: FakeContext

beforeEach(() => {
  vi.stubGlobal('AudioContext', FakeContext)
  const made = pageContext()
  // The fake above is what `pageContext` made, the page's one context.
  context = made as unknown as FakeContext
  run.steps = 0
  run.host = null
  run.held = false
  run.idle = Promise.resolve()
  run.levels = []
  run.stopped = 0
  run.views = []
  engineSettings.noted = []
  engineSettings.applied = []
  engineSettings.held = undefined
})

afterEach(() => vi.unstubAllGlobals())

// The engine opens no session on a scene holding no mesh and no model, and draws no frame without
// one: `ready` waits on a first frame that would never come, and so does every script.
describe('a level with nothing to draw', () => {
  const settle = () => new Promise(resolve => setTimeout(resolve, 0))

  it('still starts: one mesh that shows nothing opens the world', async () => {
    const shown = world()
    const game = createGame(optionsOf(shown, () => {}))
    await vi.waitFor(() => expect(shown.scene.held).toHaveLength(1))
    expect(shown.scene.held[0]).toMatchObject({ isMesh: true, visible: false })
    // The frame that mesh brought.
    shown.frame()
    await game.ready
  })

  it('adds nothing to a scene that draws', async () => {
    const shown = world()
    shown.scene.add({ isMesh: true })
    createGame(optionsOf(shown, () => {}))
    await vi.waitFor(() => expect(run.host).not.toBeNull())
    await settle()
    expect(shown.scene.held).toHaveLength(1)
  })

  it('leaves a model on its way to open the world itself', async () => {
    let landed = () => {}
    run.idle = new Promise(resolve => (landed = resolve))
    const shown = world()
    createGame(optionsOf(shown, () => {}))
    await vi.waitFor(() => expect(run.host).not.toBeNull())
    await settle()
    expect(shown.scene.held).toHaveLength(0)
    shown.scene.add({ isLoadedModel: true })
    landed()
    await settle()
    expect(shown.scene.held).toHaveLength(1)
  })

  it('still starts when the only model it asked for failed to load', async () => {
    let failed = () => {}
    run.idle = new Promise(resolve => (failed = resolve))
    const shown = world()
    createGame(optionsOf(shown, () => {}))
    await vi.waitFor(() => expect(run.host).not.toBeNull())
    failed()
    await vi.waitFor(() => expect(shown.scene.held).toHaveLength(1))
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
  it('steps nothing, holds its physics and its sound, and runs the frames asked of it', async () => {
    const onPause = vi.fn()
    const { game, frame, physics } = await started(onPause)
    const before = run.steps

    game.paused = true
    frame()
    frame()
    expect(run.steps).toBe(before)
    expect(physics.paused).toBe(true)
    expect(context.state).toBe('suspended')
    expect(onPause).toHaveBeenLastCalledWith(true)

    const stepped = game.step(2)
    expect(physics.paused).toBe(false)
    frame()
    frame()
    frame()
    expect(await stepped).toBe(2)
    expect(run.steps).toBe(before + 2)
    expect(physics.paused).toBe(true)
    expect(context.state).toBe('suspended')

    game.paused = false
    frame()
    expect(run.steps).toBe(before + 3)
    expect(context.state).toBe('running')
    expect(onPause).toHaveBeenLastCalledWith(false)
    game.dispose()
  })

  it("holds the level's particles with its physics, and lets them run the frames asked", async () => {
    const { game, frame } = await started(() => {})

    game.paused = true
    expect(run.held).toBe(true)
    const stepped = game.step(1)
    expect(run.held).toBe(false)
    frame()
    frame()
    await stepped
    expect(run.held).toBe(true)
    game.paused = false
    expect(run.held).toBe(false)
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
    return { game, said, frame }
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

  it('begins at the start it is given, and restarts there', async () => {
    const { game } = await playing({ ...scenes(), start: 'Porte' })
    await game.restart()
    expect(run.levels.map(level => level.settings.player.start)).toEqual(['Porte', 'Porte'])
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
