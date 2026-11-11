// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { DEFAULT_CANVAS, IDENTITY, pixelLayer } from './canvasState'
import {
  canvasGpu,
  centreOf,
  dabBy,
  dabsPiled,
  drag,
  mounted,
  nextFrame,
  overlayRecorder,
  padlocked,
  photographsOf,
  piledInto,
  press,
  readsAndWrites,
  regionsRead,
  release,
  sourceFrom,
  stacked,
  strokeBy,
  strokesLaid,
  texturesFromHere,
} from './canvasEngineTest-fixtures'
import { CUT_TO_SOURCE, REPLACING } from './strokeBlends'

/**
 * The clone stamp against the Pixi double: where it reads from, what it lays, what it frees and
 * where it is refused — never what lands on a real GPU.
 */

/** The copy the last move laid over its press: where it lies, and the region it was laid over. */
function copyLast(surface = 0) {
  const last = strokesLaid(surface).at(-1)
  const [copy] = last?.laid ?? []
  if (!last || !copy) throw new Error('nothing laid')
  return { copy, region: last.region }
}

/**
 * How far from where it lays the last move read: the region it read, less where its copy lies —
 * the offset, as the document sees it on a layer drawn 1:1.
 */
function offsetRead(surface = 0): { x: number; y: number } {
  const read = regionsRead(surface).at(-1)
  const { copy } = copyLast(surface)
  if (!read) throw new Error('nothing read')
  return { x: read.x - copy.x, y: read.y - copy.y }
}

/** The box every pass laid over its press covers: a dab across two tiles lays a pass on each. */
function regionLaid(surface = 0) {
  const regions = strokesLaid(surface).map(({ region }) => region)
  const left = Math.min(...regions.map(({ x }) => x))
  const top = Math.min(...regions.map(({ y }) => y))
  const right = Math.max(...regions.map(({ x, width }) => x + width))
  const bottom = Math.max(...regions.map(({ y, height }) => y + height))
  return { x: left, y: top, width: right - left, height: bottom - top }
}

/** The passes laying what the clone stamp read into its copy: the footprint erased, the read added. */
const copiesTaken = () =>
  canvasGpu().passes.filter(pass => pass.drawn.map(node => node.blendMode).join() === 'erase,add')

/** The passes drawing a move's footprint: its dabs, through the one pass that makes them whole. */
const footprintsDrawn = () => canvasGpu().passes.filter(pass => pass.drawn[0]?.filters.length === 1)

/** Whether every texture built from the last `texturesFromHere` is smaller than the surface. */
const noWholeCopy = (textures: readonly { width: number; height: number }[]) =>
  textures.every(texture => texture.width < 1024 && texture.height < 1024)

