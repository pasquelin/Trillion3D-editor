// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Engine } from '@/engine/loadEngine'
import { dataTableTemplate } from '@/model/dataTableTemplates'
import { emptyLevel } from '@/model/factory'
import { Project } from '@/model/project'
import type { GameOptions } from './contract'
import { createGame } from './game'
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
  } = {
    steps: 0,
    host: null,
    held: false,
  }
  return held
})

vi.mock('./session', () => ({
  startSession: async (host: SessionHost) => {
    run.host = host
    return {
      game: {},
      time: 0,
      sounds: () => [],
      step: () => void (run.steps += 1),
      hold: (held: boolean) => void (run.held = held),
      dispose: () => {},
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
  loadInputMaps: async () => [],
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

function world() {
  let hook: FrameHook = () => {}
  return {
    physics: { paused: false },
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
  // Only the world is reached once the session, the HUD, the input and the interfaces are faked.
  engine: { createWorld: () => shown } as unknown as Engine,
  canvas: document.createElement('canvas'),
  overlay: document.createElement('div'),
  level: emptyLevel('Main'),
  assets: { url: async path => path, read: async () => null },
  scripts: { load: async () => ({}) },
  log: () => {},
  project: PROJECT,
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
})

afterEach(() => vi.unstubAllGlobals())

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
