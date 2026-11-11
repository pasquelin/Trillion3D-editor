// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import {
  DEFAULT_CANVAS,
  pixelLayer,
  shapeLayer,
  textLayer,
  type CanvasState,
  type Subpath,
  type TextLayer,
} from './canvasState'
import {
  canvasGpu,
  cursorOn,
  drag,
  flushMicrotasks,
  heldDecodes,
  maskPortTo,
  mounted,
  nextFrame,
  overlayRecorder,
  press,
  release,
  SAVED,
  stacked,
} from './canvasEngineTest-fixtures'
import { outlineOnPage, setShapeOutline } from './commands'
import { layerFixture } from './canvas-fixtures'
import { contoursOf, cornerAt, movedAnchors } from './vectorPath'
import type { BuiltTexture } from './canvasEngineState-fixtures'

/**
 * The pen, the slice tool and the text on path tool against the Pixi double, and what the engine
 * draws of paths: what a press decides and what the ports are handed, never what lands on a GPU.
 */

const square = (x: number, y: number, side: number): Subpath => ({
  anchors: [
    cornerAt({ x, y }),
    cornerAt({ x: x + side, y }),
    cornerAt({ x: x + side, y: y + side }),
    cornerAt({ x, y: y + side }),
  ],
  closed: true,
})

/** A live rectangle at 100, 100: what the pen edits the outline of with no path active. */
const BOX = shapeLayer(
  'box',
  'Box',
  { x: 100, y: 100 },
  {
    shape: 'rectangle',
    from: { x: 0, y: 0 },
    to: { x: 100, y: 50 },
    sides: 5,
    fill: 0xff0000,
    stroke: null,
  },
)

/** The rectangle under a linked mask, alone on the stack. */
const MASKED_BOX = stacked([{ ...BOX, mask: { enabled: true, linked: true } }])

type Pass = ReturnType<typeof canvasGpu>['passes'][number]

/** What `pass` laid a texture with — a mask's copy —, where, and what it shows. */
const copyIn = (pass: Pass | undefined) => pass?.drawn.find(node => node.shows !== null)

/** Whether `pass` laid a mask's copy moved by 11, 6: the corner these cases pull out. */
const shiftedBy = (pass: Pass): boolean => {
  const laid = copyIn(pass)
  return laid?.x === 11 && laid.y === 6
}

