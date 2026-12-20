import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { emptyLevel } from '@/model/factory'
import { Project } from '@/model/project'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import type { GameOptions } from './contract'
import { createGame } from './game'

/**
 * A game's scene loading on the engine's own world clock and physics — its page and worker code on
 * the committed Jolt module, in this thread (`liveWorld.fixture.ts`) —: its bodies stand until its
 * game begins. Read from the engine checkout, the tests skip where it is not there.
 */

/** The scene a run builds, and what its start waits for once built: its scripts compiling. */
const slow = vi.hoisted(() => ({
  build: () => {},
  compiling: Promise.resolve(),
}))

vi.mock('./session', () => ({
  startSession: async () => {
    slow.build()
    await slow.compiling
    return { game: {}, time: 0, sounds: () => [], step: () => {}, dispose: () => {} }
  },
}))
// What reads the page's document, and the engine settings' schema: none of the clock's concern.
vi.mock('./ui/guiLayer', () => ({
  createGuiLayer: () => ({ api: {}, load: async () => {}, update: () => {}, dispose: () => {} }),
}))
vi.mock('./hud', () => ({
  createHud: () => ({ update: () => {}, clear: () => {}, dispose: () => {} }),
}))
vi.mock('./input', () => ({
  createInput: () => ({
    sample: () => {},
    endFrame: () => {},
    useMaps: () => {},
    dispose: () => {},
  }),
}))
vi.mock('@/engine/engineSettings', async importOriginal => ({
  ...(await importOriginal<typeof import('@/engine/engineSettings')>()),
  noteEngineSettings: () => [],
}))
// The film camera a scene's lenses are drawn through, fetched apart: none of the clock's concern.
vi.mock('@/engine/loadEngine', async importOriginal => ({
  ...(await importOriginal<typeof import('@/engine/loadEngine')>()),
  loadFilmCamera: async () => {},
}))

/** The world's clock as the engine's frames hand it the real seconds of each frame. */
type Clock = {
  paused: boolean
  timeDilation: number
  onChange(listener: () => void): () => void
  _worldSeconds(seconds: Float64Array, at: number): void
}

/** A falling body's mesh, as the engine's own scene holds it. */
type Body = Object3D & { physics: unknown }

type EngineParts = {
  WorldClock: new (real: () => number) => Clock
  liveWorld: () => Promise<{
    scene: Object3D
    physics: { hold(held: boolean): void }
    frame(seconds: number, before?: () => void): void
    restore(): void
  }>
  ground: () => Object3D
  crate: () => Body
  step: number
}

let parts: EngineParts | null = null

// The engine's own modules, transformed from source: a few seconds alone, past the default 10 s
// of a hook when the whole suite loads the machine: given their own time, never a timeout.
beforeAll(async () => {
  // Loaded by Node itself, its types stripped, as the engine's own tests run: the physics module
  // refuses a page whose word layout digest differs from its own (`layoutDigest.ts`), a digest of
  // its modules' exports in Node's order, which the test runner's transform does not keep.
  const loader = 'node:module'
  // `as`: Node's own, typed by the one function called here — the editor's sources are typed
  // without Node's.
  const { createRequire } = (await import(/* @vite-ignore */ loader)) as {
    createRequire(from: string): (id: string) => Record<string, unknown>
  }
  const native = createRequire(import.meta.url)
  const load = (path: string): Record<string, unknown> | null => {
    try {
      return native(`../../.engine/packages/${path}`)
    } catch {
      return null
    }
  }
  const [clock, live, options, geometry, material, mesh] = [
    load('sdk-browser/src/session/world/frames/worldClock.ts'),
    load('sdk-browser/src/physics/session/liveWorld.fixture.ts'),
    load('sdk-core/src/physics/options.ts'),
    load('sdk-core/src/world/geometry/basic.ts'),
    load('sdk-core/src/world/material/material.ts'),
    load('sdk-core/src/world/object/mesh.ts'),
  ]
  if (!clock || !live || !options || !geometry || !material || !mesh) return
  // `as`: the engine's own modules, typed by the members this test calls.
  const { box } = geometry as { box: () => unknown }
  const { Material } = material as { Material: new (kind: string) => unknown }
  const { Mesh } = mesh as { Mesh: new (geometry: unknown, material: unknown) => Body }
  parts = {
    WorldClock: clock.WorldClock,
    liveWorld: live.liveWorld,
    ground: live.ground,
    crate: () => {
      const made = new Mesh(box(), new Material('meshStandard'))
      made.physics = 'dynamic'
      made.position.y = 5
      return made
    },
    step: options.PHYSICS_STEP,
  } as EngineParts
}, 60_000)

