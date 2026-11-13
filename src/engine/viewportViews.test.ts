// @vitest-environment jsdom
import type { Camera, Object3D, World } from 'trillion3d'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createActor } from '@/model/factory'
import { PAINTED_SKIES } from '@/stores/livePictures'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine } from '@/testing/engine-fixtures'
import type { Engine } from './loadEngine'
import { createViewport, type SceneViewport, type ViewportEvents } from './viewport'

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
  pawn: false,
  model: false,
  document: 'level',
}

/** A canvas of the page, inside what holds it: what a tab's view mounts on. */
function canvasInPage(): HTMLCanvasElement {
  const holder = document.createElement('div')
  const canvas = document.createElement('canvas')
  holder.append(canvas)
  document.body.append(holder)
  return canvas
}

/** The engine's own runtime, its worlds counted as they are made. */
function countingEngine() {
  const createWorld = vi.fn((...given: Parameters<Engine['createWorld']>) =>
    testEngine.createWorld(...given),
  )
  // `as`: the engine's module with one function counted; every other member read through it.
  const engine = Object.create(testEngine, { createWorld: { value: createWorld } }) as Engine
  return { engine, createWorld }
}

/**
 * The engine's own runtime whose captures wait to be taken, one by one: `cameras` holds the camera
 * the world's view drew through at each, `take` finishes the oldest one waiting. Its worlds are
 * ready at once: jsdom grants no GPU device to wait for.
 */
function capturingEngine() {
  const cameras: Camera[] = []
  const waiting: (() => void)[] = []
  const surface = (world: World) => {
    cameras.push(world.camera)
    return new Promise<Blob>(resolve => waiting.push(() => resolve(new Blob())))
  }
  const createWorld = (...given: Parameters<Engine['createWorld']>) => {
    const world = testEngine.createWorld(...given)
    Object.defineProperty(world, 'ready', { value: Promise.resolve() })
    return world
  }
  // `as`: the engine's module with its captures and its worlds' readiness stood in for; every
  // other member read through it.
  const engine = Object.create(testEngine, {
    capture: { value: { surface } },
    createWorld: { value: createWorld },
  }) as Engine
  const take = async () => {
    await vi.waitFor(() => expect(waiting).not.toHaveLength(0))
    waiting.shift()?.()
  }
  return { engine, cameras, take }
}

/** Whether a camera leaves `object` out of what it draws. */
const hides = (camera: { hidden: readonly Object3D[] }, object: Object3D | null) =>
  object !== null && camera.hidden.includes(object)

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

describe('a sequence’s view of the scene', () => {
  it('draws the scene’s world into its own canvas, and makes none', () => {
    const { engine, createWorld } = countingEngine()
    scene = createViewport(engine, canvasInPage(), NO_ASSETS, EVENTS)
    const into = canvasInPage()

    const view = scene.addView(into, () => undefined)

    expect(createWorld).toHaveBeenCalledTimes(1)
    expect(view.world).toBe(scene.world)
    expect(scene.world.views.map(one => one.canvas)).toContain(into)

    view.dispose()
    expect(scene.world.views.map(one => one.canvas)).not.toContain(into)
  })

  it('opens where the scene’s eye stands, its own eye apart from it', () => {
    scene = createViewport(testEngine, canvasInPage(), NO_ASSETS, EVENTS)
    scene.placeCamera([4, 3, 8], [0, 1, 0])

    const view = scene.addView(canvasInPage(), () => undefined)

    expect(view.cameraPose()).toEqual(scene.cameraPose())
    view.placeCamera([-6, 2, 1], [0, 0, 0])
    expect(scene.cameraPose().position).toEqual([4, 3, 8])
    expect(view.cameraPose().position).toEqual([-6, 2, 1])
  })

  it('shows the sequence’s stand-ins, which every eye of the scene’s tab leaves out', () => {
    scene = createViewport(testEngine, canvasInPage(), NO_ASSETS, EVENTS)
    const view = scene.addView(canvasInPage(), () => undefined)
    const ghost = createActor('mesh', { name: 'Ghost' })

    view.spawnPreview(ghost)
    const standIns = view.objectOf(ghost.id)?.parent ?? null

    expect(hides(scene.world.camera, standIns)).toBe(true)
    expect(hides(view.sight.camera, standIns)).toBe(false)
    // The flat projection and the quad layout's views are eyes of the scene's tab too.
    scene.setProjection('orthographic')
    expect(hides(scene.world.camera, standIns)).toBe(true)
    scene.setProjection('perspective')
    scene.setLayout('quad')
    const panes = scene.world.views.filter(one => one.viewport !== undefined)
    expect(panes).toHaveLength(3)
    for (const pane of panes) expect(hides(pane.camera, standIns)).toBe(true)
  })

  // Each shot lends the world's view another camera until it is taken: two at once, the second
  // took the first's for the scene's own and left it there.
  it('is shot after the shots before it, the scene’s eye given back', async () => {
    const { engine, cameras, take } = capturingEngine()
    scene = createViewport(engine, canvasInPage(), NO_ASSETS, EVENTS)
    const view = scene.addView(canvasInPage(), () => undefined)
    const sceneEye = scene.world.camera

    const shots = Promise.all([view.screenshot(), view.screenshot(), scene.screenshot()])
    for (let taken = 0; taken < 3; taken++) await take()
    await shots

    const sequenceEye = view.sight.camera
    expect(cameras.map(camera => camera === sequenceEye)).toEqual([true, true, false])
    expect(cameras[2]).toBe(sceneEye)
    expect(scene.world.camera).toBe(sceneEye)
  })

  it('looks through a camera cut alone, the scene’s eye kept', () => {
    scene = createViewport(testEngine, canvasInPage(), NO_ASSETS, EVENTS)
    const view = scene.addView(canvasInPage(), () => undefined)
    const sceneEye = scene.world.camera
    const cut = testEngine.camera.perspective({ fov: 30 })

    view.sight.camera = cut

    expect(scene.world.views.find(one => one.camera === cut)).toBeDefined()
    expect(scene.world.camera).toBe(sceneEye)
  })
})
