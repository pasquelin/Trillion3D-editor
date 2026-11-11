// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_CANVAS, pixelLayer, UNLOCKED, type CanvasState } from './canvasState'
import {
  canvasGpu,
  flushMicrotasks,
  mounted,
  nextFrame,
  SAVED,
  stacked,
} from './canvasEngineTest-fixtures'
import type { BuiltTexture } from './canvasEngineState-fixtures'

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

  // Both wait for the surface to come back: the older, poured after the newer, laid it over them.
  it('pours a layer back from its copy, not from saved pixels held for it before', async () => {
    const { engine } = await mounted(TWO_LAYERS)
    const token = engine.keepSurfaces(['ink'], 'layer:remove')
    engine.apply(DEFAULT_CANVAS)
    await nextFrame()
    await engine.restoreSnapshot({ layerId: 'ink', mask: false, data: SAVED })
    const decode = vi.fn(() => new Promise<ImageBitmap>(() => undefined))
    vi.stubGlobal('createImageBitmap', decode)

    expect(token && engine.restoreSurfaces(token)).toBe(true)
    engine.apply(TWO_LAYERS)
    await nextFrame()

    expect(decode).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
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

  /** Two layers of 2048² in floats, 64 MiB each: a keep of both is 128, the card's budget six. */
  const BIG: CanvasState = { ...TWO_LAYERS, width: 2048, height: 2048, depth: 'float' }

  /** Sixteen layers of 2048² in floats, by fours: each four is 256 MiB, three of them the budget. */
  const SIXTEEN = ['layer-1', 'ink', ...Array.from({ length: 14 }, (_, n) => `wash-${n}`)]
  const FOURS = [0, 1, 2, 3].map(n => SIXTEEN.slice(n * 4, n * 4 + 4))
  const HUGE: CanvasState = {
    ...BIG,
    layers: [...TWO_LAYERS.layers, ...SIXTEEN.slice(2).map(id => pixelLayer(id, id))],
  }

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

  // Weighed as each step ends, never later: nothing is read off the card, nothing waits for the
  // page to be idle, and an undo either pours its pixels back or says it cannot.
  it('keeps what fits the card’s budget, newest first, and lets every older keep go at once', async () => {
    const { engine } = await mounted(BIG)

    const steps = keptSteps(engine, 8)

    expect(steps.map(step => holding(engine, step.token))).toEqual([
      false,
      false,
      true,
      true,
      true,
      true,
      true,
      true,
    ])
    expect(steps.map(step => step.copies.every(copy => copy.destroyed))).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ])
    expect(canvasGpu().reads).toBe(0)
  })

  // A step heavier than the whole budget: its own ⌘Z still pours it back.
  it('keeps the newest step whatever it weighs, and lets the older go', async () => {
    const { engine } = await mounted(HUGE)

    const steps = keptSteps(engine, 2)

    expect(steps.map(step => holding(engine, step.token))).toEqual([false, true])
  })

  // Parts of one entry, together past the budget: the second pushed the first out, which the
  // entry's own rollback, or the ⌘Z after it, then could not pour back.
  it('spares every part of the last step until the next step starts', async () => {
    const { engine } = await mounted(HUGE)
    const entry = engine.holdStep()
    const parts = FOURS.map((layerIds, n) => {
      const part = engine.holdStep()
      const token = engine.keepSurfaces(layerIds, `part:${n}`)
      part()
      return token
    })
    entry()

    expect(parts.map(token => holding(engine, token))).toEqual([true, true, true, true])

    keptSteps(engine, 1, FOURS[3])
    // The next step's 256 MiB and the two newest parts fill the budget; the older parts go.
    expect(parts.map(token => holding(engine, token))).toEqual([false, false, true, true])
  })

  // An engine per picture, each with a budget of its own, let four pictures hold four times it.
  it('shares one budget between the pictures, the oldest step of any of them going first', async () => {
    const first = await mounted(BIG)
    const older = keptSteps(first.engine, 3)
    const second = await mounted(BIG)

    const newer = keptSteps(second.engine, 4)

    // 768 MiB: the four of the second picture and the two newer of the first, 128 each.
    expect(older.map(step => holding(first.engine, step.token))).toEqual([false, true, true])
    expect(newer.map(step => holding(second.engine, step.token))).toEqual([true, true, true, true])
  })

  // The layers an edit takes off the stack: their surfaces go to its keep as they leave.
  it('holds a layer taken off the stack under the keep of the step that took it', async () => {
    const { engine } = await mounted(TWO_LAYERS)
    const step = engine.holdStep()
    const token = engine.keepSurfaces([], 'layer:remove', ['ink'])
    step()
    const { textures } = canvasGpu()
    const inkTexture = textures.find(texture => !texture.destroyed && texture.width === 1024)

    engine.apply({ ...TWO_LAYERS, layers: DEFAULT_CANVAS.layers, activeLayerId: 'layer-1' })

    expect(holding(engine, token)).toBe(true)
    expect(inkTexture?.destroyed).toBe(false)
    expect(token && engine.restoreSurfaces(token)).toBe(true)
  })

  // Pushed out, the edit that took the layer off says it cannot give it back: the history stops
  // there, where it gave the layer back empty.
  it('lets a layer taken off the stack go with its keep, which then says so', async () => {
    const { engine } = await mounted(BIG)
    const step = engine.holdStep()
    const token = engine.keepSurfaces([], 'layer:remove', ['ink'])
    step()
    engine.apply({ ...BIG, layers: DEFAULT_CANVAS.layers, activeLayerId: 'layer-1' })

    keptSteps(engine, 12, ['layer-1'])

    expect(holding(engine, token)).toBe(false)
    expect(token && engine.restoreSurfaces(token)).toBe(false)
  })

  // Each poured back at an order of its own, the newest alone was spared by the weighing before
  // the stack came: fifteen float layers flattened, 960 MiB, came back three of them empty.
  it('gives every layer of an undo past the budget back the surface it left with', async () => {
    const { engine } = await mounted(HUGE)
    const surfaces = canvasGpu().textures.filter(texture => texture.width === 2048)
    const flatten = engine.holdStep()
    const token = engine.keepSurfaces([], 'image:flatten', SIXTEEN.slice(1))
    flatten()
    engine.apply({ ...HUGE, layers: DEFAULT_CANVAS.layers, activeLayerId: 'layer-1' })

    const undo = engine.holdStep()
    expect(token && engine.restoreSurfaces(token)).toBe(true)
    undo()
    engine.apply(HUGE)

    expect(surfaces).toHaveLength(16)
    expect(surfaces.filter(texture => texture.destroyed)).toEqual([])
  })

  // A copy poured into a surface built afresh — the one the layer left with let go meanwhile — came
  // unclaimed: the layer's picture was drawn again over the pixels the undo gave back.
  it('pours a placed layer’s copy back as its own pixels, its picture not drawn over them', async () => {
    const background = pixelLayer('layer-1', 'Background')
    const laid = { ...pixelLayer('a', 'A'), source: 'asset-7' }
    const { engine } = await mounted(stacked([background, laid]))
    await flushMicrotasks()
    const step = engine.holdStep()
    const token = engine.keepSurfaces(null, 'image:flatten', ['a'])
    step()
    engine.apply(stacked([background]))
    engine.dropPictures(['a'])
    canvasGpu().decoded = []

    const undo = engine.holdStep()
    expect(token && engine.restoreSurfaces(token)).toBe(true)
    undo()
    engine.apply(stacked([background, laid]))
    await flushMicrotasks()

    expect(canvasGpu().decoded).toEqual([])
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

  // A reopened layer is claimed before its saved pixels decode: a copy made in that window copied
  // the blank surface with the claim, and never got the pixels.
  it('gives a copy made while its source decodes its saved pixels those pixels once they land', async () => {
    const { engine } = await mounted(TWO_LAYERS)
    const decodes: ((bitmap: ImageBitmap) => void)[] = []
    vi.stubGlobal(
      'createImageBitmap',
      () => new Promise<ImageBitmap>(resolve => decodes.push(resolve)),
    )
    const restoring = engine.restoreSnapshot({ layerId: 'ink', mask: false, data: SAVED })
    engine.copyInto('ink', 'copy')
    engine.apply({ ...TWO_LAYERS, layers: [...TWO_LAYERS.layers, pixelLayer('copy', 'Copy')] })
    await nextFrame()
    const copy = canvasGpu().textures.at(-1)
    const painted = () => canvasGpu().painted.filter(target => target === copy?.id).length
    const before = painted()

    // `as`: the engine reads a bitmap's size and closes it, all this one has.
    const bitmap = { width: 200, height: 100, close: () => undefined } as unknown as ImageBitmap
    for (const resolve of decodes) resolve(bitmap)
    await restoring
    await flushMicrotasks()

    expect(decodes).toHaveLength(2)
    expect(painted()).toBe(before + 1)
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
