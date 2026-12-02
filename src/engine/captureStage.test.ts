// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { projectOfModules } from '@/testing/project-fixtures'
import { THUMBNAIL_GROUND } from './thumbnailGround'

/** The worlds the engine opened, each with what a shot left it drawn under. */
const opened = vi.hoisted(
  (): {
    dispose: () => void
    exposure: unknown
    toneMapping: unknown
    films: unknown[]
    backgrounds: unknown[]
    /** Who hears its loading (`world.onLoading`). */
    hooks: Set<(loading: { fault: unknown }) => void>
    /** The editor's words on its modules (`world.modules.editor`), in their order. */
    words: string[]
  }[] => [],
)
/** How many of the next opens fail, as a device the browser refuses does. */
const refusals = vi.hoisted(() => ({ left: 0 }))
/** How many of the next worlds never show their first image: a fault stands, as told. */
const stalls = vi.hoisted(() => ({ left: 0 }))

vi.mock('./loadEngine', () => ({
  loadEngine: async () => ({
    math: { color: (value: string) => value },
    createWorld: () => {
      if (refusals.left > 0) {
        refusals.left -= 1
        throw new Error('WEBGPU_UNAVAILABLE')
      }
      const films: unknown[] = []
      const backgrounds: unknown[] = []
      const words: string[] = []
      const world = {
        modules: {
          list: () => ['sky', 'stats', 'physics', 'particles'].map(name => ({ name })),
          editor: {
            set: (name: string, value: unknown) => void words.push(`${name} ${String(value)}`),
            clear: (name: string) => void words.push(`clear ${name}`),
          },
        },
        invalidate: () => {},
        // Its loading, as the stage hears it: a fault told through `tell`.
        loading: { fault: null },
        hooks: new Set<(loading: { fault: unknown }) => void>(),
        onLoading(hook: (loading: { fault: unknown }) => void) {
          this.hooks.add(hook)
          return () => void this.hooks.delete(hook)
        },
        words,
        scene: {
          sky: null,
          set background(value: unknown) {
            backgrounds.push(value)
          },
        },
        // A world whose loading a fault stopped never shows its first image: `ready` waits.
        ready: stalls.left-- > 0 ? new Promise<void>(() => {}) : Promise.resolve(),
        exposure: 'auto',
        toneMapping: 'film',
        dispose: vi.fn(),
        films,
        backgrounds,
        // Every write kept: the engine makes the image's targets again for each.
        set film(value: unknown) {
          films.push(value)
        },
      }
      opened.push(world)
      return world
    },
  }),
}))

/** A fresh module each test: the world it holds is the page's, and lives past a test. */
const fresh = async () => (await import('./captureStage')).capture

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ shouldAdvanceTime: true })
})

afterEach(() => {
  opened.length = 0
  stalls.left = 0
  vi.useRealTimers()
})

describe('the one world unwatched pictures are drawn in', () => {
  it('says a fault of its loading in the Output Log, once, in words and with its code', async () => {
    const capture = await fresh()
    await capture({ exposure: 2 }, async () => null)
    const { useLogStore } = await import('@/stores/editor')
    const fault = { code: 'DEVICE_LOST', message: 'The device was lost' }
    for (const hook of opened[0]?.hooks ?? []) {
      hook({ fault })
      hook({ fault })
    }
    expect(useLogStore.getState().entries.map(entry => entry.text)).toEqual([
      'The thumbnail stage could not open: The device was lost (DEVICE_LOST)',
    ])
  })

  it('gives up a world whose loading a fault stopped: the next shot opens its own', async () => {
    const capture = await fresh()
    stalls.left = 1
    const first = capture({ exposure: 1 }, async () => 'first')
    const refused = expect(first).rejects.toThrow()
    await vi.waitFor(() => expect(opened[0]?.hooks.size).toBeGreaterThan(0))
    for (const hook of [...(opened[0]?.hooks ?? [])])
      hook({ fault: { code: 'DEVICE_LOST', message: 'The device was lost' } })
    await refused
    expect(opened[0]?.hooks.size).toBe(0)
    expect(await capture({ exposure: 1 }, async () => 'second')).toBe('second')
    expect(opened).toHaveLength(2)
  })

  it('draws every kind of shot on one world, each under its own look, one after the other', async () => {
    const capture = await fresh()
    const looks: unknown[] = []
    const shot = (look: { exposure: number; toneMapping?: 'none' }) =>
      capture(look, async ({ world }) => {
        looks.push([world.exposure, world.toneMapping])
        await new Promise(resolve => setTimeout(resolve, 5))
        return looks.length
      })

    const taken = await Promise.all([
      shot({ exposure: 2 }),
      shot({ exposure: 1, toneMapping: 'none' }),
      shot({ exposure: 2 }),
    ])

    expect(opened).toHaveLength(1)
    expect(taken).toEqual([1, 2, 3])
    expect(looks).toEqual([
      [2, 'film'],
      [1, 'none'],
      [2, 'film'],
    ])
  })

  it('gives its world, and the device it holds, back once nothing is asked for a while', async () => {
    const capture = await fresh()
    const canvases = document.querySelectorAll('canvas').length
    await capture({ exposure: 2 }, async () => null)
    const [first] = opened
    await vi.advanceTimersByTimeAsync(20_000)
    expect(first?.dispose).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(first?.dispose).toHaveBeenCalledTimes(1)
    expect(document.querySelectorAll('canvas')).toHaveLength(canvases)

    await capture({ exposure: 2 }, async () => null)
    expect(opened).toHaveLength(2)
  })

  // Kept, a failed open failed every thumbnail and node preview until the idle release.
  it('opens its world again for the next shot when opening it failed', async () => {
    const capture = await fresh()
    refusals.left = 1

    await expect(capture({ exposure: 2 }, async () => 'drawn')).rejects.toThrow()
    await expect(capture({ exposure: 2 }, async () => 'drawn')).resolves.toBe('drawn')
    expect(opened).toHaveLength(1)
  })

  // A node preview edited again before its turn is no longer wanted: its shot is not drawn.
  it('drops a shot whose signal was aborted while it waited its turn', async () => {
    const capture = await fresh()
    const stale = new AbortController()
    const take = vi.fn(async () => 'drawn')

    const first = capture({ exposure: 1 }, async () => stale.abort())
    const second = capture({ exposure: 1 }, take, { signal: stale.signal })

    await first
    await expect(second).rejects.toThrow()
    expect(take).not.toHaveBeenCalled()
  })

  it('leaves the ground out of a clear shot alone, written to the engine on a change only', async () => {
    const capture = await fresh()
    const shot = (clear: boolean) => capture({ exposure: 2, clear }, async () => null)

    await shot(true)
    await shot(true)
    await shot(false)

    expect(opened[0]?.films).toEqual([{ propagateAlpha: true }, { propagateAlpha: false }])
  })

  // Black adds nothing to a shot's colour: there is no ground to take back out of a glass.
  it('draws a clear shot over black, and the others over the ground again', async () => {
    const capture = await fresh()
    const shot = (clear: boolean) => capture({ exposure: 2, clear }, async () => null)

    await shot(true)
    await shot(true)
    await shot(false)

    expect(opened[0]?.backgrounds).toEqual([THUMBNAIL_GROUND, '#000000', THUMBNAIL_GROUND])
  })
})

