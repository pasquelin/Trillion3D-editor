// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// First: it doubles Pixi before the undo store below pulls it in.
import {
  canvasGpu,
  dabsPiled,
  drag,
  mounted,
  photographsOf,
  press,
  regionsRead,
  release,
  stacked,
  strokeBy,
  strokesLaid,
  texturesFromHere,
} from './canvasEngineTest-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { DEFAULT_BRUSH, dabsAlong } from './brush'
import { greyOf } from './canvasEngineSupport1'
import { DEFAULT_CANVAS, pixelLayer } from './canvasState'
import { PixelPatches } from './PixelPatches'

/**
 * A stroke's buffer against the Pixi double: its dabs pile up in a coverage of their own, and the
 * surface over what they reached is laid again from what it held at the press — what is drawn
 * where, never what lands on a real GPU.
 */

/**
 * A hard brush, half opaque: its tip has an edge of one texel, its dabs land where the hand is —
 * the brush's and not the pencil's, which lays whole pixels (`paintsWholePixels`).
 */
const HALF = { ...DEFAULT_BRUSH, size: 8, hardness: 1, opacity: 0.5, color: 0xff0000 }

/** A tab whose hand holds the brush at `HALF`. */
async function hardBrush() {
  const harness = await mounted(DEFAULT_CANVAS, 'brush')
  harness.engine.setBrush(HALF)
  return harness
}

/** The alpha each pass piled its dabs at: what the tip was stamped at, the brush's opacity. */
const dabAlphas = () => dabsPiled().map(({ alpha }) => alpha)

/** Every dab piled, in order: where each stamped tip's centre lay. */
const dabsAt = () => dabsPiled().flatMap(({ centres }) => centres)

const LINE = [
  { x: 100, y: 100 },
  { x: 140, y: 100 },
]

