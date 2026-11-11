// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// First: it doubles Pixi before the undo store below pulls it in.
import {
  alphaLocked,
  blendsWritten,
  canvasGpu,
  mounted,
  press,
  regionsRead,
  release,
  reworkedIn,
  sourceFrom,
  stacked,
  strokeBy,
  strokesLaid,
  texturesFromHere,
  tilesRecorded,
  writesOf,
  type Placed,
  boundAt,
} from './canvasEngineTest-fixtures'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { layerFixture } from './canvas-fixtures'
import { IDENTITY, type Rect } from './canvasState'
import type { CanvasTool } from './canvasTool'
import type { RetouchEffect } from './retouch'
import { PixelPatches } from './PixelPatches'
import { KEEPING_ALPHA, REPLACING } from './strokeBlends'

/**
 * Photoshop's « Lock transparent pixels » against the Pixi double: every write on a locked layer
 * keeps the alpha each pixel had, in the write itself, nothing read back before or after — laid
 * atop, its colour at that alpha, or, for the blur and the sharpen, worked out so by their last
 * pass and laid in place. What is drawn where, and what the undo records, never what lands on a
 * GPU.
 */

/** The last pass a blur or a sharpen drew through, as the double builds one. */
type LastPass = {
  blendMode: string
  resources: {
    uTip: unknown
    uOld?: unknown
    weighUniforms: { uniforms: { uStraight: number; uWeight: number } }
  }
}

/** The last of the passes `node` is drawn through. */
const lastPassOf = (node: Placed | undefined) =>
  // `as`: the double's filters are the plain objects `Filter.from` built, holding what was written.
  node?.filters.at(-1) as LastPass | undefined

/**
 * Whether every write on the surface came after the undo had photographed what it covers: each
 * write is preceded, since the one before, by a touch of tiles the undo then held.
 */
function photographedFirst(touched: { rect: Rect; at: number }[]): boolean {
  const tiles = tilesRecorded()
  const inside = (x: number, y: number) =>
    tiles.some(
      tile => x >= tile.x && x < tile.x + tile.width && y >= tile.y && y < tile.y + tile.height,
    )
  const covered = ({ x, y, width, height }: Rect) =>
    inside(x, y) && inside(x + width - 1, y + height - 1)
  const writes = canvasGpu()
    .passes.map((pass, at) => (pass.target === 0 ? at : -1))
    .filter(at => at >= 0)
  return writes.every((at, index) => {
    const since = writes[index - 1] ?? -1
    const before = touched.filter(touch => touch.at > since && touch.at <= at)
    return before.length > 0 && before.every(touch => covered(touch.rect))
  })
}

/** Every region the undo was asked to photograph, and how many passes had been drawn by then. */
function touchesFromHere(): { rect: Rect; at: number }[] {
  const touched: { rect: Rect; at: number }[] = []
  const touch = PixelPatches.prototype.touch
  const spy = vi.spyOn(PixelPatches.prototype, 'touch').mockImplementation(function (
    this: PixelPatches,
    rect,
  ) {
    touched.push({ rect, at: canvasGpu().passes.length })
    touch.call(this, rect)
  })
  onTestFinished(() => spy.mockRestore())
  return touched
}

/**
 * Each tool's gesture by hand on a locked layer, how often it reads the surface into a texture of
 * its own, and the blend it writes in: atop, or in place for the blur and the sharpen, whose last
 * pass keeps the alpha itself.
 */
const BY_HAND: [CanvasTool, (host: HTMLElement) => void, number, string][] = [
  ['brush', host => strokeBy(host, [100, 100], [140, 100]), 0, KEEPING_ALPHA],
  ['pencil', host => strokeBy(host, [100, 100], [140, 100]), 0, KEEPING_ALPHA],
  ['eraser', host => strokeBy(host, [100, 100], [140, 100]), 0, KEEPING_ALPHA],
  ['fill', host => strokeBy(host, [100, 100], [100, 100]), 0, KEEPING_ALPHA],
  ['gradient', host => strokeBy(host, [100, 100], [300, 100]), 0, KEEPING_ALPHA],
  [
    'clone',
    host => {
      sourceFrom(host)
      strokeBy(host, [100, 100], [140, 100])
    },
    // Its source, at the press and along the move.
    2,
    KEEPING_ALPHA,
  ],
  // Its ring and its source under each dab — the press's, one every 6 pixels to 140, and the first
  // healed again as the stroke ends — laid in place by its pass, which keeps the alpha as the
  // blur's does.
  [
    'heal',
    host => {
      sourceFrom(host)
      strokeBy(host, [100, 100], [140, 100])
    },
    16,
    REPLACING,
  ],
  // Its ring and its patch under each dab, read by its own pass from the surface itself: nothing
  // read through a copy.
  ['spotHeal', host => strokeBy(host, [100, 100], [140, 100]), 0, REPLACING],
  // What lies under each dab: the press's, and one every 6 pixels to 140. The sharpen shows the
  // surface itself, and reads nothing into a texture.
  ['blur', host => strokeBy(host, [100, 100], [140, 100]), 7, REPLACING],
  ['sharpen', host => strokeBy(host, [100, 100], [140, 100]), 0, REPLACING],
]

