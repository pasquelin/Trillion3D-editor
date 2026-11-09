// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * jsdom has no WebGL, so Pixi is doubled — the same bargain `CanvasEngine.test` strikes. What is
 * tested is the bookkeeping: which tiles are photographed, how often, in what order they are
 * thrown away, and what is destroyed on the way out. Whether the blit lands the right pixels is
 * a question only a GPU can answer.
 */
const gpu = { created: 0, destroyed: 0 }

/** Every render call, as `clear:<bool> children:<n>` — enough to tell a capture from a restore. */
const passes: string[] = []

vi.mock('pixi.js', () => {
  class Container {
    readonly children: object[] = []
    readonly position = { set: vi.fn() }
    blendMode = 'normal'

    addChild(child: object): void {
      this.children.push(child)
    }

    destroy(): void {}
  }

  class Graphics extends Container {
    rect(): this {
      return this
    }
    fill(): this {
      return this
    }
  }

  class TextureDouble {
    destroy(): void {}
  }

  return {
    Container,
    Graphics,
    Rectangle: class {},
    Sprite: class extends Container {},
    Texture: TextureDouble,
    RenderTexture: {
      create: ({ width, height }: { width: number; height: number }) => {
        gpu.created += 1
        return {
          width,
          height,
          source: {},
          destroy: () => {
            gpu.destroyed += 1
          },
        }
      },
    },
  }
})

const { PixelPatches } = await import('./PixelPatches')
const { RenderTexture } = await import('pixi.js')

const DOCUMENT = { width: 1024, height: 1024 }

/** The layer's own texture, which is never one of the store's. */
function surface() {
  return RenderTexture.create({ width: DOCUMENT.width, height: DOCUMENT.height })
}

/** Every store a case made: let go after it, so none weighs in the next case's budget. */
const made: InstanceType<typeof PixelPatches>[] = []

function store() {
  const dropped: string[] = []
  const renderer = {
    render: (options: { clear: boolean; container: { children: object[] } }) =>
      passes.push(`clear:${options.clear} children:${options.container.children.length}`),
  }
  const patches = new PixelPatches(renderer, id => dropped.push(id))
  made.push(patches)
  return { patches, dropped }
}

beforeEach(() => {
  gpu.created = 0
  gpu.destroyed = 0
  passes.length = 0
})

afterEach(() => {
  for (const patches of made.splice(0)) patches.dispose()
})

describe('recording', () => {
  it('photographs a tile the first time it is dirtied and never again', () => {
    const { patches } = store()
    const layer = surface()
    const before = gpu.created

    patches.begin('p1', 'layer-1', layer, DOCUMENT)
    patches.touch({ x: 10, y: 10, width: 20, height: 20 })
    patches.touch({ x: 12, y: 12, width: 20, height: 20 })

    expect(gpu.created - before).toBe(1)
  })

  it('photographs every tile a wide stroke crosses', () => {
    const { patches } = store()
    const layer = surface()
    const before = gpu.created

    patches.begin('p1', 'layer-1', layer, DOCUMENT)
    patches.touch({ x: 500, y: 500, width: 40, height: 40 })

    expect(gpu.created - before).toBe(4)
  })

  // The second photograph of each tile is what a redo puts back.
  it('takes a second photograph of each tile when the gesture ends', () => {
    const { patches } = store()
    const layer = surface()

    patches.begin('p1', 'layer-1', layer, DOCUMENT)
    patches.touch({ x: 10, y: 10, width: 20, height: 20 })
    const created = gpu.created
    const id = patches.end()

    expect(id).toBe('p1')
    expect(gpu.created - created).toBe(1)
  })

  it('records nothing for a gesture that dirtied no tile', () => {
    const { patches } = store()
    patches.begin('p1', 'layer-1', surface(), DOCUMENT)

    expect(patches.end()).toBeNull()
  })

  it('throws away a recording that a second one interrupts', () => {
    const { patches } = store()
    const layer = surface()

    patches.begin('p1', 'layer-1', layer, DOCUMENT)
    patches.touch({ x: 10, y: 10, width: 20, height: 20 })
    const destroyed = gpu.destroyed
    patches.begin('p2', 'layer-1', layer, DOCUMENT)

    expect(gpu.destroyed - destroyed).toBe(1)
    expect(patches.recordingId).toBe('p2')
  })

  it('names the layer a patch belongs to, so the engine can find its texture', () => {
    const { patches } = store()
    patches.begin('p1', 'layer-7', surface(), DOCUMENT)
    patches.touch({ x: 0, y: 0, width: 4, height: 4 })
    patches.end()

    expect(patches.surfaceOf('p1')).toBe('layer-7')
    expect(patches.surfaceOf('nope')).toBeNull()
  })
})

