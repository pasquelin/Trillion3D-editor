// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { selectionHolds, type CanvasSelection } from './canvasSelection'
import { DEFAULT_CANVAS } from './canvasState'
import {
  cursorOn,
  drag,
  mounted,
  nextFrame,
  overlayRecorder,
  release,
  VIEW_1_1,
} from './canvasEngineTest-fixtures'

/** Rulers and guides off, so every line the overlay traces belongs to a selection. */
const BARE = { ...VIEW_1_1, rulers: false, guides: false, snap: false, grid: false }

/** A box of 100 from 100 to 200: what each test starts selected. */
const BOX: CanvasSelection = { kind: 'rect', rect: { x: 100, y: 100, width: 100, height: 100 } }

type Keys = { shiftKey?: boolean; altKey?: boolean }

/** A press with keys held, which `press` cannot say. */
function pressWith(host: HTMLElement, x: number, y: number, keys: Keys): void {
  host.dispatchEvent(
    new PointerEvent('pointerdown', { clientX: x, clientY: y, button: 0, ...keys }),
  )
}

/** A hover with keys held: no button down, so no gesture is open. */
function hoverWith(host: HTMLElement, x: number, y: number, keys: Keys): void {
  host.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, ...keys }))
}

/** The select tool armed over a document holding `BOX`, and nothing published yet. */
async function selecting(selection: CanvasSelection = BOX) {
  const harness = await mounted(DEFAULT_CANVAS, 'select')
  harness.engine.setView(BARE)
  harness.engine.setSelection(selection)
  return harness
}

/** A drag from one corner to the other, then the release and the frame that tells React. */
async function carve(
  host: HTMLElement,
  from: [number, number],
  to: [number, number],
  keys: Keys = {},
): Promise<void> {
  pressWith(host, from[0], from[1], keys)
  drag(host, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2)
  drag(host, to[0], to[1])
  release(to[0], to[1])
  await nextFrame()
}

const holds = (selection: CanvasSelection | undefined, x: number, y: number): boolean =>
  selectionHolds(selection ?? null, { x, y })

describe('combining a drag with the selection', () => {
  it('adds with Shift held at the press', async () => {
    const { host, selections } = await selecting()

    await carve(host, [300, 300], [400, 400], { shiftKey: true })

    const union = selections.at(-1)
    expect(union?.kind).toBe('raster')
    expect(holds(union, 150, 150)).toBe(true)
    expect(holds(union, 350, 350)).toBe(true)
    expect(holds(union, 250, 250)).toBe(false)
  })

  it('subtracts with Alt held at the press', async () => {
    const { host, selections } = await selecting()

    await carve(host, [150, 50], [250, 250], { altKey: true })

    const bitten = selections.at(-1)
    expect(holds(bitten, 120, 150)).toBe(true)
    expect(holds(bitten, 170, 150)).toBe(false)
  })

  it('intersects with both held', async () => {
    const { host, selections } = await selecting()

    await carve(host, [150, 50], [250, 250], { shiftKey: true, altKey: true })

    const shared = selections.at(-1)
    expect(holds(shared, 170, 150)).toBe(true)
    expect(holds(shared, 120, 150)).toBe(false)
  })

  it('follows the mode the bar armed when no key is held', async () => {
    const { engine, host, selections } = await selecting()
    engine.setSelectionMode('add')

    // Inside the selection, yet carving: only the replace mode takes hold of it.
    await carve(host, [150, 150], [300, 300])

    const union = selections.at(-1)
    expect(holds(union, 110, 110)).toBe(true)
    expect(holds(union, 290, 290)).toBe(true)
  })

  it('lets the keys win over the bar', async () => {
    const { engine, host, selections } = await selecting()
    engine.setSelectionMode('subtract')

    await carve(host, [300, 300], [400, 400], { shiftKey: true })

    expect(holds(selections.at(-1), 150, 150)).toBe(true)
    expect(holds(selections.at(-1), 350, 350)).toBe(true)
  })

  it('tells React once, at the release, and keeps showing the selection until then', async () => {
    const { engine, host, selections } = await selecting()
    engine.setSelectionMode('add')

    pressWith(host, 300, 300, {})
    for (const at of [320, 340, 360]) drag(host, at, at)
    await nextFrame()
    expect(selections).toEqual([])

    release(360, 360)
    await nextFrame()
    expect(selections).toHaveLength(1)
  })

  it('draws the region being carved in ants beside the selection', async () => {
    const { corners } = overlayRecorder()
    const { engine, host } = await selecting()
    engine.setSelectionMode('add')
    await nextFrame()

    pressWith(host, 300, 300, {})
    drag(host, 400, 400)
    corners.length = 0
    await nextFrame()

    // Crisp lines sit on half pixels: the selection's corner and the marquee's, both traced.
    expect(corners).toContainEqual([100.5, 100.5])
    expect(corners).toContainEqual([400.5, 400.5])
  })

  it('combines a lasso once its points are all in', async () => {
    const { engine, host, selections } = await selecting()
    engine.setSelectionShape('lasso')

    pressWith(host, 150, 50, { altKey: true })
    drag(host, 250, 50)
    drag(host, 250, 250)
    drag(host, 150, 250)
    await nextFrame()
    expect(selections).toEqual([])
    release(150, 250)
    await nextFrame()

    expect(selections).toHaveLength(1)
    expect(holds(selections[0], 120, 150)).toBe(true)
    expect(holds(selections[0], 170, 150)).toBe(false)
  })

  it('leaves the selection alone when Shift clicks nothing out', async () => {
    const { host, selections } = await selecting()

    pressWith(host, 300, 300, { shiftKey: true })
    release(300, 300)
    await nextFrame()

    expect(selections).toEqual([])
  })
})

