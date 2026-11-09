// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { DEFAULT_CANVAS, pixelLayer, UNLOCKED, type CanvasState } from './canvasState'
import { RendererType } from 'pixi.js'
import { canvasGpu, mounted, nextFrame, press, release } from './canvasEngineTest-fixtures'
import type { BuiltTexture } from './canvasEngineState-fixtures'
import { leavePage } from './spill'
import { whenIdle } from '@/helpers/idle'
import { idlePage, TIMED_OUT } from '@/testing/idle-fixtures'

// Passed through, and watched: what the page's pool is told, and what is asked of the idle page.
vi.mock('./spill', async importOriginal => {
  const real = await importOriginal<typeof import('./spill')>()
  return { ...real, leavePage: vi.fn(real.leavePage) }
})
vi.mock('@/helpers/idle', async importOriginal => {
  const real = await importOriginal<typeof import('@/helpers/idle')>()
  return { ...real, whenIdle: vi.fn(real.whenIdle) }
})

type Engine = Awaited<ReturnType<typeof mounted>>['engine']

/**
 * The pixel half of the structural edits, against the Pixi double: what is copied, poured back,
 * recut and filled — never what lands on a real GPU.
 */

const TWO_LAYERS: CanvasState = {
  ...DEFAULT_CANVAS,
  layers: [...DEFAULT_CANVAS.layers, pixelLayer('ink', 'Ink')],
  activeLayerId: 'ink',
}

