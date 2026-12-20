import type { FrameVerdict } from 'trillion3d'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import { readFrames, showEngineStats, watchFrames } from './frameReadout'

/** A project as its file holds it. */
const PROJECT = {
  format: 't3d-project',
  version: 1,
  id: 'stats',
  name: 'Stats',
  description: '',
  startLevel: 'Scenes/Main.scene.json',
  created: 1,
  template: 'blank',
}

type Metrics = {
  cpuFrameMs: number
  gpuFrameMs?: number | null
  gpuPassMs?: { frame: number } | null
  displayRefreshMs?: number | null
  cadenceTicks?: number | null
  frameHeld?: boolean
  frameVerdict?: FrameVerdict
  owedShown?: number | null
  owedShownCount?: number | null
  views?: {
    index?: number
    frameVerdict: FrameVerdict
    gpuFrameMs?: number | null
    gpuPassMs?: { frame: number } | null
  }[]
}

/** The engine's verdicts, as it names them. */
const HELD = new Set<FrameVerdict>(['still', 'heldOnAnswer', 'targetsAwaited', 'notDrawn'])
const ENGINE = {
  SHOWN_FRAME_VERDICTS: new Set<FrameVerdict>(['drawn', 'swapped', 'noiseFinal']),
  HELD_FRAME_VERDICTS: HELD,
}

/** The display's clock the worlds' frames begin on, ms, which the test moves by hand. */
const display = { ms: 0 }
const clock = () => display.ms

/**
 * A world whose frames the test draws by hand: each frame begins `afterMs` after the one before
 * on the display's clock. The engine bounds the world's step after a long gap (one running
 * interval where the gap passes four of them): `realDelta` is handed as it would, so a reader of
 * the step would see no hitch.
 */
function fakeWorld() {
  let hook: ((frame: { realDelta: number; metrics: Metrics }) => void) | null = null
  let lastMs = Number.NaN
  const frame = (afterMs: number, metrics: Partial<Metrics> = {}) => {
    display.ms += afterMs
    const bounded = afterMs > 4 * lastMs
    const realDelta = (bounded ? lastMs : afterMs) / 1000
    if (!bounded) lastMs = afterMs
    const frameVerdict = metrics.frameVerdict ?? 'drawn'
    hook?.({
      realDelta,
      metrics: {
        cpuFrameMs: 4,
        displayRefreshMs: 20,
        frameHeld: HELD.has(frameVerdict),
        ...metrics,
        frameVerdict,
      },
    })
  }
  return {
    // `as`: only `onFrame` of the world is read, and only `metrics` of its frame.
    world: {
      onFrame(next: typeof hook) {
        hook = next
        return () => {
          hook = null
        }
      },
    } as unknown as Parameters<typeof watchFrames>[0],
    frame,
    /** `times` frames `afterMs` apart, each `metrics`. */
    frames(times: number, afterMs: number, metrics: Partial<Metrics> = {}) {
      for (let at = 0; at < times; at++) frame(afterMs, metrics)
    },
  }
}

const stops: (() => void)[] = []
const watching = () => {
  const fake = fakeWorld()
  stops.push(watchFrames(fake.world, ENGINE, clock))
  return fake
}
/** The readout at the display's clock now. */
const read = () => readFrames(display.ms)

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.unstubAllGlobals()
  display.ms = 0
})

const AT_REST = {
  fps: null,
  ms: null,
  worstMs: null,
  cpuMs: null,
  gpuMs: null,
  waitMs: null,
  pace: null,
}