describe('the clone stamp', () => {
  it('takes its source from an ⌥-click, which paints nothing', async () => {
    const { host, patches, pressesRefused } = await mounted(DEFAULT_CANVAS, 'clone')
    const textures = texturesFromHere()

    sourceFrom(host)

    expect(patches).toEqual([])
    expect(canvasGpu().painted).toEqual([])
    expect(textures).toEqual([])
    expect(pressesRefused).toEqual([])
  })

  it('paints nothing without a source, and says to set one', async () => {
    const { host, patches, pressesRefused } = await mounted(DEFAULT_CANVAS, 'clone')
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    expect(patches).toEqual([])
    expect(textures).toEqual([])
    expect(pressesRefused).toEqual(['sourceUnset'])
  })

  it('lays what the source holds, moved by the source less the press, as one history entry', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host)
    const textures = texturesFromHere()

    dabBy(host, 100, 100)

    // The dab's box — 24 across, a pixel of rim, 3 of softened edge — moved by the offset, read
    // from the surface itself into a texture of that size.
    const [read] = regionsRead(0)
    expect(read).toMatchObject({ x: 284, y: 184 })
    expect(textures.find(texture => texture.id === read?.into)).toMatchObject({
      width: 32,
      height: 32,
    })
    expect(offsetRead()).toEqual({ x: 200, y: 100 })
    // Laid over the press, at the dab's own box, on the base layer's surface, built first.
    expect(copyLast().region).toEqual({ x: 84, y: 84, width: 32, height: 32 })
    expect(patches).toHaveLength(1)
  })

  it('reads into its copy under its dabs, then lays the copy cut to its coverage over the press', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host)
    texturesFromHere()

    dabBy(host, 100, 100)

    const [read] = regionsRead(0)
    const into = canvasGpu().passes.filter(pass => pass.target === read?.into)
    const blends = into.map(pass => [
      pass.container.blendMode,
      ...pass.drawn.map(node => node.blendMode),
    ])
    // The source read in place of what was there — the press's photographs over it, none yet —
    // and cut to the dabs' footprint, in one pass; then the copy laid back, cut to the coverage —
    // each held, as Pixi lays the node it is handed in `normal`. Nothing cleared: the read lies
    // inside the surface.
    expect(blends).toEqual([
      ['normal', REPLACING, 'normal', CUT_TO_SOURCE],
      ['normal', REPLACING, CUT_TO_SOURCE],
    ])
    expect(into.some(pass => pass.clear)).toBe(false)
    const [footprint] = footprintsDrawn()
    const [taken] = copiesTaken()
    expect(into[0]?.drawn[1]?.inner).toHaveLength(0)
    expect(into[0]?.drawn[2]?.shows).toBe(footprint?.target)
    expect(taken?.drawn.map(node => node.shows)).toEqual([footprint?.target, read?.into])
    // The copy laid back is the copy's own tile; what the stroke lays shows it, cut, in `normal`.
    expect(into[1]?.drawn[0]?.shows).toBe(taken?.target)
    expect(copyLast().copy).toMatchObject({ shows: read?.into, blendMode: 'normal' })
  })

  // Read again over its whole coverage at each move, the copy took back what the stroke had just
  // laid there, and cloned it again: with an offset shorter than a move, the stroke smeared.
  it('keeps the colour each pixel was cloned with: a move reads under its own dabs alone', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    engine.setBrush({ ...DEFAULT_BRUSH, hardness: 1 })
    sourceFrom(host, 100, 100)
    texturesFromHere()

    press(host, 120, 100)
    drag(host, 160, 100)
    drag(host, 200, 100)
    release(200, 100)

    // One copy for the tile, read into move after move; each read laid where the move's dabs
    // made their footprint — whole, through its pass — and nowhere else.
    const taken = copiesTaken()
    expect(taken).toHaveLength(3)
    expect(new Set(taken.map(pass => pass.target)).size).toBe(1)
    const footprints = footprintsDrawn()
    expect(footprints).toHaveLength(3)
    const dabsOf = (pass: (typeof footprints)[number]) =>
      pass.drawn[0]?.inner[0]?.inner.map(sprite => centreOf(sprite).x)
    // The press's dab; then 126 to 156, and 162 to 198: the dabs of each move alone.
    expect(footprints.map(dabsOf)).toEqual([
      [120],
      [126, 132, 138, 144, 150, 156],
      [162, 168, 174, 180, 186, 192, 198],
    ])
  })

  // Read live, a stroke running over its own source cloned what it had just laid, and repeated it
  // every offset along the way. As GIMP's, it reads the picture as the stroke found it: the undo's
  // photographs of the tiles it wrote, laid over the read — no copy of the surface.
  it('reads its source as the press found it: a stroke over its own source does not repeat', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host, 100, 100)
    const textures = texturesFromHere()

    press(host, 120, 100)
    drag(host, 160, 100)
    drag(host, 200, 100)
    release(200, 100)

    // Twenty pixels behind each move's box: the second and third read where the first and second
    // laid. The press's box starts at 104; the move's dabs from 126, then from 162.
    const reads = regionsRead(0)
    expect(reads.map(read => read.x)).toEqual([84, 90, 126])
    expect(readsAndWrites()).toEqual(['read', 'write', 'read', 'write', 'read', 'write'])
    // The press found nothing written; then the tile the stroke wrote, as it was before, laid
    // where it lies against the read.
    const pressed = canvasGpu()
      .passes.filter(pass => pass.drawn.length === 3 && pass.drawn[2]?.blendMode === CUT_TO_SOURCE)
      .map(pass => pass.drawn[1]?.inner ?? [])
    expect(pressed.map(layer => layer.length)).toEqual([0, 1, 1])
    const [shown] = pressed[1] ?? []
    expect(photographsOf(0).has(shown?.shows ?? -1)).toBe(true)
    expect(pressed[2]?.[0]?.shows).toBe(shown?.shows)
    expect(pressed[2]?.[0]).toMatchObject({ x: -(reads[2]?.x ?? 0), y: -(reads[2]?.y ?? 0) })
    expect(noWholeCopy(textures)).toBe(true)
  })

  it('keeps the offset of its first stroke for the next one, until the next ⌥-click', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host)
    strokeBy(host, [100, 100], [140, 100])

    texturesFromHere()
    dabBy(host, 500, 500)
    const kept = offsetRead()

    sourceFrom(host, 80, 90)
    texturesFromHere()
    dabBy(host, 40, 60)
    const realigned = offsetRead()

    expect(kept).toEqual({ x: 200, y: 100 })
    expect(realigned).toEqual({ x: 40, y: 30 })
  })

  it('softens its disc as the brush does, as far as the brush’s own dab reaches', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host)

    engine.setBrush({ ...DEFAULT_BRUSH, size: 40, hardness: 0 })
    texturesFromHere()
    dabBy(host, 100, 100)
    const soft = copyLast().region

    engine.setBrush({ ...DEFAULT_BRUSH, size: 40, hardness: 1 })
    texturesFromHere()
    dabBy(host, 100, 100)
    const hard = copyLast().region

    // The brush's own box (`CanvasEngine02`): 40 across and a pixel of rim, and the softener's
    // reach of 16 on each side when the edge is soft.
    expect(soft).toMatchObject({ width: 74, height: 74 })
    expect(hard).toMatchObject({ width: 42, height: 42 })
  })

  // A copy laid at the opacity dab by dab darkened at every joint, as the brush did.
  it('piles its dabs at the brush’s opacity, and lays its copy once over the press', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host)
    engine.setBrush({ ...DEFAULT_BRUSH, hardness: 1, opacity: 0.25 })
    texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    expect(dabsPiled().map(({ alpha }) => alpha)).toEqual([0.25, 0.25])
    // The opacity is in the coverage the copy is cut to: the copy is laid whole.
    expect(strokesLaid().map(({ laid }) => laid.map(node => node.alpha))).toEqual([[1], [1]])
  })

  // The opacity is the brush's as it stands at each dab, the stroke's settings following the hand.
  it('follows a change of opacity mid-stroke, as the brush does', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host)
    engine.setBrush({ ...DEFAULT_BRUSH, hardness: 1, opacity: 0.25 })
    texturesFromHere()

    press(host, 100, 100)
    engine.setBrush({ ...DEFAULT_BRUSH, hardness: 1, opacity: 0.75 })
    drag(host, 140, 100)
    release(140, 100)

    expect(dabsPiled().map(({ alpha }) => alpha)).toEqual([0.25, 0.75])
  })

  it('draws its disc in the layer’s own pixels, softened there as the brush is', async () => {
    const halved = stacked([
      {
        ...pixelLayer('layer-1', 'Background'),
        transform: { ...IDENTITY, scaleX: 0.5, scaleY: 0.5 },
      },
    ])
    const { engine, host } = await mounted(halved, 'clone')
    // On the layer, which shows from 256 to 768 at half its size.
    sourceFrom(host, 450, 450)
    engine.setBrush({ ...DEFAULT_BRUSH, size: 40, hardness: 0 })
    texturesFromHere()

    dabBy(host, 500, 500)

    // 42 document pixels are 84 of a layer shown at half its size, and its feather — 10 document
    // pixels, 20 of its own — reaches 31 of them past on each side, as a brush's dab there records.
    expect(regionLaid()).toMatchObject({ width: 146, height: 146 })
    // 50 document pixels off are 100 of the layer's own: read that far along its axes.
    expect(offsetRead()).toEqual({ x: -100, y: -100 })
  })

  it('builds what its dabs lay once per stroke, not once per move', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host)
    texturesFromHere()

    press(host, 100, 100)
    // A longer move first: what it reads into and its disc are grown to it once, and the shorter
    // moves after fit in them.
    drag(host, 140, 100)
    const nodes = canvasGpu().containers.length
    const textures = canvasGpu().texturesCreated
    drag(host, 160, 100)
    drag(host, 180, 100)
    drag(host, 200, 100)
    const built = { nodes: canvasGpu().containers.length, textures: canvasGpu().texturesCreated }
    release(200, 100)

    // Before the release, which photographs the undo tiles.
    expect(built).toEqual({ nodes, textures })
  })

  // Built and destroyed with every stroke, what a stroke reads into cost a GPU allocation each.
  it('keeps no copy of the surface: what it reads into is kept for the next stroke', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host)
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])
    const kept = regionsRead(0).at(-1)?.into
    const piled = piledInto()
    texturesFromHere()
    strokeBy(host, [100, 200], [140, 200])

    expect(noWholeCopy(textures)).toBe(true)
    // What it read into last stays, and the next stroke reads into it again; its coverage is
    // kept spare.
    expect(textures.find(texture => texture.id === kept)?.destroyed).toBe(false)
    expect(new Set(regionsRead(0).map(pass => pass.into))).toEqual(new Set([kept]))
    expect(textures.filter(texture => piled.has(texture.id)).some(t => t.destroyed)).toBe(false)
    engine.dispose()
    expect(textures.find(texture => texture.id === kept)?.destroyed).toBe(true)
  })

  it('closes its stroke when another tool is armed mid-drag, and lays no more', async () => {
    const { engine, host, patches } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host)
    press(host, 100, 100)
    drag(host, 140, 100)

    engine.setTool('brush')
    const closed = [...patches]
    canvasGpu().painted = []
    drag(host, 180, 100)
    release(180, 100)

    // One entry for what the clone laid; the brush's ink never runs on in the same stroke.
    expect(closed).toHaveLength(1)
    expect(patches).toHaveLength(1)
    expect(canvasGpu().painted).toEqual([])
  })

  it('closes its stroke when the window loses the hand, its coverage kept spare', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'clone')
    sourceFrom(host)
    const textures = texturesFromHere()
    press(host, 100, 100)
    drag(host, 140, 100)

    window.dispatchEvent(new Event('blur'))
    const piled = piledInto()

    expect(patches).toHaveLength(1)
    expect(piled.size).toBeGreaterThan(0)
    expect(textures.filter(texture => piled.has(texture.id)).some(t => t.destroyed)).toBe(false)
    // Closed: the hand's next move lays nothing.
    canvasGpu().painted = []
    drag(host, 180, 100)
    expect(canvasGpu().painted).toEqual([])
  })

  it('stops at the selection’s edge', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    engine.setSelection({ kind: 'rect', rect: { x: 0, y: 0, width: 200, height: 200 } })
    sourceFrom(host)
    texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    const sprites = new Set<unknown>(canvasGpu().sprites)
    const stencilled = canvasGpu().containers.filter(
      container => container.mask !== null && !sprites.has(container),
    )
    expect(stencilled.length).toBeGreaterThan(0)
  })

  it('copies the mask’s greys when the mask is painted, and writes there', async () => {
    const masked = stacked([
      { ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } },
    ])
    const { engine, host } = await mounted(masked, 'clone')
    engine.setPaintTarget('mask')
    sourceFrom(host)
    texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    // The layer's texture is built first, its mask second: the reads are of the mask.
    expect(regionsRead(1).length).toBeGreaterThan(0)
    expect(regionsRead(0)).toEqual([])
    expect(canvasGpu().painted).toContain(1)
    expect(canvasGpu().painted).not.toContain(0)
  })

  it('lays nothing on a padlocked layer, by hand or by call', async () => {
    const { engine, host, patches } = await mounted(padlocked(), 'clone')
    sourceFrom(host)
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])
    const refusal = engine.cloneAlong([{ x: 10, y: 10 }], { x: 50, y: 50 }, DEFAULT_BRUSH)

    expect(refusal).toBe('paintLocked')
    expect(patches).toEqual([])
    expect(textures).toEqual([])
  })

  it('crosshairs its source, then the point it reads while the hand strokes', async () => {
    const { corners } = overlayRecorder()
    const { host } = await mounted(DEFAULT_CANVAS, 'clone')

    sourceFrom(host)
    await nextFrame()
    const atSource = [...corners]
    corners.length = 0
    press(host, 100, 100)
    drag(host, 140, 100)
    await nextFrame()
    const stroking = [...corners]
    release(140, 100)

    expect(atSource).toEqual(
      expect.arrayContaining([
        [294, 200],
        [306, 200],
        [300, 194],
        [300, 206],
      ]),
    )
    expect(stroking).toEqual(
      expect.arrayContaining([
        [334, 200],
        [346, 200],
        [340, 194],
        [340, 206],
      ]),
    )
  })
})