describe('a stroke’s buffer', () => {
  // Measured on a real GPU: red at half opacity came out at 239/255 through two points 40 apart,
  // 254/255 through 41 a pixel apart — each dab laid on the surface at the opacity.
  it('piles every dab at the brush’s opacity in `max`, and lays the pile once, never a dab', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()

    expect(engine.strokeAlong(LINE, 'brush', HALF)).toBeNull()

    expect(new Set(dabAlphas())).toEqual(new Set([0.5]))
    const laid = strokesLaid()
    // The press and the move: every write on the surface is one of them.
    expect(laid).toHaveLength(2)
    expect(canvasGpu().passes.filter(pass => pass.target === 0)).toHaveLength(2)
    for (const { laid: over } of laid) {
      // The coverage, inked; at full alpha — its opacity is already in it.
      expect(
        over.map(node => ({ blend: node.blendMode, tint: node.tint, alpha: node.alpha })),
      ).toEqual([{ blend: 'normal', tint: 0xff0000, alpha: 1 }])
    }
    expect(patches).toHaveLength(1)
  })

  it('lays the region it reached as the surface held it at the press, the undo’s own photograph', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()

    engine.strokeAlong(LINE, 'brush', HALF)

    const [atPress, alongMove] = strokesLaid()
    // 8 across and a pixel of rim around each dab: the press's, then the move's from 102 to 140.
    expect(atPress?.region).toEqual({ x: 95, y: 95, width: 10, height: 10 })
    expect(alongMove?.region).toEqual({ x: 97, y: 95, width: 48, height: 10 })
    // What the tile held before the stroke, photographed at its first write and laid back at each,
    // in place of what is there: nothing is erased first.
    const [before] = photographsOf()
    for (const pass of canvasGpu().passes.filter(one => one.target === 0)) {
      expect(pass.drawn.map(node => node.blendMode)).not.toContain('erase')
    }
    for (const { region, back, laid } of strokesLaid()) {
      expect(back.map(node => node.shows)).toEqual([before])
      // Each shows just the region: the coverage and the photograph alike.
      for (const node of [...back, ...laid]) {
        expect({ x: node.x, y: node.y, ...node.frame }).toMatchObject({
          x: region.x,
          y: region.y,
          width: region.width,
          height: region.height,
        })
      }
    }
  })

  it('holds a coverage only for the tiles it reached, never one the size of the surface', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const textures = texturesFromHere()

    engine.strokeAlong(
      [
        { x: 100, y: 100 },
        { x: 600, y: 100 },
      ],
      'brush',
      HALF,
    )

    // Two tiles crossed: their coverage and the undo's photographs of them, a tile each — and the
    // brush's tip, a few pixels across.
    expect(textures.every(({ width, height }) => width <= 512 && height <= 512)).toBe(true)
    expect(textures.filter(({ width }) => width === 512).length).toBeGreaterThanOrEqual(4)
    expect(new Set(dabsPiled().map(pass => pass.into)).size).toBe(2)
  })

  it('keeps its coverage spare at the release, the undo’s photographs kept', async () => {
    const { host } = await hardBrush()
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    const piled = new Set(dabsPiled().map(pass => pass.into))
    const photographs = photographsOf()
    expect(piled.size).toBeGreaterThan(0)
    const kept = [...piled, ...photographs].map(id => textures.find(texture => texture.id === id))
    expect(kept.some(texture => texture?.destroyed !== false)).toBe(false)
  })

  // A coverage built and destroyed with every stroke was a GPU allocation per tile per stroke.
  it('takes its coverage from the spares: the next stroke over the same tile builds none', async () => {
    const { host } = await hardBrush()
    strokeBy(host, [100, 100], [140, 100])
    const first = new Set(dabsPiled().map(pass => pass.into))
    texturesFromHere()

    strokeBy(host, [100, 200], [140, 200])

    expect(new Set(dabsPiled().map(pass => pass.into))).toEqual(first)
  })

  // Pixi's pool keeps every texture handed back to it, for good: a stroke's coverage was held until
  // the tab closed. Sixteen tiles spare are what a stroke across the whole of the largest picture
  // reaches; past them, the others go (`textureSpares.test.ts`).
  it('keeps spare every tile of a stroke across the whole of the largest picture', async () => {
    const { engine } = await mounted({ ...DEFAULT_CANVAS, width: 2048, height: 2048 }, 'move')
    const textures = texturesFromHere()
    // Four rows of four tiles, and the turns between them.
    const zigzag = [
      { x: 10, y: 100 },
      { x: 2040, y: 100 },
      { x: 2040, y: 600 },
      { x: 10, y: 600 },
      { x: 10, y: 1100 },
      { x: 2040, y: 1100 },
      { x: 2040, y: 1600 },
      { x: 10, y: 1600 },
    ]

    engine.strokeAlong(zigzag, 'brush', HALF)

    const piled = new Set(dabsPiled().map(pass => pass.into))
    const coverage = textures.filter(texture => piled.has(texture.id))
    expect(coverage).toHaveLength(16)
    expect(coverage.filter(texture => !texture.destroyed)).toHaveLength(16)

    texturesFromHere()
    engine.strokeAlong(LINE, 'brush', HALF)
    // Its one tile, taken from the sixteen.
    const [again] = dabsPiled().map(pass => pass.into)
    expect(coverage.some(texture => texture.id === again && !texture.destroyed)).toBe(true)
  })

  // A pass laid the whole box its dabs reached: one move from corner to corner of 2048² reached
  // the sixteen tiles of its box, where its dabs come near ten of them.
  it('lays a long diagonal move over the tiles its dabs reach alone, in one pass', async () => {
    const { engine, host } = await mounted(
      { ...DEFAULT_CANVAS, width: 2048, height: 2048 },
      'brush',
    )
    engine.setBrush(HALF)
    texturesFromHere()

    // By hand — one move is one pass, where a call lays its dabs a few hundred a pass — and clear
    // of the rulers.
    press(host, 40, 40)
    drag(host, 2000, 2000)
    release(2000, 2000)

    // A coverage for each tile the line runs through or grazes at a corner, never the far corners
    // of its box: each piled once by the move, every dab of it at once.
    const piled = dabsPiled()
    const tiles = new Set(piled.map(pass => pass.into))
    expect(tiles.size).toBeLessThan(16)
    expect(piled).toHaveLength(1 + tiles.size)
    // The press, then the move: one pass, laying back each tile's part its dabs cover.
    const [, move] = strokesLaid()
    expect(strokesLaid()).toHaveLength(2)
    expect(move?.back).toHaveLength(tiles.size)
    for (const part of move?.back ?? []) {
      const column = Math.floor(part.x / 512)
      const row = Math.floor(part.y / 512)
      expect(Math.abs(column - row)).toBeLessThanOrEqual(1)
    }
    // The same dabs as one pass laid, a step apart from end to end.
    const laid = new Set(dabsAt().map(({ x, y }) => `${x} ${y}`))
    expect(laid.size).toBe(
      dabsAlong(
        [
          { x: 40, y: 40 },
          { x: 2000, y: 2000 },
        ],
        HALF.size,
      ),
    )
  })

  // Each point of a stroke by call drew the whole stage again: a thousand points, a thousand
  // frames for one stroke nobody watches being laid.
  it('draws the screen once for a stroke by call, and once a move by hand', async () => {
    const { engine, host } = await hardBrush()
    const zigzag = [
      { x: 100, y: 100 },
      { x: 140, y: 100 },
      { x: 140, y: 140 },
      { x: 100, y: 140 },
    ]
    canvasGpu().screen = []

    engine.strokeAlong(zigzag, 'brush', HALF)
    const byCall = canvasGpu().screen.filter(drawn => drawn === 'frame').length
    canvasGpu().screen = []
    press(host, 100, 200)
    drag(host, 140, 200)
    drag(host, 140.5, 200)
    drag(host, 180, 200)
    const byHand = canvasGpu().screen.filter(drawn => drawn === 'frame').length

    expect(byCall).toBe(1)
    // The press and the two moves that laid a dab: half a pixel lays none, and draws nothing.
    expect(byHand).toBe(3)
    release(180, 200)
  })

  // Rebuilt under a stroke, the surfaces were laid again from photographs of the old ones: the
  // turned picture got the old tiles back, in the wrong place, and the undo recorded them.
  it('stops a stroke whose surfaces are rebuilt under it, recording nothing', async () => {
    const { engine, host, patches } = await hardBrush()
    engine.setBrush(HALF)
    press(host, 100, 100)
    drag(host, 140, 100)

    engine.turnQuarter(true)
    texturesFromHere()
    drag(host, 180, 100)
    release(180, 100)

    expect(dabsPiled()).toEqual([])
    expect(patches).toEqual([])
    strokeBy(host, [100, 200], [140, 200])
    expect(dabsPiled().length).toBeGreaterThan(0)
    expect(patches).toHaveLength(1)
  })

  // Laid a segment at a time, a call of thousands of points took two passes a point.
  it('lays a stroke by call a few hundred dabs a pass, as the segments would have', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const points = Array.from({ length: 600 }, (_, at) => ({ x: 100 + at, y: 100 + (at % 2) }))
    texturesFromHere()

    engine.strokeAlong(points, 'brush', HALF)

    const counted = dabsAlong(points, HALF.size)
    // The first dab alone, then the rest 256 a pass.
    expect(strokesLaid()).toHaveLength(1 + Math.ceil((counted - 1) / 256))
    expect(new Set(dabsAt().map(({ x, y }) => `${x} ${y}`)).size).toBe(counted)
  })

  // A slow drag is many short moves: one dab per move laid a dab every pixel of it.
  it('lays its dabs a step apart however slowly the hand moves', async () => {
    const { engine, host } = await hardBrush()
    engine.setBrush(HALF)

    texturesFromHere()
    press(host, 100, 100)
    for (let x = 101; x <= 140; x += 1) drag(host, x, 100)
    release(140, 100)
    const slow = dabsAt()

    texturesFromHere()
    strokeBy(host, [100, 200], [140, 200])
    const fast = dabsAt()

    // 8 across, a quarter of it apart: the press, then every 2 pixels to 140.
    const expected = Array.from({ length: 21 }, (_, at) => 100 + 2 * at)
    expect(slow.map(({ x }) => x)).toEqual(expected)
    expect(fast.map(({ x }) => x)).toEqual(expected)
  })

  it('lays the same dabs by call through a pixel a point as through the two ends', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const slow = Array.from({ length: 41 }, (_, at) => ({ x: 100 + at, y: 100 }))

    texturesFromHere()
    engine.strokeAlong(slow, 'brush', HALF)
    const throughEvery = dabsAt()
    texturesFromHere()
    engine.strokeAlong(LINE, 'brush', HALF)

    expect(throughEvery).toEqual(dabsAt())
  })

  // The 50 000-dab guard of a stroke by call counts in closed form: what it lets through must be
  // what the stroke lays, move after move, short moves and repeated points included.
  it('lays by call as many dabs as were counted before it', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const zigzag = [
      { x: 100, y: 100 },
      { x: 137.3, y: 111.9 },
      { x: 138, y: 112.4 },
      { x: 105.5, y: 180.25 },
      { x: 105.5, y: 180.25 },
      { x: 510.7, y: 103.1 },
      { x: 100.3, y: 499.99 },
    ]
    texturesFromHere()

    engine.strokeAlong(zigzag, 'brush', HALF)

    const laid = new Set(dabsAt().map(({ x, y }) => `${x} ${y}`))
    expect(laid.size).toBe(dabsAlong(zigzag, HALF.size))
  })

  // A second pointer pressing mid-stroke opened another over it, and the first's step was lost.
  it('opens no second stroke while one is under way', async () => {
    const { host, patches } = await hardBrush()
    texturesFromHere()

    press(host, 100, 100)
    press(host, 300, 300)
    drag(host, 140, 100)
    release(140, 100)

    // Every dab on the first stroke's line, laid as one step: the second press laid none.
    expect(dabsAt().length).toBeGreaterThan(1)
    expect(dabsAt().every(({ y }) => y === 100)).toBe(true)
    expect(patches).toHaveLength(1)
  })

  it('follows a change of opacity from the next dab on', async () => {
    const { engine, host } = await hardBrush()
    engine.setBrush(HALF)
    texturesFromHere()

    press(host, 100, 100)
    engine.setBrush({ ...HALF, opacity: 1 })
    drag(host, 140, 100)
    release(140, 100)

    expect(dabAlphas()).toEqual([0.5, 1])
  })

  it('erases with its coverage, and lays a mask in the brush’s grey', async () => {
    const masked = stacked([
      { ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } },
    ])
    const { engine } = await mounted(masked, 'move')

    texturesFromHere()
    engine.strokeAlong(LINE, 'eraser', HALF)
    const erased = strokesLaid(0).flatMap(({ laid }) => laid.map(node => node.blendMode))
    engine.setPaintTarget('mask')
    texturesFromHere()
    engine.strokeAlong(LINE, 'brush', { ...HALF, size: 8 })
    // The mask is the second texture the engine built.
    const greys = strokesLaid(1).flatMap(({ laid }) => laid.map(node => node.tint))

    expect(new Set(erased)).toEqual(new Set(['erase']))
    expect(new Set(greys)).toEqual(new Set([greyOf(0xff0000)]))
  })

  it('cuts its dabs to the selection as they pile up, and lays them uncut', async () => {
    const { engine, host } = await hardBrush()
    engine.setSelection({ kind: 'rect', rect: { x: 0, y: 0, width: 110, height: 110 } })
    texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    const piled = new Set(
      canvasGpu()
        .passes.filter(pass => pass.target !== 0 && pass.children[0]?.mask)
        .map(pass => pass.target),
    )
    expect(piled.size).toBe(1)
    // The pass laying the pile carries no stencil: what lies outside the cut is the press's.
    const writes = canvasGpu().passes.filter(pass => pass.target === 0)
    expect(writes.length).toBe(strokesLaid().length)
    expect(writes.every(pass => pass.container.mask === null)).toBe(true)
  })

  // A recording that cannot open opens no stroke: none is left behind to clone or blur the next
  // one instead of painting it.
  it('opens no stroke when its recording would not open, and paints the next as its own tool', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const begin = vi.spyOn(PixelPatches.prototype, 'begin').mockImplementationOnce(() => {
      throw new Error('lost')
    })
    onTestFinished(() => begin.mockRestore())

    expect(() => engine.cloneAlong(LINE, { x: 300, y: 300 }, HALF)).toThrow('lost')
    texturesFromHere()
    expect(engine.strokeAlong(LINE, 'brush', HALF)).toBeNull()

    // Nothing read from elsewhere: the brush lays its own ink.
    expect(regionsRead(0)).toEqual([])
    expect(strokesLaid().flatMap(({ laid }) => laid.map(node => node.tint))).toEqual([
      0xff0000, 0xff0000,
    ])
  })
})

