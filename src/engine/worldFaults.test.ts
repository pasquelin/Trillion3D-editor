// @vitest-environment jsdom
import type { WorldLoading } from 'trillion3d'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { PAINTED_SKIES } from '@/stores/livePictures'
import { useLogStore } from '@/stores/editor'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine } from '@/testing/engine-fixtures'
import type { Engine } from './loadEngine'
import { createPreviewStage, MODEL_LIGHT } from './previewStage'
import { createViewport, type SceneViewport, type ViewportEvents } from './viewport'
import { sayWorldFaults } from './worldFaults'

/**
 * A fault that stops an editor world's loading is said in the Output Log, once, in plain words and
 * with the engine's code: the editor's worlds show no engine loading indicator that would say it.
 * The Play's world is read in `runtime/game.test.ts`, the thumbnails' in `captureStage.test.ts`.
 */

type Hook = (loading: WorldLoading) => void

const UNREADABLE = { code: 'SCENE_UNREADABLE', message: 'The scene file is not valid' }

const EVENTS: ViewportEvents = {
  onPick: () => undefined,
  onMove: () => undefined,
  heldAxes: () => [],
  onMarquee: () => undefined,
  onMarqueeSelect: () => undefined,
  onDuplicateDrag: () => undefined,
  watchSky: () => () => undefined,
  paintedSkies: PAINTED_SKIES,
  watchFiles: () => () => undefined,
  avatar: false,
  model: false,
  document: 'level',
}

const logged = () => useLogStore.getState().entries.map(entry => entry.text)

beforeAll(() => {
  // jsdom measures nothing: the quad layout watches its canvas all the same.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

afterEach(() => {
  useLogStore.setState({ entries: [], unread: [], failures: 0 })
  document.body.replaceChildren()
})

describe('a fault of a world’s loading', () => {
  it('is said once while it stands, again once it comes back after an image', () => {
    const hooks = new Set<Hook>()
    const said: string[] = []
    const stop = sayWorldFaults(
      {
        loading: { ...EMPTY, fault: UNREADABLE },
        onLoading: hook => (hooks.add(hook), () => void hooks.delete(hook)),
      },
      'The view',
      text => said.push(text),
    )
    const tell = (fault: WorldLoading['fault']) => hooks.forEach(hook => hook({ ...EMPTY, fault }))
    tell(UNREADABLE)
    tell(null)
    tell(UNREADABLE)
    stop()
    tell({ code: 'DEVICE_LOST', message: 'Lost' })
    expect(said).toEqual([
      'The view could not open: The scene file is not valid (SCENE_UNREADABLE)',
      'The view stopped: The scene file is not valid (SCENE_UNREADABLE)',
    ])
  })

  it('says the world stopped, not that it could not open, once it has shown an image', () => {
    const hooks = new Set<Hook>()
    const said: string[] = []
    sayWorldFaults(
      { loading: { ...EMPTY, opening: true }, onLoading: hook => (hooks.add(hook), () => {}) },
      'The view',
      text => said.push(text),
    )
    hooks.forEach(hook => hook({ ...EMPTY, opening: false }))
    hooks.forEach(hook => hook({ ...EMPTY, fault: { code: 'DEVICE_LOST', message: 'Lost' } }))
    expect(said).toEqual(['The view stopped: Lost (DEVICE_LOST)'])
  })

  it('of the scene view, is written in the Output Log', () => {
    const { engine, hooks } = heardEngine()
    const holder = document.createElement('div')
    const canvas = document.createElement('canvas')
    holder.append(canvas)
    document.body.append(holder)
    const scene: SceneViewport = createViewport(engine, canvas, NO_ASSETS, EVENTS)
    try {
      for (const hook of hooks) {
        hook({ ...EMPTY, fault: UNREADABLE })
        hook({ ...EMPTY, fault: UNREADABLE })
      }
      expect(logged()).toEqual([
        'The scene view could not open: The scene file is not valid (SCENE_UNREADABLE)',
      ])
    } finally {
      scene.dispose()
    }
  })

  it('of a sequence’s own stage, names that stage, not the scene', () => {
    const { engine, hooks } = heardEngine()
    const canvas = document.createElement('canvas')
    document.body.append(canvas)
    const stage = createViewport(engine, canvas, NO_ASSETS, { ...EVENTS, stage: true })
    try {
      for (const hook of hooks) hook({ ...EMPTY, fault: UNREADABLE })
      expect(logged()).toEqual([
        'The sequence stage could not open: The scene file is not valid (SCENE_UNREADABLE)',
      ])
    } finally {
      stage.dispose()
    }
  })

  it('of a preview, is written in the Output Log', () => {
    const { engine, hooks } = heardEngine()
    const canvas = document.createElement('canvas')
    document.body.append(canvas)
    const stage = createPreviewStage(engine, canvas, MODEL_LIGHT)
    try {
      for (const hook of hooks) hook({ ...EMPTY, fault: { code: 'DEVICE_LOST', message: 'Lost' } })
      expect(logged()).toEqual(['The preview could not open: Lost (DEVICE_LOST)'])
    } finally {
      stage.dispose()
    }
  })
})

/** The engine's own runtime, whose worlds' loading is heard through `hooks`, told by the test. */
function heardEngine() {
  const hooks: Hook[] = []
  const createWorld = (...given: Parameters<Engine['createWorld']>) => {
    const world = testEngine.createWorld(...given)
    vi.spyOn(world, 'onLoading').mockImplementation(hook => (hooks.push(hook), () => {}))
    return world
  }
  // `as`: the engine's module with its worlds' loading heard; every other member read through it.
  const engine = Object.create(testEngine, { createWorld: { value: createWorld } }) as Engine
  return { engine, hooks }
}

/** A loading with nothing under way. */
const EMPTY: WorldLoading = {
  step: null,
  words: '',
  completed: null,
  total: null,
  waiting: false,
  opening: false,
  progress: 1,
  fault: null,
}