describe('a clone stroke laid by call', () => {
  const LINE = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
  ]

  it('lays at the first point what stands at the source, as one history entry', async () => {
    const { engine, patches } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()

    expect(engine.cloneAlong([{ x: 100, y: 100 }], { x: 150, y: 300 }, DEFAULT_BRUSH)).toBeNull()

    expect(offsetRead()).toEqual({ x: 50, y: 200 })
    expect(patches).toHaveLength(1)
  })

  // Read a fraction of a pixel off, the source is resampled at every move: where it overlaps what
  // the stroke has cloned, each generation blurs a little more.
  it('reads its source whole pixels away, the offset rounded', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    texturesFromHere()

    engine.cloneAlong([{ x: 100, y: 100 }], { x: 300.4, y: 200.6 }, DEFAULT_BRUSH)

    expect(offsetRead()).toEqual({ x: 200, y: 101 })
  })

  it('keeps its coverage spare once laid, and what it read into for the next stroke', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const textures = texturesFromHere()

    engine.cloneAlong(LINE, { x: 150, y: 300 }, DEFAULT_BRUSH)
    const kept = regionsRead(0).at(-1)?.into
    const piled = piledInto()

    expect(piled.size).toBeGreaterThan(0)
    expect(textures.filter(texture => piled.has(texture.id)).some(t => t.destroyed)).toBe(false)
    expect(textures.find(texture => texture.id === kept)?.destroyed).toBe(false)
  })

  it('leaves the hand’s source unset, and its tool armed', async () => {
    const { engine, host, pressesRefused, patches } = await mounted(DEFAULT_CANVAS, 'clone')

    engine.cloneAlong(LINE, { x: 150, y: 300 }, DEFAULT_BRUSH)
    strokeBy(host, [300, 300], [320, 300])

    expect(pressesRefused).toEqual(['sourceUnset'])
    expect(patches).toHaveLength(1)
  })

  it('writes on the layer it names, not the armed one', async () => {
    const state = stacked([pixelLayer('below', 'Below'), pixelLayer('above', 'Above')])
    const { engine } = await mounted({ ...state, activeLayerId: 'above' }, 'move')
    canvasGpu().painted = []

    engine.cloneAlong(LINE, { x: 150, y: 300 }, DEFAULT_BRUSH, 'below')

    // `below` is built first: texture 0.
    expect(canvasGpu().painted).toContain(0)
    expect(canvasGpu().painted).not.toContain(1)
  })

  it('says a stroke is under way in its tab', async () => {
    const { engine, host } = await mounted()
    press(host, 300, 300)

    expect(engine.cloneAlong(LINE, { x: 0, y: 0 }, DEFAULT_BRUSH)).toBe('paintBusy')
  })
})