describe('a layer whose transparency is locked', () => {
  it.each(BY_HAND)(
    'lays every write of the %s keeping each pixel’s alpha, in the write itself',
    async (tool, gesture, reads, blend) => {
      const { host, patches } = await mounted(alphaLocked(), tool)
      texturesFromHere()
      const touched = touchesFromHere()

      gesture(host)

      const blends = blendsWritten()
      expect(blends.length).toBeGreaterThan(0)
      expect(new Set(blends)).toEqual(new Set([blend]))
      // Nothing read back to put an alpha back: only what the tool itself reads.
      expect(regionsRead(0)).toHaveLength(reads)
      expect(photographedFirst(touched)).toBe(true)
      expect(patches).toHaveLength(1)
    },
  )

  it('lays every write laid by call keeping each pixel’s alpha', async () => {
    const { engine } = await mounted(alphaLocked(), 'move')
    const line = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ]
    const ink = { from: 0xff0000, to: 0x0000ff, opacity: 1 }
    const calls: [() => unknown, string][] = [
      [() => engine.strokeAlong(line, 'brush', DEFAULT_BRUSH), KEEPING_ALPHA],
      [() => engine.strokeAlong(line, 'eraser', DEFAULT_BRUSH), KEEPING_ALPHA],
      [() => engine.fillLayer(null, 0xff0000), KEEPING_ALPHA],
      [() => engine.gradientLayer(null, { from: line[0], to: line[1] }, ink), KEEPING_ALPHA],
      [() => engine.cloneAlong(line, { x: 300, y: 300 }, DEFAULT_BRUSH), KEEPING_ALPHA],
      [() => engine.healAlong(line, { x: 300, y: 300 }, DEFAULT_BRUSH), REPLACING],
      [() => engine.spotHealAlong(line, DEFAULT_BRUSH), REPLACING],
      [() => engine.retouchAlong(line, 'blur', DEFAULT_BRUSH, 1), REPLACING],
      [() => engine.retouchAlong(line, 'sharpen', DEFAULT_BRUSH, 1), REPLACING],
    ]

    for (const [call, blend] of calls) {
      texturesFromHere()
      expect(call()).toBeNull()
      expect(new Set(blendsWritten())).toEqual(new Set([blend]))
    }
  })

  // The heal's pass keeps the alpha itself, as the blur's last pass does: the straight colour at
  // each pixel's own alpha, at full strength.
  it('heals the colour alone, in place, each pixel keeping its alpha', async () => {
    const { engine } = await mounted(alphaLocked(), 'move')
    texturesFromHere()

    engine.spotHealAlong([{ x: 100, y: 100 }], DEFAULT_BRUSH)

    const [write] = writesOf()
    if (!write) throw new Error('no write')
    const healed = reworkedIn(write)
    expect(write.children).toEqual([healed])
    const last = lastPassOf(healed)
    expect(last?.blendMode).toBe(REPLACING)
    expect(last?.resources.weighUniforms.uniforms).toMatchObject({ uStraight: 1, uWeight: 1 })
  })

  // Erased then added back, a pixel's alpha dropped for a moment, and its colour with it on 8 bits.
  it.each<RetouchEffect>(['blur', 'sharpen'])(
    'erases nothing under the %s: it lays the straight colour at the old alpha, in place',
    async tool => {
      const { engine } = await mounted(alphaLocked(), 'move')
      texturesFromHere()

      engine.retouchAlong([{ x: 100, y: 100 }], tool, DEFAULT_BRUSH, 0.5)

      const writes = writesOf()
      expect(writes).toHaveLength(1)
      const [write] = writes
      if (!write) throw new Error('no write')
      const reworked = reworkedIn(write)
      // The reworked sprite alone: no eraser before it.
      expect(write.children).toEqual([reworked])
      const last = lastPassOf(reworked)
      expect(last?.blendMode).toBe(REPLACING)
      expect(last?.resources.weighUniforms.uniforms).toMatchObject({ uStraight: 1, uWeight: 0.5 })
    },
  )

  // Erased by the tip, then the reworked colour added, a pixel was rounded to 8 bits twice.
  it('lays an unlocked layer’s blur in place, mixed with what it read by the same tip', async () => {
    const { engine } = await mounted(stacked([layerFixture()]), 'move')
    const textures = texturesFromHere()

    engine.retouchAlong([{ x: 100, y: 100 }], 'blur', DEFAULT_BRUSH, 0.5)

    const passes = canvasGpu().passes
    const [write] = passes.filter(pass => pass.target === 0)
    if (!write) throw new Error('no write')
    const reworked = reworkedIn(write)
    expect(write.children).toEqual([reworked])
    const last = lastPassOf(reworked)
    expect(last?.blendMode).toBe(REPLACING)
    expect(last?.resources.weighUniforms.uniforms.uStraight).toBe(0)
    // The tip it weighs by is the one the stroke drew first; what it mixes with, what it read.
    const sourceOf = (id: number | undefined) => textures.find(texture => texture.id === id)?.source
    const [read] = regionsRead(0)
    expect(last && boundAt(last).uTip).toBe(sourceOf(passes[0]?.target))
    expect(last && boundAt(last).uOld).toBe(sourceOf(read?.into))
  })

  // The lock used to read the region before the write and after it, into textures as large.
  it('builds nothing as large as the surface to keep the alpha with', async () => {
    const { engine } = await mounted(alphaLocked(), 'move')
    const textures = texturesFromHere()

    engine.fillLayer(null, 0xff0000)

    // The undo's tiles alone, before and after: four of them for the whole of 1024².
    expect(textures).toHaveLength(8)
    expect(textures.every(({ width, height }) => width <= 512 && height <= 512)).toBe(true)
  })

  // A box ending half a pixel past a tile's edge rewrites a pixel of the next tile: the undo must
  // have photographed that tile too.
  it('records every pixel it rewrites, a fraction past a tile’s edge included', async () => {
    const { engine } = await mounted(alphaLocked(), 'move')
    texturesFromHere()
    const touched = touchesFromHere()

    // 24 across, a pixel of rim, no softened edge: the dab's box ends at 512.5.
    engine.strokeAlong([{ x: 499.5, y: 100 }], 'pencil', DEFAULT_BRUSH)

    expect(strokesLaid().map(({ region }) => region)).toEqual([
      { x: 486, y: 87, width: 27, height: 26 },
    ])
    expect(photographedFirst(touched)).toBe(true)
  })

  it('lays the stroke in the layer’s own pixels when it is scaled', async () => {
    const { host } = await mounted(alphaLocked({ ...IDENTITY, scaleX: 0.5, scaleY: 0.5 }), 'brush')
    texturesFromHere()

    // On the layer, halved about its centre: document 500 is its pixel 488.
    press(host, 500, 500)
    release(500, 500)

    // 26 document pixels are 52 of its own, and its softened edge — 1.2 document pixels of spread,
    // 2.4 of its own — 5 of them on each side.
    expect(strokesLaid().map(({ region }) => region)).toEqual([
      { x: 457, y: 457, width: 62, height: 62 },
    ])
  })

  it('cuts a fill to the selection, laid atop all the same', async () => {
    const { engine } = await mounted(alphaLocked(), 'move')
    engine.setSelection({ kind: 'rect', rect: { x: 0, y: 0, width: 110, height: 110 } })
    texturesFromHere()

    engine.fillLayer(null, 0xff0000)

    const [write] = writesOf()
    const holder = write?.children[0]
    expect(holder?.mask).toBeTruthy()
    expect(holder?.children[1]?.blendMode).toBe(KEEPING_ALPHA)
  })

  it('closes a fill whose pass fails, its step recorded', async () => {
    const { engine, patches } = await mounted(alphaLocked(), 'move')
    canvasGpu().drawing = target => {
      if (target === 0) throw new Error('lost context')
    }

    expect(() => engine.fillLayer(null, 0xff0000)).toThrow('lost context')
    canvasGpu().drawing = null

    expect(patches).toHaveLength(1)
    // The next gesture opens a step of its own.
    expect(engine.fillLayer(null, 0x00ff00)).toBeNull()
    expect(patches).toHaveLength(2)
  })
})