const PROJECT = Project.parse({
  format: 't3d-project',
  version: 1,
  id: 'clock',
  name: 'Clock',
  description: '',
  startLevel: 'Scenes/Main.scene.json',
  created: 1,
  template: 'blank',
})

type FrameHook = (frame: { delta: number; realDelta: number }) => void

describe("a game's scene loading on the engine's own world", () => {
  // Play started: the boxes had fallen and settled while the scripts compiled, and the player saw
  // a scene already lying on the ground.
  it('lets no body fall while its scripts compile, and drops it once its game begins', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const live = await engine.liveWorld()
    try {
      let lived = 0
      const clock = new engine.WorldClock(() => lived)
      // As the engine's world links them (`worldMethods.ts`): its physics stands with its clock.
      clock.onChange(() => live.physics.hold(clock.paused))
      let hook: FrameHook = () => {}
      const world = {
        clock,
        scene: live.scene,
        camera: { fov: 50, near: 0.1, far: 2000, zoom: 1 },
        controls: { kind: 'none' },
        listener: { volume: 1, paused: false, timeScale: 1, maxVoices: 32, occlusionTraces: 8 },
        beforeFrame: (next: FrameHook) => {
          hook = next
          return () => {}
        },
        invalidate: () => {},
        ready: Promise.resolve(),
        dispose: () => {},
        loading: { fault: null },
        onLoading: () => () => {},
      }
      const seconds = new Float64Array(1)
      /** A frame as the engine's frames run one (`frames.ts`): its real seconds mapped by the
       *  world's clock, the physics' time set and its frame run, then the hooks before the image. */
      const frame = () => {
        lived += engine.step
        seconds[0] = engine.step
        clock._worldSeconds(seconds, 0)
        live.frame(seconds[0], () => hook({ delta: seconds[0], realDelta: engine.step }))
      }
      const crate = engine.crate()
      let compiled = () => {}
      slow.compiling = new Promise<void>(resolve => (compiled = resolve))
      // The scene's bodies made, as the session makes them before its scripts compile.
      slow.build = () => void live.scene.add(engine.ground(), crate)

      const game = createGame({
        // `as`: the world the game is handed, the engine's clock and physics in it; the session,
        // the HUD, the input and the interfaces faked above reach nothing else of it.
        engine: { createWorld: () => world } as unknown as Engine,
        // `as`: a canvas as the game reads it once its input and interfaces are faked.
        canvas: {
          ownerDocument: { defaultView: null, pointerLockElement: null },
        } as unknown as HTMLCanvasElement,
        // `as`: the HUD that reads it is faked.
        overlay: {} as HTMLElement,
        level: emptyLevel('Main'),
        assets: NO_ASSETS,
        scripts: { load: async () => ({}) },
        log: () => {},
        project: PROJECT,
        scenes: { list: async () => [], read: async () => emptyLevel('Main') },
        engineSchema: () => Promise.reject(new Error('no engine schema in this test')),
      } satisfies GameOptions)
      await vi.waitFor(() => expect(crate.parent).toBe(live.scene))
      for (let n = 0; n < 30; n++) frame()
      expect(crate.position.y).toBe(5)

      compiled()
      await game.ready
      for (let n = 0; n < 30; n++) frame()
      expect(crate.position.y).toBeLessThan(4.5)
      game.dispose()
    } finally {
      live.restore()
    }
  })
})