describe('keeping surfaces for an undo', () => {
  const idle = idlePage()

  it('copies each surface it is asked for, and none it is not', async () => {
    const { engine } = await mounted(TWO_LAYERS)
    const before = canvasGpu().texturesCreated

    const token = engine.keepSurfaces(['ink', 'missing'], 'layer:merge')

    expect(token).toEqual(expect.any(String))
    expect(canvasGpu().texturesCreated).toBe(before + 1)
  })

  it('copies every surface when none is named', async () => {
    const { engine } = await mounted(TWO_LAYERS)
    const before = canvasGpu().texturesCreated

    engine.keepSurfaces(null, 'canvas:resample')

    expect(canvasGpu().texturesCreated).toBe(before + 2)
  })

  it('pours the copies back, and says so when it has none under that token', async () => {
    const { engine } = await mounted(TWO_LAYERS)
    const token = engine.keepSurfaces(['ink'], 'layer:merge')
    const renders = canvasGpu().renders

    expect(token && engine.restoreSurfaces(token)).toBe(true)
    expect(canvasGpu().renders).toBeGreaterThan(renders)
    expect(engine.restoreSurfaces('gone')).toBe(false)
  })

  it('grows a surface cropped since back to the size it was kept at', async () => {
    const { engine } = await mounted(TWO_LAYERS)
    const token = engine.keepSurfaces(null, 'canvas:crop')
    engine.cropSurfaces({ x: 10, y: 10, width: 100, height: 50 }, new Map())
    const before = canvasGpu().texturesCreated

    if (token) engine.restoreSurfaces(token)

    // One new texture per surface, at the kept size, before the state that says so arrives.
    expect(canvasGpu().texturesCreated).toBe(before + 2)
  })

  /** Two layers of 4096²: one keep of both is twice the budget. */
  const BIG: CanvasState = { ...TWO_LAYERS, width: 4096, height: 4096 }

  /** `count` steps that each keep every surface, one after another: their tokens, and copies. */
  function keptSteps(engine: Engine, count: number, layerIds: readonly string[] | null = null) {
    const steps: { token: string | null; copies: BuiltTexture[] }[] = []
    for (let n = 0; n < count; n += 1) {
      const from = canvasGpu().textures.length
      const step = engine.holdStep()
      const token = engine.keepSurfaces(layerIds, `crop:${n}`)
      steps.push({ token, copies: canvasGpu().textures.slice(from) })
      step()
    }
    return steps
  }
  const holding = (engine: Engine, token: string | null) =>
    token !== null && engine.holdsSurfaces(token)

  /** The page turned and idle: the keeps weighed (`whenIdle`, through `idlePage`'s callback). */
  const settled = () => new Promise(resolve => setTimeout(resolve, 0))

  /** The card's copies may leave for the page: WebGL's read gives them back as they lie. */
  const onWebGL = () => {
    canvasGpu().rendererType = RendererType.WEBGL
  }

  // Two parts of one entry, each a whole budget: the second moved the first off the card, which the
  // entry's own rollback, or the ⌘Z after it, then poured back from far — or could not.
  it('spares every part of the last step on the card, until the next step starts', async () => {
    onWebGL()
    const { engine } = await mounted(BIG)
    const entry = engine.holdStep()
    const firstPart = engine.holdStep()
    const first = engine.keepSurfaces(['layer-1'], 'part:1')
    firstPart()
    const secondPart = engine.holdStep()
    const second = engine.keepSurfaces(['ink'], 'part:2')
    secondPart()
    entry()
    await settled()

    expect([holding(engine, first), holding(engine, second)]).toEqual([true, true])
    expect(canvasGpu().reads).toBe(0)

    keptSteps(engine, 1)
    await settled()
    expect([holding(engine, first), holding(engine, second)]).toEqual([true, true])
    expect(canvasGpu().reads).toBe(2)
  })

  /** Three layers of 2048², 16 MiB each: a keep of all three is 48. */
  const THREE_LAYERS: CanvasState = {
    ...TWO_LAYERS,
    width: 2048,
    height: 2048,
    layers: [...TWO_LAYERS.layers, pixelLayer('wash', 'Wash')],
  }

  // Read whatever the idle moment, a copy held the page past it — 80 MiB took 58 ms on the bench;
  // and every one leaving, read at once, held it for all of them.
  it('reads a keep in an idle moment that holds its read, or one a turn once the wait is over', async () => {
    onWebGL()
    const { engine } = await mounted(THREE_LAYERS)
    const steps = []
    for (const layerIds of [['ink'], ['wash'], ['layer-1']]) {
      steps.push(...keptSteps(engine, 1, layerIds))
      await settled()
    }
    // 16 MiB a keep, at a mebibyte a millisecond: 10 ms do not hold one.
    idle.deadline = { didTimeout: false, timeRemaining: () => 10 }
    steps.push(...keptSteps(engine, 1))
    await settled()
    expect(canvasGpu().reads).toBe(0)

    idle.deadline = TIMED_OUT
    await settled()
    expect(canvasGpu().reads).toBe(1)

    idle.deadline = { didTimeout: false, timeRemaining: () => 20 }
    await settled()
    expect(canvasGpu().reads).toBe(2)
    expect(steps.map(step => step.copies.every(copy => copy.destroyed))).toEqual([
      true,
      true,
      false,
      false,
    ])
  })

  // A stroke holds no step: idle between two of its moves, a read froze it some 50 ms.
  it('reads nothing while the hand is at work in the tab, and weighs once it lets go', async () => {
    onWebGL()
    const { engine, host } = await mounted(BIG)
    keptSteps(engine, 1)
    await settled()
    keptSteps(engine, 1)

    press(host, 300, 300)
    await settled()
    expect(canvasGpu().reads).toBe(0)

    release()
    await settled()
    expect(canvasGpu().reads).toBe(2)
  })

  // Strictly the oldest: a light old keep fitting beside the newest stayed on the card while a
  // newer, heavier one left it — and stayed when asked for again, the heavier one gone.
  it('moves every older keep off the card past the first that does not fit', async () => {
    onWebGL()
    const { engine } = await mounted(THREE_LAYERS)
    const steps = []
    for (const layerIds of [['ink'], null, null]) {
      steps.push(...keptSteps(engine, 1, layerIds))
      await settled()
    }
    await settled()

    expect(steps.map(step => step.copies.every(copy => copy.destroyed))).toEqual([
      true,
      true,
      false,
    ])
    expect(steps.map(step => holding(engine, step.token))).toEqual([true, true, true])
    expect(canvasGpu().reads).toBe(4)
  })

  // By place, not by weight: a newest keep of nothing — a group has no surface — made the 128 MiB
  // one under it count as the newest, and it stayed on the card.
  it('moves a keep off the card under a newest one that weighs nothing', async () => {
    onWebGL()
    const { engine } = await mounted(BIG)
    const [heavy] = keptSteps(engine, 1)
    await settled()

    keptSteps(engine, 1, ['missing'])
    await settled()

    expect(heavy?.copies.every(copy => copy.destroyed)).toBe(true)
    expect(holding(engine, heavy?.token ?? null)).toBe(true)
  })

  // Read inside the edit, 80 MiB took 50 ms off every crop after the first.
  it('reads nothing back inside a single edit, and weighs the keeps once the page is idle', async () => {
    onWebGL()
    const { engine } = await mounted(BIG)
    const [first] = keptSteps(engine, 1)
    await settled()

    const [second] = keptSteps(engine, 1)
    expect(canvasGpu().reads).toBe(0)
    await settled()

    expect([holding(engine, first?.token ?? null), holding(engine, second?.token ?? null)]).toEqual(
      [true, true],
    )
    expect(first?.copies.map(copy => copy.destroyed)).toEqual([true, true])
    expect(canvasGpu().reads).toBe(2)
  })

  // Ten crops of a 2048² picture held 800 MiB of the card until the jump was over.
  it('keeps no more than the budget and one step on the card across a jump', async () => {
    onWebGL()
    const { engine } = await mounted(BIG)

    const steps = keptSteps(engine, 4)

    expect(steps.map(step => holding(engine, step.token))).toEqual([true, true, true, true])
    expect(steps.map(step => step.copies.every(copy => copy.destroyed))).toEqual([
      true,
      true,
      true,
      false,
    ])
  })

  // A newest keep alone over the budget stays: asking the idle page at every step moved nothing.
  it('asks nothing of the idle page when nothing would leave the card', async () => {
    onWebGL()
    const { engine } = await mounted(BIG)
    vi.mocked(whenIdle).mockClear()

    keptSteps(engine, 1)
    await settled()
    expect(whenIdle).not.toHaveBeenCalled()

    keptSteps(engine, 1)
    expect(whenIdle).toHaveBeenCalledOnce()
  })

  // What was read off the card is what is laid back: a crop undone gives back what it cut.
  it('lays a keep moved into the page back on the card, at its size, byte for byte', async () => {
    onWebGL()
    const { engine } = await mounted(BIG)
    const [first] = keptSteps(engine, 1)
    await settled()
    canvasGpu().pixels = [10, 20, 30, 40]
    keptSteps(engine, 1)
    await settled()
    engine.cropSurfaces({ x: 0, y: 0, width: 100, height: 50 }, new Map())
    const from = canvasGpu().textures.length
    const laid = canvasGpu().buffers.length

    expect(first?.token && engine.restoreSurfaces(first.token)).toBe(true)
    expect(
      canvasGpu()
        .buffers.slice(laid)
        .map(({ resource, alphaMode }) => [...resource, alphaMode]),
    ).toEqual([
      [10, 20, 30, 40, 'premultiplied-alpha'],
      [10, 20, 30, 40, 'premultiplied-alpha'],
    ])
    const sizes = canvasGpu()
      .textures.slice(from)
      .map(({ width, height }) => `${width}×${height}`)
    expect(sizes.filter(size => size === '4096×4096').length).toBeGreaterThanOrEqual(2)
    expect(first?.token && engine.holdsSurfaces(first.token)).toBe(false)
  })

  // Four keeps of 128 MiB fill the half gibibyte a browser that says nothing of its memory gets.
  it('lets the oldest go once the page is past its own budget', async () => {
    onWebGL()
    const { engine } = await mounted(BIG)

    const steps = keptSteps(engine, 6)
    await settled()

    expect(steps.map(step => holding(engine, step.token))).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
    ])
  })

  /** A quarter of a 256 MiB phone: 64 MiB for the page. */
  const onSmallPhone = () => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 0.25, configurable: true })
    onTestFinished(() => void Reflect.deleteProperty(navigator, 'deviceMemory'))
  }

  // A keep of 128 is never worth reading off the card — and once it goes, undo stops at it: what
  // is older is never reached again, and goes with it.
  it('lets go of a keep heavier than the page’s budget, and of every older one', async () => {
    onWebGL()
    onSmallPhone()
    const { engine } = await mounted(BIG)
    const [small] = keptSteps(engine, 1, ['ink'])
    await settled()

    const steps = keptSteps(engine, 2)
    await settled()

    expect(holding(engine, small?.token ?? null)).toBe(false)
    expect(steps.map(one => holding(engine, one.token))).toEqual([false, true])
    // Neither read: the heavy one goes, and the small one under it with it, unreachable.
    expect(canvasGpu().reads).toBe(0)
  })

  // Admitted, the older keeps of a picture whose heavy keep cannot enter pushed another picture's
  // keeps out of the page — and went anyway with it.
  it('pushes no other picture’s keep out for keeps older than one that cannot enter', async () => {
    onWebGL()
    onSmallPhone()
    const other = await mounted({ ...TWO_LAYERS, width: 2048, height: 2048 })
    const [kept] = keptSteps(other.engine, 1)
    for (let n = 0; n < 2; n += 1) {
      await settled()
      keptSteps(other.engine, 1)
    }
    await settled()
    expect(holding(other.engine, kept?.token ?? null)).toBe(true)
    const { engine } = await mounted(BIG)
    keptSteps(engine, 1, ['ink'])
    await settled()

    // A heavy step, and one more in the same go: both older ones leave the card together.
    keptSteps(engine, 1)
    keptSteps(engine, 1, ['ink'])
    await settled()

    expect(holding(other.engine, kept?.token ?? null)).toBe(true)
  })

  // Room made for every keep leaving at once pushed another picture's keep out of the page, though
  // only one of them was read before the page was busy again.
  it('makes room in the page for one keep at a time, as it is read', async () => {
    onWebGL()
    onSmallPhone()
    const other = await mounted(THREE_LAYERS)
    const [held] = keptSteps(other.engine, 1)
    await settled()
    keptSteps(other.engine, 1)
    await settled()
    expect(held?.copies.every(copy => copy.destroyed)).toBe(true)
    const { engine } = await mounted(THREE_LAYERS)
    const steps = []
    for (const layerIds of [['ink'], ['wash'], ['layer-1']]) {
      steps.push(...keptSteps(engine, 1, layerIds))
      await settled()
    }

    idle.deadline = TIMED_OUT
    keptSteps(engine, 1)
    await settled()
    // One read, beside the other picture's 48 MiB: the 64 of a small phone's page, no more.
    expect(holding(other.engine, held?.token ?? null)).toBe(true)

    await settled()
    // The next one read: the other picture's, the oldest, goes for it.
    expect(holding(other.engine, held?.token ?? null)).toBe(false)
    expect(steps.map(step => holding(engine, step.token))).toEqual([true, true, true])
  })

  // Pixi reads a WebGPU texture through a canvas of another format, which can come back blank: a
  // keep that cannot leave the card goes, and undo stops truthfully there.
  it('moves nothing into the page on WebGPU, and lets the older keeps go', async () => {
    const { engine } = await mounted(BIG)

    const steps = keptSteps(engine, 3)
    await settled()

    expect(steps.map(step => holding(engine, step.token))).toEqual([false, false, true])
    expect(canvasGpu().reads).toBe(0)
    expect(steps.map(step => step.copies.every(copy => copy.destroyed))).toEqual([
      true,
      true,
      false,
    ])
  })

  // An engine per picture, each with a budget of its own, let four pictures hold four gibibytes.
  it('shares one budget between the pictures, the oldest step of any of them going first', async () => {
    onWebGL()
    const first = await mounted(BIG)
    const older = keptSteps(first.engine, 3)
    await settled()
    const second = await mounted(BIG)

    const newer = keptSteps(second.engine, 4)
    await settled()

    // 512 MiB: the three newer of the second picture and one of the first, 128 each.
    expect(older.map(step => holding(first.engine, step.token))).toEqual([false, true, true])
    expect(newer.map(step => holding(second.engine, step.token))).toEqual([true, true, true, true])
  })

  it('lets go of a keep in the page when its entry leaves the history', async () => {
    onWebGL()
    const { engine } = await mounted(BIG)
    const [first] = keptSteps(engine, 3)
    await settled()
    vi.mocked(leavePage).mockClear()

    engine.releaseSteps(['crop:0'])

    // The page's pool counts it no more.
    expect(leavePage).toHaveBeenCalledOnce()
    expect(first?.token && engine.holdsSurfaces(first.token)).toBe(false)
    expect(first?.token && engine.restoreSurfaces(first.token)).toBe(false)
  })

  // An entry that left the history without being undone: nothing will ever pour its copies back.
  it('lets go of what the entries named kept, and of nothing else', async () => {
    const { engine } = await mounted(TWO_LAYERS)
    const crop = engine.keepSurfaces(null, 'canvas:crop:1')
    const merge = engine.keepSurfaces(['ink'], 'layer:merge:2')
    const before = canvasGpu().texturesDestroyed

    engine.releaseSteps(['canvas:crop:1'])

    expect(canvasGpu().texturesDestroyed).toBe(before + 2)
    expect(crop && engine.restoreSurfaces(crop)).toBe(false)
    expect(merge && engine.restoreSurfaces(merge)).toBe(true)
  })
})

