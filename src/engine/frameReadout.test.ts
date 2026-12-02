import type { FrameVerdict } from 'trillion3d'
import { afterEach, describe, expect, it } from 'vitest'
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

type Frame = {
  realDelta: number
  metrics: {
    cpuFrameMs: number
    gpuFrameMs?: number | null
    gpuTimer?: { sampleEveryFrames: number } | null
    displayRefreshMs?: number | null
    cadenceTicks?: number | null
    frameHeld?: boolean
    frameVerdict?: FrameVerdict
    views?: { frameVerdict: FrameVerdict; gpuFrameMs?: number | null }[]
  }
}

/** The engine's verdicts, as it names them. */
const HELD = new Set<FrameVerdict>(['still', 'heldOnAnswer', 'targetsAwaited'])
const ENGINE = {
  SHOWN_FRAME_VERDICTS: new Set<FrameVerdict>(['drawn', 'swapped', 'noiseFinal']),
  HELD_EMPTY_VERDICTS: new Set<FrameVerdict>(['heldOnAnswer', 'targetsAwaited']),
}

/** A world whose frames the test draws by hand, `intervalMs` apart, each `cpuFrameMs` long. */
function fakeWorld() {
  let hook: ((frame: Frame) => void) | null = null
  const frame = (metrics: Frame['metrics'], realDelta = 1 / 60) =>
    hook?.({
      realDelta,
      metrics: { frameHeld: HELD.has(metrics.frameVerdict ?? 'drawn'), ...metrics },
    })
  return {
    // `as`: only `onFrame` of the world is read, and only `realDelta` and `metrics` of its frame.
    world: {
      onFrame(next: (frame: Frame) => void) {
        hook = next
        return () => {
          hook = null
        }
      },
    } as unknown as Parameters<typeof watchFrames>[0],
    draw: (
      times: number,
      intervalMs = 1000 / 60,
      cpuFrameMs = 4,
      frameVerdict: FrameVerdict = 'drawn',
    ) => {
      for (let at = 0; at < times; at++)
        frame({ cpuFrameMs, displayRefreshMs: 1000 / 60, frameVerdict }, intervalMs / 1000)
    },
    /** Frames its own view holds, a view beside it given `frameVerdict` in each. */
    drawBeside: (times: number, frameVerdict: FrameVerdict) => {
      for (let at = 0; at < times; at++)
        frame({ cpuFrameMs: 4, frameVerdict: 'still', views: [{ frameVerdict }] })
    },
    /** An image at 60 Hz whose device time the engine measured, or not. */
    timed: (cpuFrameMs: number, gpuFrameMs: number | null, sampleEveryFrames = 1) =>
      frame({ cpuFrameMs, gpuFrameMs, gpuTimer: { sampleEveryFrames }, frameVerdict: 'drawn' }),
    /** Frames its own view holds at 60 Hz, for `frameVerdict`. */
    hold: (times: number, frameVerdict: FrameVerdict) => {
      for (let at = 0; at < times; at++) frame({ cpuFrameMs: 1, frameVerdict })
    },
    /** A frame at 60 Hz whose views beside the main one drew, each timed, the main one held or
     *  timed `gpuFrameMs`. */
    besideTimed: (mainHeld: boolean, beside: number[], gpuFrameMs: number | null = null) =>
      frame({
        cpuFrameMs: 4,
        gpuFrameMs,
        frameVerdict: mainHeld ? 'still' : 'drawn',
        views: beside.map(ms => ({ frameVerdict: 'drawn', gpuFrameMs: ms })),
      }),
    /** An image `cpuFrameMs` long on a display refreshing every `refreshMs`, shown every
     *  `cadenceTicks` refreshes. */
    paced: (cpuFrameMs: number, refreshMs: number, cadenceTicks: number | null) =>
      frame(
        { cpuFrameMs, displayRefreshMs: refreshMs, cadenceTicks, frameVerdict: 'drawn' },
        (refreshMs * (cadenceTicks ?? 1)) / 1000,
      ),
    /** The world's first frame: no interval before it. */
    first: () => frame({ cpuFrameMs: 4, frameVerdict: 'drawn' }, 0),
  }
}

const stops: (() => void)[] = []
const watching = () => {
  const fake = fakeWorld()
  stops.push(watchFrames(fake.world, ENGINE))
  return fake
}

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