describe('restoring', () => {
  it('replays one pass per captured tile', () => {
    const { patches } = store()
    const layer = surface()

    patches.begin('p1', 'layer-1', layer, DOCUMENT)
    patches.touch({ x: 500, y: 500, width: 40, height: 40 })
    patches.end()
    passes.length = 0

    expect(patches.restore('p1', 'before', layer)).toBe(true)
    // One child a pass, held: the tile, laid in place of what is there (`REPLACING`) — drawn over
    // it, the old stroke would blend with the new one instead of being replaced.
    expect(passes).toEqual(Array.from({ length: 4 }, () => 'clear:false children:1'))
  })

  it('says so rather than pretending when the patch is gone', () => {
    const { patches } = store()

    expect(patches.restore('never-recorded', 'before', surface())).toBe(false)
  })
})

describe('the card’s budget', () => {
  // A tile of 512² in bytes is 1 MiB a photograph, two a patch: over the whole of an 8192² picture,
  // 256 tiles, a patch is 512 MiB — two do not fit the card's 768. Over 16384², 2 GiB.
  const WIDE = { width: 8192, height: 8192 }
  const HUGE = { width: 16384, height: 16384 }

  /** A gesture over the whole of `document`, or over one tile of the usual picture. */
  function record(
    patches: InstanceType<typeof PixelPatches>,
    id: string,
    layer: ReturnType<typeof surface>,
    document = DOCUMENT,
  ): void {
    patches.begin(id, 'layer-1', layer, document)
    patches.touch(
      document === DOCUMENT ? { x: 10, y: 10, width: 20, height: 20 } : { x: 0, y: 0, ...document },
    )
    patches.end()
  }

  it('throws the oldest patch away and reports it', () => {
    const { patches, dropped } = store()
    const layer = surface()

    record(patches, 'p1', layer, WIDE)
    record(patches, 'p2', layer, WIDE)

    expect(dropped).toEqual(['p1'])
    expect(patches.restore('p1', 'before', layer)).toBe(false)
    expect(patches.restore('p2', 'before', layer)).toBe(true)
  })

  it('destroys the tiles of what it throws away', () => {
    const { patches } = store()
    const layer = surface()

    record(patches, 'p1', layer, WIDE)
    const destroyed = gpu.destroyed
    record(patches, 'p2', layer, WIDE)

    // Both photographs of each of the dropped patch's 256 tiles.
    expect(gpu.destroyed - destroyed).toBe(512)
  })

  // An engine per picture, each with a budget of its own, let the strokes of four pictures hold
  // four times 256 MiB beside what the card's budget counted: 128 MiB fitted the first's own.
  it('shares the card’s budget with every other picture, the oldest step going first', () => {
    const first = store()
    const second = store()
    const layer = surface()

    record(first.patches, 'p1', layer, { width: 4096, height: 4096 })
    record(second.patches, 'p2', layer, HUGE)
    record(first.patches, 'p3', layer)

    expect(first.dropped).toEqual(['p1'])
    expect(second.dropped).toEqual([])
  })

  it('never throws away the gesture in flight, which has nothing to fall back on', () => {
    const first = store()
    const second = store()
    const layer = surface()
    first.patches.begin('p1', 'layer-1', layer, HUGE)
    first.patches.touch({ x: 0, y: 0, ...HUGE })

    record(second.patches, 'p2', layer)

    expect(first.patches.end()).toBe('p1')
    expect(first.dropped).toEqual([])
    expect(first.patches.restore('p1', 'before', layer)).toBe(true)
  })

  // Every holding of every picture was gathered and sorted at each tile a stroke photographed.
  it('weighs a gesture once it ends, not at each tile it photographs', () => {
    const { patches, dropped } = store()
    const layer = surface()
    record(patches, 'p0', layer)
    record(patches, 'p1', layer)

    patches.begin('p2', 'layer-1', layer, HUGE)
    patches.touch({ x: 0, y: 0, ...HUGE })
    expect(dropped).toEqual([])
    patches.end()

    expect([...dropped].sort()).toEqual(['p0', 'p1'])
  })

  // A press clipped whole by the selection records nothing: the stroke before stays the last step,
  // where it lost its place and another picture's next step pushed it out.
  it('keeps the last stroke spared through a press that records nothing', () => {
    const first = store()
    const second = store()
    const layer = surface()
    record(first.patches, 'p1', layer, WIDE)

    first.patches.begin('nothing', 'layer-1', layer, DOCUMENT)
    expect(first.patches.end()).toBeNull()
    record(second.patches, 'p2', layer, WIDE)

    expect(first.dropped).toEqual([])
  })

  // Pushed with its own tiles thrown away, its first ⌘Z failed and emptied the past.
  it('keeps a patch heavier than the whole budget, the older ones going first', () => {
    const { patches, dropped } = store()
    const layer = surface()

    record(patches, 'p1', layer)
    record(patches, 'big', layer, HUGE)

    expect(dropped).toEqual(['p1'])
    expect(patches.restore('big', 'before', layer)).toBe(true)
  })

  it('destroys everything it holds when the engine goes', () => {
    const { patches } = store()
    const layer = surface()

    record(patches, 'p1', layer)
    record(patches, 'p2', layer)
    const destroyed = gpu.destroyed
    patches.dispose()

    expect(gpu.destroyed - destroyed).toBe(4)
    expect(patches.restore('p1', 'before', layer)).toBe(false)
  })
})