describe('the crop’s pixels', () => {
  it('recuts every surface to the frame, and drops the selection standing on it', async () => {
    const { engine, selections } = await mounted(TWO_LAYERS)
    engine.setSelection({ kind: 'rect', rect: { x: 0, y: 0, width: 5, height: 5 } })
    const before = canvasGpu().texturesCreated

    engine.cropSurfaces({ x: 10, y: 10, width: 100, height: 50 }, new Map())
    await nextFrame()

    expect(canvasGpu().texturesCreated).toBe(before + 2)
    expect(selections.at(-1)).toBeNull()
  })
})

describe('a duplicate’s pixels', () => {
  it('copies the source for the layer about to be born, and nothing from a missing one', async () => {
    const { engine } = await mounted(TWO_LAYERS)
    const before = canvasGpu().texturesCreated

    engine.copyInto('ink', 'copy')
    engine.copyInto('missing', 'other')

    expect(canvasGpu().texturesCreated).toBe(before + 1)
  })

  // The step that brought the copy not done, what is held for it would wait for good — and a
  // surface it left ate the room real undos are kept in.
  it('lets go of what is held for a copy that will not come back', async () => {
    const withCopy = { ...TWO_LAYERS, layers: [...TWO_LAYERS.layers, pixelLayer('copy', 'Copy')] }
    const { engine } = await mounted(withCopy)
    const copy = canvasGpu().textures.at(-1)
    engine.apply(TWO_LAYERS)
    engine.copyInto('ink', 'copy')
    const held = canvasGpu().textures.at(-1)

    engine.dropPictures(['copy'])

    expect(copy?.destroyed).toBe(true)
    expect(held?.destroyed).toBe(true)
  })

  // Without it the copy claimed a mask and showed a blank one, which a save then wrote.
  it('copies a mask with its layer, each poured into the copy once it is built', async () => {
    const ink = { ...pixelLayer('ink', 'Ink'), mask: { enabled: true, linked: true } }
    const state = { ...TWO_LAYERS, layers: [...DEFAULT_CANVAS.layers, ink] }
    const { engine } = await mounted(state)
    const before = canvasGpu().texturesCreated

    engine.copyInto('ink', 'copy')
    const copied = canvasGpu().texturesCreated - before
    engine.apply({ ...state, layers: [...state.layers, { ...ink, id: 'copy' }] })
    await nextFrame()

    expect(copied).toBe(2)
    // The copy's own surfaces come next, its pixels then its mask, each drawn into once more than
    // a new one is: the copy poured in (a mask is born white, then takes the copy).
    const painted = (id: number) => canvasGpu().painted.filter(target => target === id).length
    expect(painted(before + 2)).toBe(1)
    expect(painted(before + 3)).toBe(2)
  })
})