describe('the readout of the frames', () => {
  // 51 frames 20 ms apart: the first has no image before it, the 50 others fill the second.
  it('reads the images of the last second over the time they stayed on screen', () => {
    watching().frames(51, 20)

    expect(read()).toEqual({
      fps: 50,
      ms: 20,
      worstMs: 20,
      cpuMs: 4,
      gpuMs: null,
      waitMs: 16,
      pace: 'fits',
    })
  })

  // One image stays 200 ms: the engine's step reads it as a pause and hands 20 ms, but the
  // display's clock saw it. 39 images of 20 ms and one of 200: 40 images in 980 ms.
  it('counts a hitch at its real length, in the mean and as the worst image', () => {
    const world = watching()
    world.frames(40, 20)
    world.frame(200)

    expect(read()).toMatchObject({ fps: 41, ms: 24.5, worstMs: 200, pace: 'late' })
  })

  // The case seen in the header: « 2 FPS │ 10,6 ms ». One image waited 24 frames held on the
  // device: the last image alone read 2 a second beside the mean work. Over the second, 20 images
  // in 880 ms, the longest 500 ms.
  it('gives the frames held empty to the next image, inside the second’s mean', () => {
    const world = watching()
    world.frames(20, 20, { cpuFrameMs: 10.6 })
    world.frames(24, 20, { frameVerdict: 'heldOnAnswer' })
    world.frame(20, { cpuFrameMs: 10.6 })

    expect(read()).toMatchObject({ fps: 23, ms: 44, worstMs: 500, cpuMs: 10.6 })
  })

  // A still scene waited for nothing: the image after it took one frame, not the rest.
  it('gives an image none of a still scene’s frames', () => {
    const world = watching()
    world.frames(11, 20)
    world.frames(30, 20, { frameVerdict: 'still' })
    world.frame(20)

    expect(read()).toMatchObject({ fps: 50, ms: 20, worstMs: 20 })
  })

  // A scene loading draws its images unseen; a frame asked and not drawn shows the image before:
  // the canvas waits all that time.
  it('gives an image the frames drawn unseen or not drawn before it', () => {
    const world = watching()
    world.frames(2, 20)
    world.frames(3, 20, { frameVerdict: 'withheld' })
    world.frames(1, 20, { frameVerdict: 'notDrawn' })
    world.frame(20)

    expect(read()).toMatchObject({ fps: 17, ms: 60, worstMs: 100 })
  })

  // A paced loop draws each image for a later slot; the frame of its present tells it shown.
  it('counts an image drawn for its slot at the frame that tells it shown', () => {
    const world = watching()
    world.frame(20, { frameVerdict: 'drawnOwed' })
    for (let image = 1; image <= 50; image++)
      world.frame(20, { frameVerdict: 'drawnOwed', owedShown: image, owedShownCount: 1 })

    expect(read()).toMatchObject({ fps: 50, ms: 20, worstMs: 20 })
  })

  // Two images went on between two frames 40 ms apart: each stayed 20 ms.
  it('shares a frame’s time between the images it tells shown', () => {
    const world = watching()
    world.frame(20)
    world.frame(40, { frameVerdict: 'drawn', owedShown: 7, owedShownCount: 1 })

    expect(read()).toMatchObject({ fps: 50, ms: 20, worstMs: 20 })
  })

  it('puts no second image on the screen in one display frame', () => {
    const world = watching()
    world.frames(11, 20)
    world.frame(0)

    expect(read()).toMatchObject({ fps: 50, ms: 20 })
  })

  // The engine hands the device's last sample on every frame until the next lands.
  it('counts each sample of the device once, by the image it describes', () => {
    const world = watching()
    world.frame(20)
    world.frames(4, 20, { gpuFrameMs: 8, gpuPassMs: { frame: 1 } })
    world.frame(20, { gpuFrameMs: 12, gpuPassMs: { frame: 5 } })
    // Its timer closed, the engine keeps its last sample: no new one.
    world.frames(20, 20, { gpuFrameMs: 12, gpuPassMs: { frame: 5 } })

    expect(read()).toMatchObject({ gpuMs: 10, waitMs: 10 })
  })

  // A sequence's tab's view of the scene, the quad layout's three other views: drawn while the
  // world's own view, which nothing moved, holds its image.
  it('counts the images of a view drawn beside the world’s own, which holds', () => {
    const world = watching()
    world.frames(51, 20, { frameVerdict: 'still', views: [{ frameVerdict: 'drawn' }] })
    expect(read().fps).toBe(50)

    world.frames(51, 20, { frameVerdict: 'still', views: [{ frameVerdict: 'still' }] })
    expect(read()).toEqual(AT_REST)
  })

  // The quad layout, a sequence's tab: the device draws every view of the frame, each timed
  // apart. The main one's sample, its view holding, is handed again; a view's own lags its image
  // by a few frames. Each new sample writes the frame's whole device time, every view's last
  // sample added: 5 + 6, then 5 + 8 + 8 + 8, then the main one's new 5 + 8 + 8 + 8, the two views
  // the last frame did not draw still listed within the second. (11 + 29 + 29) / 3 = 23.
  it('counts each view’s device sample once, by its own image', () => {
    const world = watching()
    const beside = (image: number, times: number[]): Metrics['views'] =>
      times.map((gpuFrameMs, index) => ({
        index,
        frameVerdict: 'drawn',
        gpuFrameMs,
        gpuPassMs: { frame: image },
      }))
    world.frame(20)
    world.frame(20, { gpuFrameMs: 5, gpuPassMs: { frame: 1 }, views: beside(1, [6]) })
    world.frames(2, 20, {
      frameVerdict: 'still',
      gpuFrameMs: 5,
      gpuPassMs: { frame: 1 },
      views: beside(2, [8, 8, 8]),
    })
    world.frame(20, { gpuFrameMs: 5, gpuPassMs: { frame: 3 }, views: beside(2, [8]) })

    expect(read().gpuMs).toBe(23)
  })

  // A view no frame listed for a second is gone: its last sample no longer adds. Two seconds on,
  // the window holds only the main view's time.
  it('stops adding the device time of a view gone', () => {
    const world = watching()
    world.frame(20)
    world.frame(20, {
      gpuFrameMs: 5,
      gpuPassMs: { frame: 1 },
      views: [{ index: 0, frameVerdict: 'drawn', gpuFrameMs: 9, gpuPassMs: { frame: 1 } }],
    })
    for (let image = 2; image <= 110; image++)
      world.frame(20, { gpuFrameMs: 5, gpuPassMs: { frame: image } })

    expect(read().gpuMs).toBe(5)
  })

  // The main view holds for two seconds, its old sample handed again; a view beside draws. The
  // window holds only the view's time: the main view's sample is older than the second.
  it('stops adding the main view’s sample once older than the window', () => {
    const world = watching()
    world.frame(20)
    world.frame(20, { gpuFrameMs: 5, gpuPassMs: { frame: 1 } })
    for (let image = 1; image <= 110; image++)
      world.frame(20, {
        frameVerdict: 'still',
        gpuFrameMs: 5,
        gpuPassMs: { frame: 1 },
        views: [{ index: 0, frameVerdict: 'drawn', gpuFrameMs: 9, gpuPassMs: { frame: image } }],
      })

    expect(read().gpuMs).toBe(9)
  })

  // A view gone for a second comes back, the engine handing its old sample again: that sample is
  // not new, and adds nothing until the view's next one lands.
  it('adds nothing of a view back with its old sample', () => {
    const world = watching()
    const view: NonNullable<Metrics['views']>[number] = {
      index: 0,
      frameVerdict: 'drawn',
      gpuFrameMs: 9,
      gpuPassMs: { frame: 1 },
    }
    let image = 1
    world.frame(20)
    world.frame(20, { gpuFrameMs: 5, gpuPassMs: { frame: image }, views: [view] })
    for (let at = 0; at < 60; at++)
      world.frame(20, { gpuFrameMs: 5, gpuPassMs: { frame: (image += 1) } })
    for (let at = 0; at < 55; at++)
      world.frame(20, { gpuFrameMs: 5, gpuPassMs: { frame: (image += 1) }, views: [view] })

    expect(read().gpuMs).toBe(5)
  })

  // The loop sleeps on a still scene and wakes seconds later (the engine's pause: a gap past
  // `LATE_FRAMES` of its running intervals): the sleep is no image's time.
  it('gives no image the time the loop slept through a still scene', () => {
    const world = watching()
    world.frames(51, 20)
    world.frame(20, { frameVerdict: 'still' })
    world.frame(5000)
    expect(read()).toEqual(AT_REST)

    world.frame(20)
    expect(read()).toMatchObject({ fps: 50, ms: 20, worstMs: 20, pace: 'fits' })
  })

  // A paced loop: the still frame tells shown the last image drawn for its slot, then sleeps.
  it('gives no image the sleep after a still frame that tells an image shown', () => {
    const world = watching()
    world.frame(20, { frameVerdict: 'drawnOwed' })
    for (let image = 1; image <= 50; image++)
      world.frame(20, { frameVerdict: 'drawnOwed', owedShown: image, owedShownCount: 1 })
    world.frame(20, { frameVerdict: 'still', owedShown: 51, owedShownCount: 1 })
    world.frame(5000)

    expect(read()).toMatchObject({ fps: null, worstMs: null })
    world.frame(20)
    expect(read().worstMs).not.toBe(5000)
    expect(read()).toMatchObject({ fps: 50, ms: 20, worstMs: 20 })
  })

  // A frame asked and not drawn ran no render of an image: its CPU time is no image's.
  it('reads the CPU time over the frames that drew an image alone', () => {
    const world = watching()
    world.frames(11, 20)
    world.frames(10, 20, { frameVerdict: 'notDrawn', cpuFrameMs: 1 })
    world.frame(20)

    expect(read().cpuMs).toBe(4)
  })

  it('reads a rate below ten to a tenth, never as one', () => {
    watching().frames(3, 400)

    expect(read()).toMatchObject({ fps: 2.5, ms: 400 })
  })

  it('weighs the work against the time the pace gives each image', () => {
    const world = watching()
    world.frames(11, 20, { cpuFrameMs: 15.9 })
    expect(read().pace).toBe('fits')

    world.frames(51, 20, { cpuFrameMs: 16 })
    expect(read().pace).toBe('near')

    // On a 10 ms display paced at every second refresh, 20 ms is each image's time.
    world.frames(51, 20, { cpuFrameMs: 4, displayRefreshMs: 10, cadenceTicks: 2 })
    expect(read().pace).toBe('fits')
  })

  // The page hidden, the browser gives it no frame: the gap is no image's.
  it('gives no image the time the page was hidden', () => {
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    vi.stubGlobal('document', page)
    const world = watching()
    world.frames(11, 20)
    page.visibilityState = 'hidden'
    page.dispatchEvent(new Event('visibilitychange'))
    world.frame(5000)
    world.frame(20)

    expect(read()).toMatchObject({ fps: 50, worstMs: 20 })
  })

  it('counts no image of the world’s first frame, which has none before it', () => {
    watching().frame(20)

    expect(read()).toEqual(AT_REST)
  })

  it('says nothing is drawn once the last second showed no image', () => {
    const world = watching()
    world.frames(30, 20)
    world.frames(51, 20, { frameVerdict: 'still' })

    expect(read()).toEqual(AT_REST)
  })

  it('takes the busiest world', () => {
    const one = watching()
    const two = watching()
    for (let at = 0; at < 50; at++) {
      one.frame(10)
      if (at % 5 === 0) two.frame(0, { cpuFrameMs: 9 })
    }

    expect(read()).toMatchObject({ fps: 100, cpuMs: 4 })
  })

  it('forgets a world once it stops', () => {
    const { world, frames } = fakeWorld()
    const stop = watchFrames(world, ENGINE, clock)
    frames(11, 20)

    stop()

    expect(read()).toEqual(AT_REST)
  })
})

describe('the engine’s statistics panel', () => {
  // The project's off is the editor's word on the world (`applyProjectModules`), over this one.
  it('is the page’s word on its module, whatever the project says of it', () => {
    useProjectStore.setState({ project: Project.parse({ ...PROJECT, modules: { stats: false } }) })
    const writes: string[] = []
    const world = {
      modules: {
        set: (name: string, value: unknown) => void writes.push(`set ${name} ${String(value)}`),
        clear: (name: string) => void writes.push(`clear ${name}`),
      },
      invalidate: () => {},
    }

    // `as`: the panel writes the world's modules and asks a frame, nothing else of it.
    showEngineStats(world as unknown as Parameters<typeof showEngineStats>[0], true)
    showEngineStats(world as unknown as Parameters<typeof showEngineStats>[0], false)

    expect(writes).toEqual(['set stats true', 'clear stats'])
  })
})
