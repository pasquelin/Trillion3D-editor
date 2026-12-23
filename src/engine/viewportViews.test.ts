// @vitest-environment jsdom
import type { Camera, Object3D, Outline, TransformControls, World } from 'trillion3d'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { at, createActor, emptyLevel } from '@/model/factory'
import type { Actor, ActorOf, Level, Vec3 } from '@/model/level'
import { DEFAULT_SHOW_FLAGS } from '@/features/viewport/showFlags'
import { PAINTED_SKIES } from '@/stores/livePictures'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { projectOfModules } from '@/testing/project-fixtures'
import { isRecord } from '@shared/guards'
import { isMesh } from '@/runtime/meshes'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine } from '@/testing/engine-fixtures'
import { requireFoliageView } from './foliageViewRegistry'
import type { Engine } from './loadEngine'
import { isSeeThrough, markersIn } from './markerPaint'
import { currentTerrainView } from './terrainViewRegistry'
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
  avatar: false,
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

type FrameHook = Parameters<World['onFrame']>[0]

/** The engine's own runtime whose worlds' frames the test draws (`draw`): jsdom draws none. */
function framingEngine() {
  const hooks = new Set<FrameHook>()
  const createWorld = (...given: Parameters<Engine['createWorld']>) => {
    const world = testEngine.createWorld(...given)
    const listen = world.onFrame.bind(world)
    Object.defineProperty(world, 'onFrame', {
      value: (hook: FrameHook) => {
        hooks.add(hook)
        const off = listen(hook)
        return () => {
          hooks.delete(hook)
          off()
        }
      },
    })
    return world
  }
  // `as`: the engine's module with its worlds' frames heard; every other member read through it.
  const engine = Object.create(testEngine, { createWorld: { value: createWorld } }) as Engine
  // `as`: a frame as the engine hands one, of which the view reads its delta and its size.
  const frame = {
    delta: 0,
    metrics: { renderWidth: 1, renderHeight: 1, frameVerdict: 'still' },
  } as unknown as Parameters<FrameHook>[0]
  const draw = () => {
    for (const hook of [...hooks]) hook(frame)
  }
  return { engine, draw }
}

/** A cinema camera that shows its focus plane. */
function lensWithPlane(): ActorOf<'camera'> {
  const made = createActor('camera', { name: 'Lens' })
  if (made.kind !== 'camera') throw new Error('a camera actor')
  return { ...made, cine: { focusMethod: 'manual' }, focusPlane: true }
}

/** A canvas of the page measured as a laid out one would be: jsdom lays nothing out. */
function sizedCanvas(): HTMLCanvasElement {
  const canvas = canvasInPage()
  Object.defineProperties(canvas, { clientWidth: { value: 100 }, clientHeight: { value: 80 } })
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 0, y: 0, width: 100, height: 80 }),
  )
  return canvas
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

