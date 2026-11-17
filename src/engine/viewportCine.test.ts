// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { emptyLevel } from '@/model/factory'
import { PAINTED_SKIES } from '@/stores/livePictures'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine } from '@/testing/engine-fixtures'
import { createViewport, type SceneViewport, type ViewportEvents } from './viewport'

/**
 * The film camera the editing view asks for, as far as the view reaches it: in once an ask
 * succeeds (`loaded`), each ask counted (`asks`), the first `failing` ones refused — a fetch that
 * failed as the project opened.
 */
const cine = vi.hoisted(() => ({ loaded: false, asks: 0, failing: 0 }))
vi.mock('./loadEngine', async importOriginal => {
  const actual = await importOriginal<typeof import('./loadEngine')>()
  return { ...actual, cineLoaded: () => cine.loaded && actual.cineLoaded() }
})
vi.mock('./openProjectModules', async importOriginal => ({
  ...(await importOriginal<typeof import('./openProjectModules')>()),
  filmCameraAsked: async () => {
    cine.asks += 1
    // A turn of its own: the load is under way while the view syncs meanwhile.
    await Promise.resolve()
    if (cine.failing > 0) {
      cine.failing -= 1
      throw new Error('offline')
    }
    cine.loaded = true
  },
}))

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

/** Every promise settled that is waiting now. */
const settled = () => new Promise(resolve => setTimeout(resolve, 0))

beforeAll(() => {
  // jsdom measures nothing: the quad layout watches its canvas all the same.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

let scene: SceneViewport | null = null

afterEach(() => {
  scene?.dispose()
  scene = null
  document.body.replaceChildren()
})

describe('the film camera of the editing view', () => {
  // One fetch failed at the project's opening: for the whole session, no focus plane, the raw
  // field of view in Details, no lens values in the Sequence editor — asked again at a module switch.
  it('is asked again at the next sync after a fetch that failed, one ask at a time', async () => {
    cine.failing = 1
    const holder = document.createElement('div')
    const canvas = document.createElement('canvas')
    holder.append(canvas)
    document.body.append(holder)
    scene = createViewport(testEngine, canvas, NO_ASSETS, EVENTS)
    await settled()
    expect(cine).toMatchObject({ asks: 1, loaded: false })

    // Two syncs while the second ask is under way: one ask.
    scene.sync(emptyLevel('Main'), [])
    scene.sync(emptyLevel('Main'), [])
    expect(cine.asks).toBe(2)
    await settled()
    expect(cine.loaded).toBe(true)

    // In: no sync asks for it again.
    scene.sync(emptyLevel('Main'), [])
    await settled()
    expect(cine.asks).toBe(2)
  })
})