describe('filling a layer by call', () => {
  it('fills the armed layer as one history entry', async () => {
    const { engine, patches } = await mounted(TWO_LAYERS)

    expect(engine.fillLayer(null, 0xff0000)).toBeNull()
    expect(engine.fillLayer('layer-1', null)).toBeNull()

    expect(patches).toHaveLength(2)
  })

  it('refuses a layer whose pixels are locked', async () => {
    const locked = { ...pixelLayer('ink', 'Ink'), locked: { ...UNLOCKED, pixels: true } }
    const { engine, patches } = await mounted({
      ...TWO_LAYERS,
      layers: [...DEFAULT_CANVAS.layers, locked],
    })

    expect(engine.fillLayer('ink', 0xff0000)).toBe('paintLocked')
    expect(patches).toEqual([])
  })
})

describe('the eyedropper by call', () => {
  it('answers the colour of the armed layer at a point', async () => {
    canvasGpu().pixels = [0x33, 0x66, 0x99, 255]
    const { engine } = await mounted(TWO_LAYERS)

    expect(engine.pickAt({ x: 4, y: 4 })).toEqual({ color: 0x336699, light: null })
  })

  it('answers null where the layer is transparent, or outside it', async () => {
    canvasGpu().pixels = [0x33, 0x66, 0x99, 0]
    const { engine } = await mounted(TWO_LAYERS)

    expect(engine.pickAt({ x: 4, y: 4 })).toBeNull()
    expect(engine.pickAt({ x: -40, y: 4 })).toBeNull()
  })
})

describe('the eyedropper’s two colours', () => {
  it('takes the foreground on a click, the background with ⌥ held', async () => {
    canvasGpu().pixels = [0x33, 0x66, 0x99, 255]
    const { host, picks, backgroundPicks } = await mounted(TWO_LAYERS, 'picker')

    host.dispatchEvent(new PointerEvent('pointerdown', { clientX: 40, clientY: 50, button: 0 }))
    host.dispatchEvent(
      new PointerEvent('pointerdown', { clientX: 40, clientY: 50, button: 0, altKey: true }),
    )

    expect(picks).toEqual([0x336699])
    expect(backgroundPicks).toEqual([0x336699])
  })
})
