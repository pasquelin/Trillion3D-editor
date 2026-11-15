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
  metrics: {
    gpuAllocatedBytes?: number | null
    frameHeld?: boolean
    views?: { frameVerdict: FrameVerdict }[]
  }
}

/** The engine's verdicts of a view that drew no image, as it names them. */
const ENGINE = {
  HELD_FRAME_VERDICTS: new Set<FrameVerdict>(['still', 'heldOnAnswer', 'targetsAwaited']),
}

/** A world whose frames the test draws by hand. */
function fakeWorld() {
  let hook: ((frame: Frame) => void) | null = null
  return {
    // `as`: only `onFrame` of the world is read, and only `metrics` of its frame.
    world: {
      onFrame(next: (frame: Frame) => void) {
        hook = next
        return () => {
          hook = null
        }
      },
    } as unknown as Parameters<typeof watchFrames>[0],
    draw: (times: number, gpuAllocatedBytes?: number | null, frameHeld = false) => {
      for (let at = 0; at < times; at++) hook?.({ metrics: { gpuAllocatedBytes, frameHeld } })
    },
    /** Frames its own view holds, a view beside it given `frameVerdict` in each. */
    drawBeside: (times: number, frameVerdict: FrameVerdict) => {
      for (let at = 0; at < times; at++)
        hook?.({ metrics: { gpuAllocatedBytes: 100, frameHeld: true, views: [{ frameVerdict }] } })
    },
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

describe('the readout of the frames', () => {
  it('says images a second, over the time since the last read', () => {
    watching().draw(30, 100)

    expect(readFrames(0.5).fps).toBe(60)
  })

  it('counts no held frame: it shows the last image again', () => {
    watching().draw(30, 100, true)

    expect(readFrames(0.5).fps).toBeNull()
  })

  it('says nothing is drawn rather than a rate of the past', () => {
    watching().draw(30, 100)
    readFrames(0.5)

    expect(readFrames(0.5).fps).toBeNull()
  })

  it('takes the busiest world, and the one device’s memory once however many worlds tell it', () => {
    watching().draw(30, 150)
    watching().draw(10, 140)

    // The device's latest measure, by the world that drew last: not 290.
    expect(readFrames(0.5)).toEqual({ fps: 60, gpuBytes: 140 })
  })

  it('keeps the memory of a world that draws nothing now', () => {
    watching().draw(1, 100)
    readFrames(0.5)

    expect(readFrames(0.5).gpuBytes).toBe(100)
  })

  it('says unmeasured rather than zero', () => {
    watching().draw(1, null)

    expect(readFrames(0.5).gpuBytes).toBeNull()
  })

  // A sequence's tab's view of the scene, the quad layout's three other views: drawn while the
  // world's own view, which nothing moved, holds its image.
  it('counts the images of a view drawn beside the world’s own, which holds', () => {
    const world = watching()
    world.drawBeside(30, 'drawn')

    expect(readFrames(0.5).fps).toBe(60)

    world.drawBeside(30, 'still')
    expect(readFrames(0.5).fps).toBeNull()
  })

  it('forgets a world once it stops', () => {
    const { world, draw } = fakeWorld()
    const stop = watchFrames(world, ENGINE)
    draw(1, 100)

    stop()

    expect(readFrames(0.5)).toEqual({ fps: null, gpuBytes: null })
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