describe('a clear shot’s pixels', () => {
  /** The ground as a clear shot shows it, where nothing covers it (the engine's alpha 255). */
  const ground = [0, 0, 0, 255]
  /** A surface the subject covers whole (the engine's alpha 0). */
  const gold = [124, 81, 0, 0]
  const read = async (pixels: number[][], side: number, samples = 1) =>
    Array.from(
      (await import('./captureStage')).clearedPixels(new Uint8Array(pixels.flat()), side, samples),
    )

  /**
   * The engine's alpha is the share of the ground left VISIBLE: a picture's, how much the subject
   * covers. Read as it comes, the sphere was the hole and the ground the picture.
   */
  it('makes the ground transparent and the subject opaque', async () => {
    expect(await read([ground, gold, ground, gold], 2)).toEqual([
      ...[0, 0, 0, 0],
      ...[124, 81, 0, 255],
      ...[0, 0, 0, 0],
      ...[124, 81, 0, 255],
    ])
  })

  // Glass: what it adds over black, weighed by how much it covers; the panel shows through it.
  it('reads a part-covering subject’s colour back out of what it adds', async () => {
    const [, , , , red, green, blue, alpha] = await read(
      [ground, [100, 100, 100, 128], ground, ground],
      2,
    )

    expect([red, green, blue].map(value => Math.abs((value ?? 0) - 200) <= 2)).toEqual([
      true,
      true,
      true,
    ])
    expect(alpha).toBe(127)
  })

  // A subject that fills the shot leaves no ground to read: black is known, whatever it shows.
  it('reads the same colour where nothing shows the ground', async () => {
    const [red, green, blue, alpha] = await read([[100, 100, 100, 128]], 1)

    expect([red, green, blue].map(value => Math.abs((value ?? 0) - 200) <= 2)).toEqual([
      true,
      true,
      true,
    ])
    expect(alpha).toBe(127)
  })

  // The world draws no smoothing of its own: a shot twice the size, averaged, softens the outline.
  it('averages a larger shot down, the outline part-covered and the same colour', async () => {
    expect(await read([ground, gold, ground, gold], 1, 2)).toEqual([124, 81, 0, 128])
  })

  // Its sun and sky light are the editor's studio: a project without a sky gets no black shots.
  it('follows the project’s modules but the sky its shots are lit by', async () => {
    const capture = await fresh()
    // The store the fresh module reads: `fresh` gave the page's modules a fresh start.
    const { useProjectStore } = await import('@/stores/project')
    useProjectStore.setState({ project: projectOfModules({ sky: false, physics: false }) })

    await capture({ exposure: 2 }, async () => null)
    useProjectStore.setState({ project: null })

    expect(opened[0]?.words).toEqual(['physics false', 'clear physics'])
  })

  // A particle system file's picture is its particles: drawn whatever the project says of them.
  it('keeps the particles a particle system’s shot is made of', async () => {
    const capture = await fresh()
    const { useProjectStore } = await import('@/stores/project')
    useProjectStore.setState({ project: projectOfModules({ particles: false, physics: false }) })

    await capture({ exposure: 2 }, async () => null)
    useProjectStore.setState({ project: null })

    expect(opened[0]?.words).toEqual(['physics false', 'clear physics'])
  })
})
