// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyLevel } from '@/model/factory'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { editorWorldOptions } from './engineSettings'
import { takeReference, type ReferenceShot } from './referenceShot'
import type { ViewportEvents } from './viewport'

const createViewport = vi.hoisted(() => vi.fn())
vi.mock('./viewport', () => ({ createViewport }))
vi.mock('./loadEngine', async original => ({
  ...(await original<typeof import('./loadEngine')>()),
  loadEngine: async () => ({}),
}))

/** A view as the shot drives it: its models in and its picture taken when the test says. */
function fakeView(reference: object | null = { samples: 64 }) {
  const view = {
    world: {
      ready: Promise.resolve(),
      loading: { fault: null },
      onLoading: () => () => undefined,
      reference,
      awaitPages: vi.fn(async () => undefined),
    },
    lightAsStudio: vi.fn(),
    sync: vi.fn(),
    placeCamera: vi.fn(),
    setLens: vi.fn(),
    setProjection: vi.fn(),
    idle: async () => undefined,
    settled: async () => undefined,
    screenshot: vi.fn(async () => new Blob(['png'])),
    dispose: vi.fn(),
  }
  createViewport.mockReturnValue(view)
  return view
}

const SHOT: ReferenceShot = {
  level: emptyLevel('Main'),
  project: null,
  studio: false,
  look: { position: [1, 2, 3], target: [0, 0, 0] },
  lens: { fov: 40, near: 0.2 },
  projection: 'perspective',
  width: 640,
  height: 360,
  factor: 4,
}
const EVENTS = {} as ViewportEvents // handed on, never read here

afterEach(() => {
  createViewport.mockReset()
})

describe('takeReference', () => {
  it('draws the level through the view’s camera, in a world of its own let go after', async () => {
    const view = fakeView()
    const onStep = vi.fn()
    const picture = await takeReference(SHOT, NO_ASSETS, EVENTS, { onStep })
    expect(picture.size).toBe(3)
    const [, canvas, , , made] = createViewport.mock.calls[0] ?? []
    expect([canvas.width, canvas.height]).toEqual([640, 360])
    expect(made).toMatchObject({ level: SHOT.level, reference: 4 })
    expect(view.placeCamera).toHaveBeenCalledWith([1, 2, 3], [0, 0, 0])
    expect(view.setLens).toHaveBeenCalledWith(40, 0.2)
    expect(view.screenshot).toHaveBeenCalledWith(640, 360)
    expect(onStep.mock.calls).toEqual([
      [1, 3],
      [2, 3],
    ])
    expect(view.dispose).toHaveBeenCalledTimes(1)
    expect(document.querySelector('canvas')).toBeNull()
  })

  it('lets its world go at once when stopped, once only', async () => {
    const view = fakeView()
    const stop = new AbortController()
    let refuse = (_error: Error): void => {}
    view.screenshot.mockReturnValue(new Promise((_, reject) => (refuse = reject)))
    const shot = takeReference(SHOT, NO_ASSETS, EVENTS, { signal: stop.signal })
    await vi.waitFor(() => expect(view.screenshot).toHaveBeenCalled())
    stop.abort()
    expect(view.dispose).toHaveBeenCalledTimes(1)
    refuse(new Error('WORLD_DISPOSED'))
    await expect(shot).rejects.toThrow('WORLD_DISPOSED')
    expect(view.dispose).toHaveBeenCalledTimes(1)
  })

  it('waits for the whole level, and stops while it waits', async () => {
    const view = fakeView()
    view.settled = () => new Promise(() => {})
    const stop = new AbortController()
    const onStep = vi.fn()
    const shot = takeReference(SHOT, NO_ASSETS, EVENTS, { signal: stop.signal, onStep })
    await vi.waitFor(() => expect(onStep).toHaveBeenCalledWith(1, 3))
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(view.screenshot).not.toHaveBeenCalled()
    stop.abort()
    await expect(shot).rejects.toThrow('aborted')
    expect(view.dispose).toHaveBeenCalledTimes(1)
  })

  it('takes its canvas out of the page even when its world fails to go', async () => {
    const view = fakeView()
    view.dispose.mockImplementation(() => {
      throw new Error('WORLD_STUCK')
    })
    await expect(takeReference(SHOT, NO_ASSETS, EVENTS, {})).rejects.toThrow('WORLD_STUCK')
    expect(document.querySelector('canvas')).toBeNull()
  })

  it('asks for the mode once the level is whole: a world is ready before it says it', async () => {
    const view = fakeView(null)
    view.settled = async () => {
      view.world.reference = { samples: 16 }
      return undefined
    }
    await expect(takeReference(SHOT, NO_ASSETS, EVENTS, {})).resolves.toBeInstanceOf(Blob)
  })

  it('takes no picture before the engine has the level’s geometry in', async () => {
    const view = fakeView()
    let landed = (): void => {}
    view.world.awaitPages = vi.fn(
      () => new Promise<undefined>(resolve => (landed = () => resolve(undefined))),
    )
    const shot = takeReference(SHOT, NO_ASSETS, EVENTS, {})
    await vi.waitFor(() => expect(view.world.awaitPages).toHaveBeenCalled())
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(view.screenshot).not.toHaveBeenCalled()
    landed()
    await expect(shot).resolves.toBeInstanceOf(Blob)
  })

  it('refuses a world the engine opened without the mode: its picture would be an ordinary one', async () => {
    const view = fakeView(null)
    await expect(takeReference(SHOT, NO_ASSETS, EVENTS, {})).rejects.toThrow('no reference mode')
    expect(view.screenshot).not.toHaveBeenCalled()
    expect(view.dispose).toHaveBeenCalledTimes(1)
  })
})

it('asks the engine for the mode at the world’s making, and for no other view', () => {
  const made = { project: null, level: null }
  expect(editorWorldOptions({ ...made, reference: 8 })).toMatchObject({
    reference: { factor: 8 },
    loadingDither: false,
    pixelRatio: 1,
  })
  expect(editorWorldOptions(made)).not.toHaveProperty('reference')
})