/** A press with the keys a pen gesture reads. */
function pressWith(
  host: HTMLElement,
  x: number,
  y: number,
  keys: { altKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
) {
  host.dispatchEvent(
    new PointerEvent('pointerdown', { clientX: x, clientY: y, button: 0, ...keys }),
  )
}

const click = (host: HTMLElement, x: number, y: number) => {
  press(host, x, y)
  release(x, y)
}

const anchorsOf = (state: CanvasState) =>
  state.paths[0]?.subpaths.map(subpath => subpath.anchors.map(anchor => [anchor.x, anchor.y]))

describe('the pen', () => {
  it('starts a path at its first click, and lays an anchor at each one after, a step each', async () => {
    const harness = await mounted(DEFAULT_CANVAS, 'pen')

    click(harness.host, 100, 100)
    click(harness.host, 200, 100)
    click(harness.host, 200, 200)

    expect(anchorsOf(harness.stack())).toEqual([
      [
        [100, 100],
        [200, 100],
        [200, 200],
      ],
    ])
    // One path made, and each press and its drag held open as one history entry.
    expect(harness.vectors).toEqual(['begin', 'new:path-1', 'end', 'begin', 'end', 'begin', 'end'])
  })

  it('pulls a smooth point’s handles with a drag', async () => {
    const harness = await mounted(DEFAULT_CANVAS, 'pen')
    click(harness.host, 100, 100)

    press(harness.host, 200, 100)
    drag(harness.host, 240, 120)
    release(240, 120)

    expect(harness.stack().paths[0]?.subpaths[0]?.anchors[1]).toEqual({
      x: 200,
      y: 100,
      in: { x: 160, y: 80 },
      out: { x: 240, y: 120 },
      smooth: true,
    })
  })

  it('closes the subpath on its first anchor, and starts another after', async () => {
    const harness = await mounted(DEFAULT_CANVAS, 'pen')
    click(harness.host, 100, 100)
    click(harness.host, 200, 100)
    click(harness.host, 200, 200)

    click(harness.host, 101, 101)
    expect(harness.stack().paths[0]?.subpaths[0]?.closed).toBe(true)

    click(harness.host, 400, 400)
    expect(harness.stack().paths[0]?.subpaths).toHaveLength(2)
  })

  it('ends the subpath under way as Esc does, the next click starting another', async () => {
    const harness = await mounted(DEFAULT_CANVAS, 'pen')
    click(harness.host, 100, 100)
    click(harness.host, 200, 100)

    expect(harness.engine.endPenPath()).toBe(true)
    expect(harness.engine.endPenPath()).toBe(false)
    click(harness.host, 300, 300)

    expect(anchorsOf(harness.stack())).toEqual([
      [
        [100, 100],
        [200, 100],
      ],
      [[300, 300]],
    ])
  })

  it('edits the active path: a click on a segment adds an anchor, on an anchor deletes it', async () => {
    const state = {
      ...DEFAULT_CANVAS,
      paths: [{ id: 'p', name: 'P', subpaths: [square(100, 100, 100)] }],
    }
    const harness = await mounted(state, 'pen')
    harness.engine.setActivePath('p')

    click(harness.host, 150, 100)
    expect(harness.stack().paths[0]?.subpaths[0]?.anchors).toHaveLength(5)

    click(harness.host, 200, 200)
    expect(anchorsOf(harness.stack())?.[0]).not.toContainEqual([200, 200])
  })

  it('drags an anchor with ⌘, and makes a corner of a smooth point with ⌥', async () => {
    const smooth: Subpath = {
      anchors: [
        cornerAt({ x: 100, y: 100 }),
        { x: 200, y: 100, in: { x: 180, y: 100 }, out: { x: 220, y: 100 }, smooth: true },
      ],
      closed: false,
    }
    const harness = await mounted(
      { ...DEFAULT_CANVAS, paths: [{ id: 'p', name: 'P', subpaths: [smooth] }] },
      'pen',
    )
    harness.engine.setActivePath('p')

    pressWith(harness.host, 100, 100, { metaKey: true })
    drag(harness.host, 110, 130)
    release(110, 130)
    expect(harness.stack().paths[0]?.subpaths[0]?.anchors[0]).toMatchObject({ x: 110, y: 130 })

    pressWith(harness.host, 200, 100, { altKey: true })
    release(200, 100)
    expect(harness.stack().paths[0]?.subpaths[0]?.anchors[1]).toEqual(cornerAt({ x: 200, y: 100 }))
  })

  it('says with its cursor what a press would do there', async () => {
    const state = {
      ...DEFAULT_CANVAS,
      paths: [{ id: 'p', name: 'P', subpaths: [square(100, 100, 100)] }],
    }
    const harness = await mounted(state, 'pen')
    harness.engine.setActivePath('p')

    drag(harness.host, 600, 600)
    const elsewhere = cursorOn(harness.host)
    drag(harness.host, 150, 100)
    const onSegment = cursorOn(harness.host)

    expect(elsewhere).toContain('data:image/svg+xml')
    expect(onSegment).toContain('data:image/svg+xml')
    expect(onSegment).not.toBe(elsewhere)
  })

  it('draws the active path’s anchors as squares, and only its curves under another tool', async () => {
    const recorder = overlayRecorder()
    const state = {
      ...DEFAULT_CANVAS,
      paths: [{ id: 'p', name: 'P', subpaths: [square(100, 100, 100)] }],
    }
    const harness = await mounted(state, 'pen')
    harness.engine.setActivePath('p')
    await nextFrame()
    const squares = () =>
      recorder.fills.filter(([, , width, height]) => width === 7 && height === 7)
    expect(squares()).toHaveLength(4)

    recorder.fills.length = 0
    harness.engine.setTool('brush')
    await nextFrame()
    expect(squares()).toHaveLength(0)
    expect(recorder.corners).toContainEqual([100, 100])
  })

  it('selects the anchor it lays, and those ⌘ and ⇧⌘ press, for Delete', async () => {
    const harness = await mounted(DEFAULT_CANVAS, 'pen')
    click(harness.host, 100, 100)
    click(harness.host, 200, 100)
    const path = { kind: 'path', id: 'path-1' }
    expect(harness.engine.penSelection()).toEqual({
      target: path,
      anchors: [{ subpath: 0, index: 1 }],
    })

    pressWith(harness.host, 100, 100, { metaKey: true })
    release(100, 100)
    pressWith(harness.host, 200, 100, { metaKey: true, shiftKey: true })
    release(200, 100)
    expect(harness.engine.penSelection()?.anchors).toEqual([
      { subpath: 0, index: 0 },
      { subpath: 0, index: 1 },
    ])

    // Another tool armed, Delete deletes what it deletes there: no anchor is selected for it.
    harness.engine.setTool('brush')
    expect(harness.engine.penSelection()).toBeNull()
  })

  it('selects no anchor of a path that changed under it, nor once Esc lets the path go', async () => {
    const harness = await mounted(DEFAULT_CANVAS, 'pen')
    click(harness.host, 100, 100)
    click(harness.host, 200, 100)
    const [drawn] = harness.stack().paths
    if (!drawn) throw new Error('no path')

    // An undo of the second anchor: the one selected is no longer there.
    harness.engine.apply({
      ...harness.stack(),
      paths: [{ ...drawn, subpaths: [square(0, 0, 10)] }],
    })
    expect(harness.engine.penSelection()).toBeNull()

    harness.engine.apply({ ...harness.stack(), paths: [drawn] })
    click(harness.host, 300, 100)
    expect(harness.engine.endPenPath()).toBe(true)
    expect(harness.engine.penSelection()).toBeNull()
  })

  // Photoshop's pen and direct selection edit a selected shape layer's path; a live rectangle
  // becomes a path once one of its corners moves.
  it('edits the active shape layer’s outline when no path is active, a live shape becoming a path', async () => {
    const recorder = overlayRecorder()
    const harness = await mounted(stacked([BOX]), 'pen')
    await nextFrame()
    // Its four corners, as squares on screen at 1:1.
    const squares = recorder.fills.filter(([, , width, height]) => width === 7 && height === 7)
    expect(squares.slice(-4).map(([x, y]) => [x, y])).toEqual([
      [97, 97],
      [197, 97],
      [197, 147],
      [97, 147],
    ])

    pressWith(harness.host, 200, 150, { metaKey: true })
    drag(harness.host, 220, 170)
    release(220, 170)

    const moved = harness.stack().layers.find(layer => layer.id === 'box')
    expect(moved).toMatchObject({ shape: 'path', transform: { x: 99, y: 99 } })
    expect(harness.vectors).toEqual(['begin', 'outline:box', 'end'])
    expect(harness.engine.penSelection()).toEqual({
      target: { kind: 'shape', layerId: 'box' },
      anchors: [{ subpath: 0, index: 2 }],
    })

    // ⌘ away from the outline lets its anchors go, as it lets a path go: Delete deletes the layer.
    pressWith(harness.host, 400, 400, { metaKey: true })
    release(400, 400)
    expect(harness.engine.penSelection()).toBeNull()
  })

  // Laid from a corner further out, the shape's own space moves: its linked mask is moved back by
  // as much, so it stays on the page under the shape, the strip it brings in white — shown.
  it('drags an anchor up and left past a masked shape’s corner, nothing clipped, the mask kept', async () => {
    const harness = await mounted(MASKED_BOX, 'pen')
    const gpu = canvasGpu()
    gpu.passes = []
    gpu.polygons = []

    pressWith(harness.host, 100, 100, { metaKey: true })
    drag(harness.host, 90.5, 95)
    release(90.5, 95)

    expect(harness.stack().layers[0]).toMatchObject({ transform: { x: 89, y: 94 } })
    // Every point of the outline inside the layer's own surface, none cut off past its corner.
    const drawn = gpu.polygons.flat()
    expect(drawn.length).toBeGreaterThan(0)
    expect(Math.min(...drawn.map(point => point.x))).toBe(1.5)
    expect(Math.min(...drawn.map(point => point.y))).toBe(1)
    // The mask laid from the copy the step keeps, moved by as much as the layer's own space moved,
    // the strips it leaves white in the same render.
    const carried = gpu.passes.find(shiftedBy)
    expect(carried?.clear).toBe(true)
    expect(carried?.drawn.flatMap(node => node.rects)).toEqual([
      { x: 0, y: 0, width: 11, height: 1024 },
      { x: 0, y: 0, width: 1024, height: 6 },
    ])
  })

  it('starts a path, not a subpath of the shape, on a press away from its outline', async () => {
    const harness = await mounted(stacked([BOX]), 'pen')

    click(harness.host, 400, 400)

    expect(harness.vectors).toEqual(['begin', 'new:path-1', 'end'])
    expect(harness.stack().layers.find(layer => layer.id === 'box')).toMatchObject({
      shape: 'rectangle',
    })
  })
})

/**
 * A shape laid from a corner further out under a linked mask, as a step of the history moves its
 * mask (`setShapeOutline`): the engine keeps the mask as the step found it, lays that copy at each
 * move and back on the undo, and moves it only once its pixels are in.
 */
describe('a linked mask moved with its shape', () => {
  const corner = { subpath: 0, index: 0 }
  const page = outlineOnPage(MASKED_BOX, BOX)
  /** Its first anchor pulled up and left: its corner goes out by 11, 6 (`outward`). */
  const pulled = movedAnchors(page, [corner], -9.5, -5)
  /** What the textures made since `made` and `freed` were counted still hold: none, or a copy. */
  const heldSince = (made: number, freed: number) =>
    canvasGpu().texturesCreated - made - (canvasGpu().texturesDestroyed - freed)

  // Moved back, the pixels the move pushed past the far edge came back white.
  it('lays the copy its step kept back unmoved on the undo, its far edge included', async () => {
    const { engine } = await mounted(MASKED_BOX, 'pen')
    const step = setShapeOutline('box', pulled, maskPortTo(engine))
    const from = canvasGpu().passes.length

    const after = step.apply(MASKED_BOX)
    engine.apply(after)
    const carried = canvasGpu().passes.slice(from).find(shiftedBy)
    const back = canvasGpu().passes.length
    engine.apply(step.revert(after))

    const [undone, ...more] = canvasGpu()
      .passes.slice(back)
      .filter(pass => pass.target === carried?.target)
    expect(more).toEqual([])
    expect(undone?.clear).toBe(true)
    expect(copyIn(undone)).toMatchObject({ x: 0, y: 0, shows: copyIn(carried)?.shows })
    expect(undone?.drawn.flatMap(node => node.rects)).toEqual([])
  })

  // Moved at once, the blank mask moved, and the pixels landing after it covered it unmoved.
  it('moves a mask whose saved pixels are still decoding once they land', async () => {
    const { engine } = await mounted(MASKED_BOX, 'pen')
    const decodes = heldDecodes({ width: 1024, height: 1024 })
    const restoring = engine.restoreSnapshot({ layerId: 'box', mask: true, data: SAVED })
    const from = canvasGpu().passes.length

    engine.apply(setShapeOutline('box', pulled, maskPortTo(engine)).apply(MASKED_BOX))
    expect(canvasGpu().passes.slice(from).some(shiftedBy)).toBe(false)

    const landing = canvasGpu().passes.length
    decodes.land()
    await restoring
    await flushMicrotasks()

    const landed = canvasGpu().passes.slice(landing)
    const laid = landed.findIndex(pass => pass.clear && pass.at.x === 0 && pass.at.y === 0)
    expect(laid).toBeGreaterThanOrEqual(0)
    expect(landed.findIndex(shiftedBy)).toBeGreaterThan(laid)
  })

  // Kept for a step nothing will undo, the copy was held on the card for nothing.
  it('keeps nothing for a step that left the history before the pixels it waited for landed', async () => {
    const { engine } = await mounted(MASKED_BOX, 'pen')
    const decodes = heldDecodes({ width: 1024, height: 1024 })
    const restoring = engine.restoreSnapshot({ layerId: 'box', mask: true, data: SAVED })
    const step = setShapeOutline('box', pulled, maskPortTo(engine))
    engine.apply(step.apply(MASKED_BOX))
    engine.releaseSteps([step.id])
    const [made, freed, from] = [
      canvasGpu().texturesCreated,
      canvasGpu().texturesDestroyed,
      canvasGpu().passes.length,
    ]

    decodes.land()
    await restoring
    await flushMicrotasks()

    // Moved all the same — the step stands —, through a copy let go at once.
    expect(canvasGpu().passes.slice(from).some(shiftedBy)).toBe(true)
    expect(heldSince(made, freed)).toBe(0)
  })

  // Asked by the step's undo first: laid back from where it lies, the pixels the move pushed past
  // the far edge came back white.
  it('says whether a step still holds its copy, or a move of it waits for the pixels', async () => {
    const { engine } = await mounted(MASKED_BOX, 'pen')
    const decodes = heldDecodes({ width: 1024, height: 1024 })
    const restoring = engine.restoreSnapshot({ layerId: 'box', mask: true, data: SAVED })
    const step = setShapeOutline('box', pulled, maskPortTo(engine))
    const after = step.apply(MASKED_BOX)
    engine.apply(after)
    expect(engine.holdsMask('box', step.id)).toBe(true)

    decodes.land()
    await restoring
    await flushMicrotasks()
    expect(engine.holdsMask('box', step.id)).toBe(true)
    expect(engine.holdsMask('box', 'another step')).toBe(false)

    // Its copy let go, as past the card's budget: the undo lays nothing, and says so.
    engine.releaseSteps([step.id])
    const from = canvasGpu().passes.length
    expect(engine.holdsMask('box', step.id)).toBe(false)
    expect(step.revert(after)).toBe(after)
    expect(step.failed?.()).toBe(true)
    expect(canvasGpu().passes.slice(from).some(shiftedBy)).toBe(false)
  })

  // Kept again from a mask moved already, its undo laid the mask still moved by the first part.
  it('never keeps a moved mask for its step once the copy it kept is gone', async () => {
    const { engine } = await mounted(MASKED_BOX, 'pen')
    const port = maskPortTo(engine)
    const first = setShapeOutline('box', movedAnchors(page, [corner], -4.5, -2), port)
    const now = first.apply(MASKED_BOX)
    engine.apply(now)
    // Its copy let go, as past the card's budget.
    engine.releaseSteps([first.id])
    const [made, freed] = [canvasGpu().texturesCreated, canvasGpu().texturesDestroyed]

    engine.apply(setShapeOutline('box', pulled, port).apply(now))

    expect(heldSince(made, freed)).toBe(0)
  })

  // Each step's copy spared as the last step's, thirty drags held thirty masks on the card.
  it('lets a step’s copy go past the budget once later steps are newer', async () => {
    // A mask of 2048² in floats, 64 MiB a copy: twelve fill the card's budget.
    const big: CanvasState = { ...MASKED_BOX, width: 2048, height: 2048, depth: 'float' }
    const { engine } = await mounted(big, 'pen')
    let now = big
    const copies: BuiltTexture[][] = []

    for (let step = 0; step < 13; step += 1) {
      const from = canvasGpu().textures.length
      const box = now.layers.find(layer => layer.id === 'box')
      const pulledOut =
        box?.kind === 'shape' ? movedAnchors(outlineOnPage(now, box), [corner], -2, 0) : []
      now = setShapeOutline('box', pulledOut, maskPortTo(engine, step)).apply(now)
      engine.apply(now)
      copies.push(canvasGpu().textures.slice(from))
    }

    expect(copies.map(made => made.length)).toEqual(copies.map(() => 1))
    expect(copies[0]?.every(copy => copy.destroyed)).toBe(true)
    expect(copies.at(-1)?.every(copy => copy.destroyed)).toBe(false)
  })

  /**
   * A crop's copies, past the card's budget whole, kept after a move of a mask whose pixels are
   * on their way — and, `stepAfter`, a step after the crop keeping nothing — then the pixels landed:
   * whether the crop can still be undone.
   */
  async function cropKeptPastLanding(stepAfter: boolean): Promise<boolean> {
    // Fifty surfaces of 2048² in bytes, 16 MiB each.
    const washes = Array.from({ length: 48 }, (_, n) => pixelLayer(`wash-${n}`, `Wash ${n}`))
    const big: CanvasState = {
      ...stacked([...washes, ...MASKED_BOX.layers]),
      width: 2048,
      height: 2048,
    }
    const { engine } = await mounted(big, 'pen')
    const decodes = heldDecodes({ width: 2048, height: 2048 })
    const restoring = engine.restoreSnapshot({ layerId: 'box', mask: true, data: SAVED })
    engine.apply(setShapeOutline('box', pulled, maskPortTo(engine)).apply(big))
    const crop = engine.holdStep()
    const token = engine.keepSurfaces(null, 'canvas:crop')
    crop()
    if (stepAfter) engine.holdStep()()

    decodes.land()
    await restoring
    await flushMicrotasks()
    // One step more: the step after the landing weighs the card again.
    engine.holdStep()()
    return token !== null && engine.holdsSurfaces(token)
  }

  // Run once its pixels land, as a step of its own it stopped sparing the last one, whose ⌘Z then
  // lost its copies.
  it('keeps a move run once its pixels land with the last step, a crop’s copies spared', async () => {
    expect(await cropKeptPastLanding(false)).toBe(true)
  })

  // Weighed as the newest step, it pushed out the crop made after the move that asked for it.
  it('weighs a copy kept once its pixels land in the place of the step that asked', async () => {
    expect(await cropKeptPastLanding(true)).toBe(true)
  })

  // Asked of a mask whose adding was undone before the stage built it, a fill was laid over the
  // next mask given.
  it('forgets what waited for a mask that left the stack before its pixels were in', async () => {
    const { engine } = await mounted(stacked([BOX]), 'pen')
    engine.fillMask('box', 'hide')
    engine.apply(stacked([BOX]))
    const fills = canvasGpu().fills.length

    engine.apply(MASKED_BOX)

    expect(canvasGpu().fills.slice(fills)).not.toContainEqual({ color: 0x000000 })
  })

  it('moves the mask from one copy a drag, no texture a move', async () => {
    const harness = await mounted(MASKED_BOX, 'pen')
    pressWith(harness.host, 100, 100, { metaKey: true })
    const made = canvasGpu().texturesCreated

    // The first move out keeps the mask as the drag found it.
    for (const x of [96.5, 94.5, 92.5, 90.5]) drag(harness.host, x, 99)
    release(90.5, 99)

    expect(harness.stack().layers[0]).toMatchObject({ transform: { x: 89, y: 98 } })
    expect(canvasGpu().texturesCreated).toBe(made + 1)
  })
})

describe('the slice tool', () => {
  it('draws a slice in whole pixels inside the picture, as one step', async () => {
    const harness = await mounted(DEFAULT_CANVAS, 'slice')

    // Clear of the rulers, which a press pulls a guide off.
    press(harness.host, 40.4, 50.6)
    drag(harness.host, 100, 111)
    release(100, 111)

    expect(harness.stack().slices).toEqual([
      { id: 'slice-1', name: 'slice-1', x: 40, y: 51, width: 60, height: 60 },
    ])
    expect(harness.vectors).toEqual(['begin', 'new:slice-1', 'end'])
  })

  it('takes a slice by its inside, chooses it and carries it, held inside the picture', async () => {
    const state = {
      ...DEFAULT_CANVAS,
      slices: [{ id: 's', name: 's', x: 40, y: 40, width: 50, height: 50 }],
    }
    const harness = await mounted(state, 'slice')

    press(harness.host, 60, 60)
    drag(harness.host, 0, 30)
    release(0, 30)

    expect(harness.vectors).toContain('select:s')
    expect(harness.stack().slices[0]).toMatchObject({ x: 0, y: 10, width: 50, height: 50 })
  })

  it('pulls the active slice by a grip', async () => {
    const state = {
      ...DEFAULT_CANVAS,
      slices: [{ id: 's', name: 's', x: 40, y: 40, width: 50, height: 50 }],
    }
    const harness = await mounted(state, 'slice')
    harness.engine.setActiveSlice('s')

    press(harness.host, 90, 90)
    drag(harness.host, 130, 120)
    release(130, 120)

    expect(harness.stack().slices[0]).toMatchObject({ x: 40, y: 40, width: 90, height: 80 })
  })

  it('names each slice on screen, while the tool is armed', async () => {
    const recorder = overlayRecorder()
    const state = {
      ...DEFAULT_CANVAS,
      slices: [{ id: 's', name: 'coin', x: 40, y: 40, width: 50, height: 50 }],
    }
    await mounted(state, 'slice')
    await nextFrame()
    // The tag behind its name: four pixels in and six a character wide, as the recorder measures.
    expect(recorder.fills).toContainEqual([40, 40, 28, 14])
  })
})

describe('the text on path tool', () => {
  it('asks for words on the path a click lands near, from where it landed', async () => {
    const line = {
      anchors: [cornerAt({ x: 100, y: 100 }), cornerAt({ x: 300, y: 100 })],
      closed: false,
    }
    const harness = await mounted(
      { ...DEFAULT_CANVAS, paths: [{ id: 'p', name: 'P', subpaths: [line] }] },
      'textPath',
    )

    click(harness.host, 150, 103)
    click(harness.host, 150, 300)

    expect(harness.alongs).toEqual([{ pathId: 'p', subpath: 0, offset: 50 }])
  })
})

describe('what is drawn of a path', () => {
  it('fills a path with its holes cut out, as one history entry', async () => {
    const harness = await mounted(stacked([layerFixture({ id: 'paint' })]), 'move')
    canvasGpu().polygons = []

    const refused = harness.engine.fillPath(
      null,
      contoursOf([square(0, 0, 100), square(25, 25, 50)]),
      0xff0000,
    )

    expect(refused).toBeNull()
    expect(canvasGpu().polygons).toHaveLength(2)
    expect(canvasGpu().cuts).toBe(1)
    expect(harness.patches).toHaveLength(1)
  })

  it('strokes every subpath of a path with the brush, as one history entry', async () => {
    const harness = await mounted(stacked([layerFixture({ id: 'paint' })]), 'pen')
    const runs = [
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
    ]

    expect(harness.engine.strokeRuns(runs, 'brush', DEFAULT_BRUSH)).toBeNull()
    expect(harness.patches).toHaveLength(1)
  })

  it('draws a path shape layer: its regions filled, its hole cut, its outline stroked', async () => {
    canvasGpu().polygons = []
    canvasGpu().strokes = []
    const layer = shapeLayer(
      'shape',
      'Contour',
      { x: 0, y: 0 },
      {
        shape: 'path',
        from: { x: 0, y: 0 },
        to: { x: 100, y: 100 },
        sides: 5,
        fill: 0x00ff00,
        stroke: { color: 0x0000ff, width: 3 },
        subpaths: [square(0, 0, 100), square(25, 25, 50)],
      },
    )
    await mounted(stacked([layer]), 'move')

    expect(canvasGpu().polygons).toHaveLength(2)
    expect(canvasGpu().cuts).toBe(1)
    expect(canvasGpu().strokes).toContainEqual({ color: 0x0000ff, width: 3 })
    // On a picture of bytes, one drawing takes the fill and the stroke: no light to lay apart.
    const drawn = canvasGpu().passes.filter(pass => pass.target === 0)
    expect(drawn.length).toBeGreaterThan(0)
    for (const pass of drawn) expect(pass.children).toEqual([])
  })

  it('lays the words of a caption on a path letter by letter, what does not fit left out', async () => {
    const line = {
      anchors: [cornerAt({ x: 0, y: 100 }), cornerAt({ x: 45, y: 100 })],
      closed: false,
    }
    const caption: TextLayer = {
      ...textLayer('words', 'ab cdef', { x: 0, y: 0 }),
      along: { subpath: line, offset: 0, side: 'above' },
    }
    await mounted(stacked([caption]), 'move')

    // Ten pixels a letter in the double: four fit in 45, the space taking room and drawing nothing.
    const letters = canvasGpu().passes.map(pass =>
      pass.children.flatMap(child =>
        'text' in child && typeof child.text === 'string' ? [child.text] : [],
      ),
    )
    expect(letters.filter(one => one.length > 0).at(-1)).toEqual(['a', 'b', 'c'])
  })

  it('cuts a rectangle of the picture as it shows, for a slice', async () => {
    const harness = await mounted(DEFAULT_CANVAS, 'move')
    canvasGpu().extracted = []

    const bytes = await harness.engine.flattenRegion({ x: 10, y: 20, width: 30, height: 40 })

    expect(bytes).not.toBeNull()
    expect(canvasGpu().extracted.at(-1)?.frame).toMatchObject({
      x: 10,
      y: 20,
      width: 30,
      height: 40,
    })
  })
})