describe('the show flag of the post-process', () => {
  // The motion blur's own amount is above 0: a level that sets it to 0 let go would blur.
  it('takes the bloom and the motion blur off the image, and puts them back in their order', () => {
    scene = createViewport(testEngine, canvasInPage(), NO_ASSETS, EVENTS)
    const level = emptyLevel('Main')
    scene.sync(
      {
        ...level,
        settings: {
          ...level.settings,
          post: { motionBlur: { amount: 0 }, bloom: { intensity: 2 } },
        },
      },
      [],
    )
    const kinds = () => scene?.world.effects.passes.map(pass => pass.kind)
    const blur = () => scene?.world.effects.passes.find(pass => pass.kind === 'motionBlur')
    const whole = kinds()
    expect(whole).toEqual(expect.arrayContaining(['bloom', 'motionBlur']))
    expect(blur()).toMatchObject({ amount: 0 })

    scene.setShowFlags({ ...DEFAULT_SHOW_FLAGS, postProcess: false })
    expect(kinds()).toEqual(whole?.filter(kind => kind !== 'bloom' && kind !== 'motionBlur'))
    scene.setShowFlags(DEFAULT_SHOW_FLAGS)
    expect(kinds()).toEqual(whole)
    expect(blur()).toMatchObject({ amount: 0 })
  })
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

  // Seen in a review: a stand-in built during the preview, in a display mode that is not lit, wore
  // its own material until the scene's next sync.
  it('dresses a stand-in in the display mode as it comes, and gives its material back after', async () => {
    scene = createViewport(testEngine, canvasInPage(), NO_ASSETS, EVENTS)
    const view = scene.addView(canvasInPage(), () => undefined)
    scene.setDisplay('solid')
    const ghost = createActor('mesh', { name: 'Ghost' })

    view.spawnPreview(ghost)
    const standIn = view.standInOf(ghost.id)
    const mesh = standIn && isMesh(standIn) ? standIn : null
    if (!mesh) throw new Error('a mesh stand-in')
    const own = mesh.material
    await Promise.resolve()

    expect(mesh.material).not.toBe(own)
    scene.setDisplay('shaded')
    expect(mesh.material).toBe(own)
  })

  // Out of the world by its Spawned track as the mode changed, it was skipped: back in, it wore the
  // solid view's clay in the lit one for good, or its own material in the solid one.
  it('dresses a stand-in out of the world as the mode changes, for its return', async () => {
    scene = createViewport(testEngine, canvasInPage(), NO_ASSETS, EVENTS)
    const view = scene.addView(canvasInPage(), () => undefined)
    scene.setDisplay('solid')
    const ghost = createActor('mesh', { name: 'Ghost' })
    const { presence } = view.spawnPreview(ghost)
    const standIn = view.standInOf(ghost.id)
    const mesh = standIn && isMesh(standIn) ? standIn : null
    if (!mesh) throw new Error('a mesh stand-in')
    const own = mesh.material
    await Promise.resolve()

    presence.spawned = false
    scene.setDisplay('shaded')
    presence.spawned = true
    expect(mesh.material).toBe(own)

    presence.spawned = false
    scene.setDisplay('solid')
    presence.spawned = true
    expect(mesh.material).not.toBe(own)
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
  // A spawnable picked is outlined, in the handles of the views that draw it — the sequence's —,
  // never in the scene's own tab, which leaves it out.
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

  // Its Spawned track has it out of the world, nothing is held there — nor while the one it hangs
  // on is out —, and it is held again as it comes back.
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

  // A camera that aims is stood where it aims each frame by the preview: not the one the handles
  // drag, whose release reads where they left it.
  it('is held by the handles from the press to the release', () => {
    const ghost = createActor('mesh', { name: 'Ghost' })
    const { view, standIn, drag } = picked(ghost, { onMoveSpawn: () => true })
    expect(view.heldByHandles(standIn)).toBe(false)

    drag('dragStart')
    expect(view.heldByHandles(standIn)).toBe(true)
    drag('dragEnd')
    expect(view.heldByHandles(standIn)).toBe(false)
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

describe('a camera’s focus plane', () => {
  // At the engine's default focus, a kilometre away and as wide: F with nothing picked, the framing
  // at a scene's opening and the quad's side views backed off as far.
  it('is left out of the level framed whole', () => {
    scene = createViewport(testEngine, canvasInPage(), NO_ASSETS, EVENTS)
    scene.sync({ ...emptyLevel('Main'), actors: [createActor('mesh'), lensWithPlane()] }, [])
    const plane = markersIn(scene.root).find(isSeeThrough)?.children[0]
    if (!plane) throw new Error('a focus plane for the camera')
    plane.scale.set(1150, 650, 1)
    plane.position.set(0, 0, -1000)

    scene.frame([])

    const { position, target } = scene.cameraPose()
    const reach = Math.hypot(...position.map((value, axis) => value - (target[axis] ?? 0)))
    expect(reach).toBeLessThan(50)
  })

  // Seen through, no click lands on it: the wheel zoomed onto it, and an orbit turned about it.
  it('takes no pivot of the wheel', async () => {
    const canvas = sizedCanvas()
    scene = createViewport(testEngine, canvas, NO_ASSETS, EVENTS)
    scene.sync({ ...emptyLevel('Main'), actors: [lensWithPlane()] }, [])
    const hits = vi.spyOn(scene.world, 'raycast').mockResolvedValue(null)

    canvas.dispatchEvent(
      new WheelEvent('wheel', { deltaY: 100, clientX: 50, clientY: 40, cancelable: true }),
    )

    await vi.waitFor(() => expect(hits).toHaveBeenCalled())
    const plane = markersIn(scene.root).find(isSeeThrough)
    const asked: unknown = hits.mock.calls[0]?.[1]
    const skipped = isRecord(asked) && Array.isArray(asked.skip) ? asked.skip : []
    expect(plane).toBeDefined()
    // By identity: a deep comparison walks the engine's whole node.
    expect(skipped.includes(plane)).toBe(true)
  })
})

describe('a scene’s view while the project switches the animation off', () => {
  /** The focus planes a view of `root` draws now. */
  const planes = (root: Object3D) => markersIn(root).find(isSeeThrough)?.children.length ?? 0

  // A lens is the animation's (`animationBuilt`): the switch is heard at once, the scene unchanged.
  it('draws no camera’s focus plane, and draws it again once the animation is back', () => {
    const view = createViewport(testEngine, canvasInPage(), NO_ASSETS, EVENTS)
    scene = view
    view.sync({ ...emptyLevel('Main'), actors: [lensWithPlane()] }, [])
    expect(planes(view.root)).toBe(1)

    try {
      useProjectStore.setState({ project: projectOfModules({ animation: false }) })
      expect(planes(view.root)).toBe(0)
      useProjectStore.setState({ project: projectOfModules({}) })
      expect(planes(view.root)).toBe(1)
    } finally {
      useProjectStore.setState({ project: null })
    }
  })
})

describe('the selection followed', () => {
  // « Suivre la sélection »: another stand-in picked 30 m away was leapt to in one frame, and the
  // scene's own eye, which draws none, shifted after it.
  it('seats afresh on another stand-in, followed in the sequence’s view alone', () => {
    const { engine, draw } = framingEngine()
    scene = createViewport(engine, canvasInPage(), NO_ASSETS, EVENTS)
    const view = scene.addView(canvasInPage(), () => undefined)
    const near = createActor('mesh', { name: 'Near' })
    const far = { ...createActor('mesh', { name: 'Far' }), transform: at([30, 0, 0]) }
    view.spawnPreview(near)
    view.spawnPreview(far)
    view.setSpawnPicked(near.id)
    view.setFollowing(true)
    scene.setFollowing(true)
    draw()
    const seen = view.cameraPose()
    const sceneSeen = scene.cameraPose()

    view.setSpawnPicked(far.id)
    draw()
    expect(view.cameraPose()).toEqual(seen)
    expect(scene.cameraPose()).toEqual(sceneSeen)

    const standIn = view.standInOf(far.id)
    if (!standIn) throw new Error('the far stand-in')
    standIn.position.x += 10
    draw()
    expect(view.cameraPose().position[0]).toBeCloseTo(seen.position[0] + 10)
    expect(scene.cameraPose()).toEqual(sceneSeen)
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

describe('the world of a reference image', () => {
  // It took the scene's terrain and foliage views' place, and left none when it closed: the brushes
  // and `foliage.stats` answered no view any more.
  it('leaves the scene’s terrain and foliage views the ones the actions reach', async () => {
    scene = createViewport(testEngine, canvasInPage(), NO_ASSETS, EVENTS)
    await scene.settled()
    const [terrain, foliage] = [currentTerrainView(), requireFoliageView()]
    expect(terrain).not.toBeNull()

    const reference = createViewport(testEngine, canvasInPage(), NO_ASSETS, EVENTS, {
      project: null,
      level: null,
      reference: 2,
    })
    await reference.settled()
    expect(currentTerrainView()).toBe(terrain)
    expect(requireFoliageView()).toBe(foliage)
    reference.dispose()
    expect(currentTerrainView()).toBe(terrain)
    expect(requireFoliageView()).toBe(foliage)
  })
})

describe('the terrain and foliage views of several tabs', () => {
  // The last one opened took the scene's place, and left none when it closed.
  it('answers the ones of the document edited, whichever opened last or closed', async () => {
    scene = createViewport(testEngine, canvasInPage(), NO_ASSETS, EVENTS)
    await scene.settled()
    const [terrain, foliage] = [currentTerrainView(), requireFoliageView()]
    const expectScene = () => {
      expect(currentTerrainView()).toBe(terrain)
      expect(requireFoliageView()).toBe(foliage)
    }

    const model = { ...EVENTS, model: true, document: 'model:Statue' }
    const statue = createViewport(testEngine, canvasInPage(), NO_ASSETS, model)
    const stage = createViewport(testEngine, canvasInPage(), NO_ASSETS, { ...EVENTS, stage: true })
    await Promise.all([statue.settled(), stage.settled()])
    expectScene()

    useLevelStore.setState({ document: 'model:Statue' })
    expect(currentTerrainView()).not.toBeNull()
    expect(currentTerrainView()).not.toBe(terrain)
    expect(requireFoliageView()).not.toBe(foliage)

    useLevelStore.setState({ document: EVENTS.document })
    statue.dispose()
    stage.dispose()
    expectScene()
  })
})