const AT_REST = { fps: null, meanFps: null, ms: null, pace: null }

describe('the readout of the frames', () => {
  it('says the last image’s rate, the mean rate, the mean work and its pace', () => {
    const world = watching()
    world.draw(3, 1000 / 60, 4)
    world.draw(1, 1000 / 30, 8)

    // Four images in 83,3 ms; the last took two refreshes.
    expect(readFrames()).toEqual({ fps: 30, meanFps: 48, ms: 5, pace: 'fits' })
  })

  // After a still frame the device's timer owes a few images their sample: they are no zero.
  it('takes the work as the longer of the CPU’s mean and the device’s, over its sampled images', () => {
    const world = watching()
    world.timed(4, 9)
    world.timed(6, null)

    expect(readFrames().ms).toBe(9)
  })

  // A 120 Hz display the engine paces at 60: each shown image has two refreshes.
  it('weighs the work against the time the pace gives each image', () => {
    const world = watching()
    world.paced(10, 1000 / 120, 2)
    expect(readFrames().pace).toBe('fits')

    world.paced(10, 1000 / 120, null)
    expect(readFrames().pace).toBe('late')
  })

  // 16,66 ms reads 16,7 against a 16,67 ms budget: the figure rounds, the pace does not.
  it('sets the pace by the work itself, not its rounded figure', () => {
    const world = watching()
    world.paced(16.66, 1000 / 60, 1)

    expect(readFrames()).toMatchObject({ ms: 16.7, pace: 'near' })
  })

  it('reads one image a second at least, never none', () => {
    watching().draw(1, 5000)

    expect(readFrames()).toMatchObject({ fps: 1, meanFps: 1 })
  })

  // A scene loading draws its images unseen: the canvas still shows the one before.
  it('counts no image drawn and not shown', () => {
    watching().draw(30, 1000 / 60, 4, 'withheld')

    expect(readFrames()).toEqual(AT_REST)
  })

  // The automatic render scale switched off, nothing times the device any more: the engine still
  // hands its last sample, which may be from long ago.
  it('leaves out a device time once the device’s timer is closed', () => {
    const world = watching()
    world.timed(4, 9)
    readFrames()
    world.timed(4, 9, Infinity)

    expect(readFrames().ms).toBe(4)
  })

  // A compile or a buffer the device still owes holds the image: the next one came that much later.
  it('gives an image the frames held empty before it, and not those of a still scene', () => {
    const world = watching()
    world.draw(1)
    world.hold(2, 'heldOnAnswer')
    world.draw(1)
    expect(readFrames()).toMatchObject({ fps: 20, meanFps: 30 })

    world.hold(30, 'still')
    world.draw(1)
    expect(readFrames().fps).toBe(60)
  })

  // The quad layout: the device draws every view of the frame, each timed apart.
  it('adds the device time of the views drawn beside the main one', () => {
    const world = watching()
    world.besideTimed(true, [8, 8, 8])
    world.besideTimed(false, [6], 5)

    expect(readFrames().ms).toBe((24 + 11) / 2)
  })

  it('counts no held frame: it shows the last image again', () => {
    watching().draw(30, 1000 / 60, 4, 'still')

    expect(readFrames()).toEqual(AT_REST)
  })

  it('counts no first frame, which has no interval', () => {
    watching().first()

    expect(readFrames()).toEqual(AT_REST)
  })

  it('says nothing is drawn rather than a rate of the past', () => {
    watching().draw(30)
    readFrames()

    expect(readFrames()).toEqual(AT_REST)
  })

  it('takes the busiest world', () => {
    watching().draw(30, 1000 / 60, 4)
    watching().draw(10, 1000 / 20, 9)

    expect(readFrames()).toMatchObject({ fps: 60, ms: 4 })
  })

  // A sequence's tab's view of the scene, the quad layout's three other views: drawn while the
  // world's own view, which nothing moved, holds its image.
  it('counts the images of a view drawn beside the world’s own, which holds', () => {
    const world = watching()
    world.drawBeside(30, 'drawn')

    expect(readFrames().fps).toBe(60)

    world.drawBeside(30, 'still')
    expect(readFrames().fps).toBeNull()
  })

  it('forgets a world once it stops', () => {
    const { world, draw } = fakeWorld()
    const stop = watchFrames(world, ENGINE)
    draw(1)

    stop()

    expect(readFrames()).toEqual(AT_REST)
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
