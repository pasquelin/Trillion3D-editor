// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import {
  groupLayer,
  IDENTITY,
  pixelLayer,
  shapeLayer,
  textLayer,
  type CanvasState,
  type Layer,
  type Transform,
} from './canvasState'
import {
  cursorOn,
  doubleClick,
  drag,
  mounted,
  PARAGRAPH,
  press,
  release,
  stacked,
  VIEW_1_1,
} from './canvasEngineTest-fixtures'

/**
 * The move tool and the text tool on a layer that hangs in a moved or turned group, against the
 * Pixi double: where the frame is drawn, which gesture a press starts, and what a drag writes.
 * The layer's own transform is written under its groups, so every one of them has to read the
 * placement the engine draws (`placementOf`) — not the layer's transform alone.
 */

const BARE_VIEW = { ...VIEW_1_1, rulers: false, guides: false, snap: false }

/** A square whose frame is its own 0,0 → 100,100 (a shape's bounds carry a pixel of margin). */
const square = (at: { x: number; y: number }): Layer =>
  shapeLayer('square', 'Square', at, {
    shape: 'rectangle',
    from: { x: 1, y: 1 },
    to: { x: 99, y: 99 },
    sides: 4,
    fill: 0xff0000,
    stroke: null,
  })

const inGroup = (transform: Partial<Transform>, child: Layer): CanvasState => ({
  ...stacked([
    pixelLayer('layer-1', 'Background'),
    { ...groupLayer('g', 'Group', [child]), transform: { ...IDENTITY, ...transform } },
  ]),
  activeLayerId: child.id,
})

/**
 * A quarter turn about the document's middle (512, 512): the square drawn at 400..500 on both
 * axes stands at 524..624 across and 400..500 down, its north-west corner top right.
 */
const TURNED = inGroup({ rotation: Math.PI / 2 }, square({ x: 400, y: 400 }))

describe('the move tool on a layer of a turned group', () => {
  it('frames the content where it is drawn, so its corner is a grip', async () => {
    const { engine, host, layers } = await mounted(TURNED, 'move')
    engine.setView(BARE_VIEW)

    // Where the north-west grip is drawn now; the layer's own transform puts it at 400, 400.
    press(host, 624, 400)
    drag(host, 650, 380)
    release(650, 380)

    expect(layers.some(call => call.startsWith('transform:square'))).toBe(true)
    expect(layers.some(call => call.startsWith('translate:'))).toBe(false)
  })

  it('turns the grip’s cursor with the group', async () => {
    const { engine, host } = await mounted(TURNED, 'move')
    engine.setView(BARE_VIEW)

    // The east grip of the square, turned a quarter, pulls down: the arrow runs up and down.
    host.dispatchEvent(new PointerEvent('pointermove', { clientX: 574, clientY: 500 }))

    expect(cursorOn(host)).toBe('ns-resize')
  })

  it('scales the layer as far as the hand pulls its grip, through the turn', async () => {
    const { engine, host, layers } = await mounted(TURNED, 'move')
    engine.setView(BARE_VIEW)

    // The south-east grip, at 500, 500 in the group's own space; the north-west one holds.
    // 600, 600 there is 424, 600 on screen: twice the size on both axes.
    press(host, 524, 500)
    drag(host, 424, 600)
    release(424, 600)

    expect(layers.at(-2)).toBe('transform:square:2.00:2.00:0.00')
  })

  it('moves the layer the way the hand goes, not along the group’s turned axes', async () => {
    const { engine, host, layers } = await mounted(TURNED, 'move')
    engine.setView(BARE_VIEW)

    press(host, 574, 450)
    drag(host, 674, 450)
    release(674, 450)

    // A hundred to the right on screen is a hundred up in the group, turned a quarter.
    expect(layers.at(-2)).toBe('translate:square:400:300')
  })
})

describe('a caption in a moved group', () => {
  const moved = inGroup(
    { x: 300, y: 200 },
    textLayer('caption', 'Bonjour', { x: 10, y: 20 }, PARAGRAPH),
  )

  it('opens for typing where its words are drawn, under the text tool', async () => {
    const { host, captions } = await mounted(moved, 'text')

    // Its box runs 310..790 across and 220..340 down: the group's move and its own.
    press(host, 400, 300)
    release(400, 300)

    expect(captions).toEqual([{ layerId: 'caption' }])
  })

  it('opens for typing on a double click of the move tool', async () => {
    const { host, captions } = await mounted(moved, 'move')

    doubleClick(host, 400, 300)

    expect(captions).toEqual([{ layerId: 'caption' }])
  })
})
