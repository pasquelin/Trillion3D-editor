// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CANVAS, pixelLayer, UNLOCKED, type CanvasState } from './canvasState'
import { canvasGpu, mounted, nextFrame } from './canvasEngineTest-fixtures'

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

  // Two parts of one entry, each a whole budget: the second evicted the first, which the entry's
  // own rollback, or the ⌘Z after it, then could not pour back.
  it('spares what every part of the step being made kept, until the step is over', async () => {
    const { engine } = await mounted(BIG)
    const entry = engine.holdStep()
    const firstPart = engine.holdStep()
    const first = engine.keepSurfaces(['layer-1'], 'part:1')
    firstPart()
    const secondPart = engine.holdStep()
    const second = engine.keepSurfaces(['ink'], 'part:2')
    secondPart()

    expect(first && engine.holdsSurfaces(first)).toBe(true)
    expect(second && engine.holdsSurfaces(second)).toBe(true)
    entry()
  })

  // Spared until the move was over, ten crops of a large picture jumped over kept gigabytes.
  it('keeps no more than the budget and one step across a jump of several', async () => {
    const { engine } = await mounted(BIG)
    const tokens: (string | null)[] = []
    for (let n = 0; n < 3; n += 1) {
      const step = engine.holdStep()
      tokens.push(engine.keepSurfaces(null, `crop:${n}`))
      step()
    }

    expect(tokens.map(token => token !== null && engine.holdsSurfaces(token))).toEqual([
      false,
      false,
      true,
    ])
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
