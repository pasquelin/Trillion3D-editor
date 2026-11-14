// @vitest-environment jsdom
import type { Camera, Object3D, Outline, TransformControls, World } from 'trillion3d'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor, Level, Vec3 } from '@/model/level'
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

type HandlesEvent = Parameters<TransformControls['addEventListener']>[0]

/**
 * The engine's own runtime, its selection outline and every set of handles it makes kept, with what
 * each was asked to tell: `tell` plays one of its events, as a drag of the pointer makes it.
 */
function watchingEngine() {
  const outlines: Outline[] = []
  const handles: TransformControls[] = []
  const heard = new Map<TransformControls, { type: HandlesEvent; listener: () => void }[]>()
  const tell = (one: TransformControls, type: HandlesEvent) => {
    for (const told of heard.get(one) ?? []) if (told.type === type) told.listener()
  }
  // `as`: the engine's modules with one function each watched; every other member read through.
  const effect = Object.create(testEngine.effect, {
    outline: {
      value: (...given: Parameters<Engine['effect']['outline']>) => {
        const made = testEngine.effect.outline(...given)
        outlines.push(made)
        return made
      },
    },
  }) as Engine['effect']
  // `as`: as above.
  const controls = Object.create(testEngine.controls, {
    transform: {
      value: (...given: Parameters<Engine['controls']['transform']>) => {
        const made = testEngine.controls.transform(...given)
        handles.push(made)
        const told: { type: HandlesEvent; listener: () => void }[] = []
        heard.set(made, told)
        const listen = made.addEventListener.bind(made)
        vi.spyOn(made, 'addEventListener').mockImplementation((type, listener) => {
          told.push({ type, listener })
          listen(type, listener)
        })
        return made
      },
    },
  }) as Engine['controls']
  // `as`: as above.
  const engine = Object.create(testEngine, {
    effect: { value: effect },
    controls: { value: controls },
  }) as Engine
  return { engine, outlines, handles, tell }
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
    const standIns = view.standInOf(ghost.id)?.parent ?? null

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

describe('a stand-in picked', () => {
  // As the reference editor shows a spawnable picked: outlined, in the handles of the views that
  // draw it — the sequence's —, never in the scene's own tab, which leaves it out.
  it('is outlined and held by the handles of the sequence’s view alone', () => {
    const { engine, outlines, handles } = watchingEngine()
    scene = createViewport(engine, canvasInPage(), NO_ASSETS, EVENTS)
    scene.setMode('translate')
    const view = scene.addView(canvasInPage(), () => undefined)
    const ghost = createActor('mesh', { name: 'Ghost' })
    view.spawnPreview(ghost)
    const standIn = view.standInOf(ghost.id)
    const holding = () => handles.filter(one => one.object !== null && one.object === standIn)

    view.setSpawnPicked(ghost.id)

    expect(outlines[0]?.objects).toEqual([standIn])
    expect(holding()).toHaveLength(1)
    view.setSpawnPicked(null)
    expect(outlines[0]?.objects).toEqual([])
    expect(holding()).toHaveLength(0)
  })

  // As the reference: its Spawned track has it out of the world, nothing is held there — nor while
  // the one it hangs on is out —, and it is held again as it comes back.
  it('is let go while it is out of the world, and held again as it returns', () => {
    const { engine, outlines, handles } = watchingEngine()
    scene = createViewport(engine, canvasInPage(), NO_ASSETS, EVENTS)
    scene.setMode('translate')
    const view = scene.addView(canvasInPage(), () => undefined)
    const rail = createActor('cameraRail')
    const lens = { ...createActor('camera', { name: 'Lens' }), parentId: rail.id }
    const onRail = view.spawnPreview(rail)
    const onLens = view.spawnPreview(lens)
    const standIn = view.standInOf(lens.id)
    const holding = () => handles.filter(one => one.object !== null && one.object === standIn)
    view.setSpawnPicked(lens.id)
    expect(holding()).toHaveLength(1)

    onLens.presence.spawned = false
    expect(outlines[0]?.objects).toEqual([])
    expect(holding()).toHaveLength(0)
    onLens.presence.spawned = true
    expect(outlines[0]?.objects).toEqual([standIn])
    expect(holding()).toHaveLength(1)

    onRail.presence.spawned = false
    expect(holding()).toHaveLength(0)
    onRail.presence.spawned = true
    expect(holding()).toHaveLength(1)
  })
})

describe('a stand-in dragged', () => {
  /** The view of a scene in a sequence's tab, `ghost`'s stand-in picked, and the handles on it. */
  const picked = (ghost: Actor, events: Partial<ViewportEvents>, level?: Level) => {
    const { engine, handles, tell } = watchingEngine()
    scene = createViewport(engine, canvasInPage(), NO_ASSETS, { ...EVENTS, ...events })
    scene.setMode('translate')
    if (level) scene.sync(level, [])
    const view = scene.addView(canvasInPage(), () => undefined)
    view.spawnPreview(ghost)
    const standIn = view.standInOf(ghost.id)
    view.setSpawnPicked(ghost.id)
    const holding = handles.find(one => one.object !== null && one.object === standIn)
    if (!standIn || !holding) throw new Error('the stand-in is not held')
    return { view, standIn, drag: (type: HandlesEvent) => tell(holding, type) }
  }

  // A drag the sequence wrote nowhere — every channel it moved keyed, Auto Key off — leaves it
  // where the sequence says it stands at the head, as one it wrote is drawn again from it.
  it('goes back where it stood when the drag wrote nothing', () => {
    const ghost = createActor('mesh', { name: 'Ghost' })
    const onMoveSpawn = vi.fn(() => false)
    const { standIn, drag } = picked(ghost, { onMoveSpawn })
    const [x] = ghost.transform.position

    drag('dragStart')
    standIn.position.x = x + 5
    drag('change')
    drag('dragEnd')

    expect(onMoveSpawn).toHaveBeenCalledOnce()
    expect(standIn.position.x).toBeCloseTo(x)
  })

  // Its id may be an actor's of the scene too: what the scene does to that actor meanwhile lands.
  it('leaves the scene’s actor of its id to the scene', () => {
    const twin = { ...createActor('mesh', { name: 'Twin' }), id: 'twin' }
    const level = { ...emptyLevel('Main'), actors: [twin] }
    const { view, drag } = picked(twin, { onMoveSpawn: () => true }, level)
    const position: Vec3 = [7, 0, 0]
    const moved = { ...twin, transform: { ...twin.transform, position } }

    drag('dragStart')
    scene?.sync({ ...level, actors: [moved] }, [])
    drag('dragEnd')

    expect(view.objectOf('twin')?.position.x).toBeCloseTo(7)
  })
})

describe('an actor of the scene sharing its id with a stand-in', () => {
  /** A click let go over the middle of a view's canvas, as the pointer makes one. */
  const click = (canvas: HTMLCanvasElement) => {
    for (const type of ['pointerdown', 'pointerup']) {
      // jsdom has no PointerEvent: a MouseEvent of the pointer's type carries what a click reads.
      const event = new MouseEvent(type, { button: 0, bubbles: true, clientX: 50, clientY: 40 })
      Object.defineProperties(event, { offsetX: { value: 50 }, offsetY: { value: 40 } })
      canvas.dispatchEvent(event)
    }
  }

  /** The world's ray meeting `object`: all a pick reads of a hit. */
  const hitOn = (object: Object3D | null) =>
    // `as`: a hit as the engine answers one, of which a pick reads the object alone.
    ({ object, point: { x: 0, y: 0, z: 0 } }) as unknown as Awaited<ReturnType<World['raycast']>>

  // Converted to the sequence's own and the scene's step undone, both hold the id: what is clicked,
  // framed or read is told apart by where it hangs, never by its id alone.
  it('is picked, read and framed as the scene’s, its stand-in as the sequence’s', async () => {
    const onPick = vi.fn()
    const onPickSpawn = vi.fn(() => true)
    scene = createViewport(testEngine, canvasInPage(), NO_ASSETS, {
      ...EVENTS,
      onPick,
      onPickSpawn,
    })
    const twin = { ...createActor('mesh', { name: 'Twin' }), id: 'twin' }
    scene.sync({ ...emptyLevel('Main'), actors: [twin] }, [])
    const into = canvasInPage()
    // jsdom lays nothing out: a ray is aimed through a canvas of some size.
    Object.defineProperties(into, { clientWidth: { value: 100 }, clientHeight: { value: 80 } })
    const view = scene.addView(into, () => undefined)
    view.spawnPreview({ ...twin, transform: { ...twin.transform, position: [20, 0, 0] } })
    const own = view.objectOf('twin')
    const standIn = view.standInOf('twin')
    expect(own).not.toBeNull()
    expect(standIn).not.toBeNull()
    expect(standIn).not.toBe(own)
    const hits = vi.spyOn(scene.world, 'raycast')

    hits.mockResolvedValueOnce(hitOn(own))
    click(into)
    await vi.waitFor(() => expect(onPick).toHaveBeenCalledWith('twin', false))
    expect(onPickSpawn).not.toHaveBeenCalled()
    hits.mockResolvedValueOnce(hitOn(standIn))
    click(into)
    await vi.waitFor(() => expect(onPickSpawn).toHaveBeenCalledWith('twin'))

    view.frame([], ['twin'])
    expect(view.cameraPose().target[0]).toBeCloseTo(20, 0)
    view.frame(['twin'])
    expect(view.cameraPose().target[0]).toBeCloseTo(0, 0)
  })
})

describe('a sequence’s own stage', () => {
  // A world of its own, which is the sequence's view: its own eye draws what the sequence carries.
  it('draws the sequence’s stand-ins through its own eye', () => {
    scene = createViewport(testEngine, canvasInPage(), NO_ASSETS, { ...EVENTS, stage: true })
    const ghost = createActor('mesh', { name: 'Ghost' })

    scene.spawnPreview(ghost)
    const standIns = scene.standInOf(ghost.id)?.parent ?? null

    expect(standIns).not.toBeNull()
    expect(hides(scene.world.camera, standIns)).toBe(false)
    expect(hides(scene.sight.camera, standIns)).toBe(false)
  })

  // Closed with its tab: what was lent to its preview given back while the world stands, then
  // the world itself, and every view, frame hook and listener of it.
  it('gives back what was lent before its world goes, then lets the world go', () => {
    const { engine, createWorld } = countingEngine()
    const stage = createViewport(engine, canvasInPage(), NO_ASSETS, { ...EVENTS, stage: true })
    expect(createWorld).toHaveBeenCalledTimes(1)
    const goes = vi.spyOn(stage.world, 'dispose')
    const order: string[] = []
    const off = stage.onClose(() => order.push(goes.mock.calls.length === 0 ? 'lent back' : 'late'))
    goes.mockImplementation(() => void order.push('world gone'))

    stage.dispose()

    expect(order).toEqual(['lent back', 'world gone'])
    off()
  })
})