describe('a soft stroke', () => {
  /** The passes that drew a soft dab's tip: its disc, softened, into a texture of its own. */
  const tipsDrawn = () =>
    canvasGpu().passes.filter(pass => pass.drawn[0]?.node.filters.length === 2 && pass.clear)

  it('softens its dab once, then stamps it at every dab at the opacity, in `max`', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'brush')
    engine.setBrush({ ...DEFAULT_BRUSH, size: 40, hardness: 0, opacity: 0.25 })
    texturesFromHere()

    press(host, 100, 100)
    drag(host, 140, 100)
    drag(host, 180, 100)
    release(180, 100)

    expect(tipsDrawn()).toHaveLength(1)
    const [tip] = tipsDrawn()
    const stamped = canvasGpu()
      .sprites.filter(sprite => sprite.blendMode === 'max')
      // `as`: the double's sprites keep the texture they draw, which carries its id.
      .map(sprite => ({ alpha: sprite.alpha, shows: (sprite.texture as { id?: number }).id }))
    expect(stamped.length).toBeGreaterThan(0)
    expect(new Set(stamped.map(dab => JSON.stringify(dab)))).toEqual(
      new Set([JSON.stringify({ alpha: 0.25, shows: tip?.target })]),
    )
  })

  it('keeps its tip for the next stroke of the same brush, and draws one afresh for another', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'brush')
    engine.setBrush({ ...DEFAULT_BRUSH, size: 40, hardness: 0 })
    strokeBy(host, [100, 100], [140, 100])

    texturesFromHere()
    strokeBy(host, [100, 200], [140, 200])
    const kept = tipsDrawn().length
    engine.setBrush({ ...DEFAULT_BRUSH, size: 60, hardness: 0 })
    strokeBy(host, [100, 300], [140, 300])

    expect(kept).toBe(0)
    expect(tipsDrawn()).toHaveLength(1)
  })

  // A soft 512 on a layer shown at a quarter is a tip of some 24 MiB, kept for good.
  it('lets go of a tip larger than a tile once its stroke ends, and keeps a small one', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'brush')
    engine.setBrush({ ...DEFAULT_BRUSH, size: 512, hardness: 0 })
    const large = texturesFromHere()
    strokeBy(host, [400, 400], [440, 400])
    const largeTip = large.find(texture => texture.id === tipsDrawn()[0]?.target)

    engine.setBrush({ ...DEFAULT_BRUSH, size: 40, hardness: 0 })
    const small = texturesFromHere()
    strokeBy(host, [400, 400], [440, 400])
    const smallTip = small.find(texture => texture.id === tipsDrawn()[0]?.target)

    expect(largeTip?.width).toBeGreaterThan(512)
    expect(largeTip?.destroyed).toBe(true)
    expect(smallTip?.destroyed).toBe(false)
  })

  // A call names its own brush: the hand's tip stays for the hand's next stroke, beside the call's.
  it('keeps the two tips drawn last, the hand’s through a call’s, and lets the older go', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'brush')
    engine.setBrush({ ...DEFAULT_BRUSH, size: 40, hardness: 0 })
    const handPhase = texturesFromHere()
    strokeBy(host, [100, 100], [140, 100])
    const handTip = handPhase.find(texture => texture.id === tipsDrawn()[0]?.target)

    const callPhase = texturesFromHere()
    engine.strokeAlong(LINE, 'brush', { ...DEFAULT_BRUSH, size: 60, hardness: 0 })
    const calledTip = callPhase.find(texture => texture.id === tipsDrawn()[0]?.target)
    texturesFromHere()
    strokeBy(host, [100, 300], [140, 300])
    const drawnAgain = tipsDrawn().length
    texturesFromHere()
    engine.strokeAlong(LINE, 'brush', { ...DEFAULT_BRUSH, size: 80, hardness: 0 })

    expect(drawnAgain).toBe(0)
    // The hand's was used since the first call's: that one goes for the third.
    expect(calledTip?.destroyed).toBe(true)
    expect(handTip?.destroyed).toBe(false)
  })
})