describe('Shift and the square', () => {
  it('does not square a box when Shift chose the mode at the press', async () => {
    const { host, selections } = await selecting(null)

    pressWith(host, 300, 300, { shiftKey: true })
    drag(host, 400, 350, true)
    release(400, 350)
    await nextFrame()

    expect(selections.at(-1)).toEqual({
      kind: 'rect',
      rect: { x: 300, y: 300, width: 100, height: 50 },
    })
  })

  it('still squares a box when Shift comes only during the drag', async () => {
    const { host, selections } = await selecting(null)

    pressWith(host, 300, 300, {})
    drag(host, 400, 350, true)
    release(400, 350)
    await nextFrame()

    expect(selections.at(-1)).toEqual({
      kind: 'rect',
      rect: { x: 300, y: 300, width: 100, height: 100 },
    })
  })
})

describe('moving the selection', () => {
  it('drags the selection when the press lands inside it', async () => {
    const { host, selections } = await selecting()

    pressWith(host, 150, 150, {})
    drag(host, 170, 190)
    await nextFrame()
    expect(selections.at(-1)).toEqual({
      kind: 'rect',
      rect: { x: 120, y: 140, width: 100, height: 100 },
    })

    release(170, 190)
    await nextFrame()
    expect(selections.at(-1)).toEqual({
      kind: 'rect',
      rect: { x: 120, y: 140, width: 100, height: 100 },
    })
  })

  it('lands on whole pixels whatever the zoom', async () => {
    const { engine, host, selections } = await selecting()
    engine.setView({ ...BARE, viewport: { x: 0, y: 0, scale: 2 } })

    pressWith(host, 300, 300, {})
    drag(host, 321, 343)
    await nextFrame()

    const moved = selections.at(-1)
    expect(moved?.kind === 'rect' && [moved.rect.x, moved.rect.y]).toEqual([111, 122])
  })

  it('deselects on a click inside that never became a drag', async () => {
    const { host, selections } = await selecting()

    pressWith(host, 150, 150, {})
    release(150, 150)
    await nextFrame()

    expect(selections).toEqual([null])
  })

  it('carves rather than moves when a key is held', async () => {
    const { host, selections } = await selecting()

    await carve(host, [150, 150], [300, 300], { shiftKey: true })

    expect(selections.at(-1)?.kind).toBe('raster')
    expect(holds(selections.at(-1), 110, 110)).toBe(true)
  })
})

describe('the cursor over a selection', () => {
  it('says the selection moves where a press would drag it', async () => {
    const { host } = await selecting()

    hoverWith(host, 150, 150, {})
    expect(cursorOn(host)).toBe('move')

    hoverWith(host, 300, 300, {})
    expect(cursorOn(host)).toBe('')
  })

  it('says nothing of a move while a key would carve instead', async () => {
    const { host } = await selecting()

    hoverWith(host, 150, 150, { shiftKey: true })

    expect(cursorOn(host)).toBe('')
  })

  it('gives the arrows back when the selection goes under a still hand', async () => {
    const { engine, host } = await selecting()
    hoverWith(host, 150, 150, {})

    engine.setSelection(null)

    expect(cursorOn(host)).toBe('')
  })

  it('gives the arrows back when another tool is armed', async () => {
    const { engine, host } = await selecting()
    hoverWith(host, 150, 150, {})

    engine.setTool('brush')

    expect(cursorOn(host)).toBe('')
  })
})
