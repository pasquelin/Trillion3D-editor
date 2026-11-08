// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { DEFAULT_CANVAS, IDENTITY, pixelLayer } from './canvasState'
import {
  canvasGpu,
  dabBy,
  drag,
  mounted,
  nextFrame,
  overlayRecorder,
  padlocked,
  press,
  readsAndWrites,
  regionsRead,
  release,
  sampleShown,
  stacked,
  strokeBy,
  texturesFromHere,
  type Placed,
} from './canvasEngineTest-fixtures'

/**
 * The clone stamp against the Pixi double: where it reads from, what it lays, what it frees and
 * where it is refused — never what lands on a real GPU.
 */

/** A press with ⌥ held: what sets the clone stamp's source. */
function altPress(host: HTMLElement, x: number, y: number): void {
  host.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, altKey: true }))
}

/** The texture the dabs are masked by: their soft disc. */
const discShown = () =>
  // The double's mask is a sprite of its own, which keeps what it shows.
  (sampleShown()?.mask as Placed | undefined)?.texture as { width: number; height: number }

/**
 * How far from where it lays the last dab read: the region it read, less where the sprite laying
 * it stands — the offset, as the document sees it on a layer drawn 1:1.
 */
function offsetRead(surface = 0): { x: number; y: number } {
  const read = regionsRead(surface).at(-1)
  const placed = sampleShown()?.matrix
  if (!read || !placed) throw new Error('nothing read')
  return { x: read.x - placed.tx, y: read.y - placed.ty }
}

/** Whether every texture built from the last `texturesFromHere` is smaller than the surface. */
const noWholeCopy = (textures: readonly { width: number; height: number }[]) =>
  textures.every(texture => texture.width < 1024 && texture.height < 1024)

describe('the clone stamp', () => {
  it('takes its source from an ⌥-click, which paints nothing', async () => {
    const { host, patches, clonesUnset } = await mounted(DEFAULT_CANVAS, 'clone')
    const textures = texturesFromHere()

    altPress(host, 300, 200)
    release(300, 200)

    expect(patches).toEqual([])
    expect(canvasGpu().painted).toEqual([])
    expect(textures).toEqual([])
    expect(clonesUnset.count).toBe(0)
  })

  it('paints nothing without a source, and says to set one', async () => {
    const { host, patches, clonesUnset } = await mounted(DEFAULT_CANVAS, 'clone')
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    expect(patches).toEqual([])
    expect(textures).toEqual([])
    expect(clonesUnset.count).toBe(1)
  })

  it('lays what the source holds, moved by the source less the press, as one history entry', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    const textures = texturesFromHere()

    dabBy(host, 100, 100)

    // The dab's box — 24 across, a pixel of rim, 3 of softened edge — moved by the offset, and a
    // pixel of slack around it, read from the surface itself into a texture of that size.
    const [read] = regionsRead(0)
    expect(read).toMatchObject({ x: 283, y: 183 })
    expect(textures.find(texture => texture.id === read?.into)).toMatchObject({
      width: 34,
      height: 34,
    })
    expect(offsetRead()).toEqual({ x: 200, y: 100 })
    // Laid under the disc, at the dab's own box.
    expect(sampleShown()?.mask).toMatchObject({ matrix: { tx: 84, ty: 84 } })
    // Written on the base layer's surface, built first.
    expect(canvasGpu().painted).toContain(0)
    expect(patches).toHaveLength(1)
  })

  // Photoshop's clone stamp reads the layer as it is at each dab: what it has just laid, it can
  // clone again. A copy taken at the press would hand back the picture from before the stroke.
  it('reads its source afresh at each dab, after what the dabs before it wrote', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 100, 100)
    release(100, 100)
    const textures = texturesFromHere()

    press(host, 120, 100)
    drag(host, 160, 100)
    drag(host, 200, 100)
    release(200, 100)

    // Twenty pixels behind each pass: the second and third read what the first and second laid.
    expect(regionsRead(0).map(read => read.x)).toEqual([83, 88, 128])
    expect(readsAndWrites()).toEqual(['read', 'write', 'read', 'write', 'read', 'write'])
    expect(noWholeCopy(textures)).toBe(true)
  })

  it('keeps the offset of its first stroke for the next one, until the next ⌥-click', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    strokeBy(host, [100, 100], [140, 100])

    texturesFromHere()
    dabBy(host, 500, 500)
    const kept = offsetRead()

    altPress(host, 80, 90)
    release(80, 90)
    texturesFromHere()
    dabBy(host, 40, 60)
    const realigned = offsetRead()

    expect(kept).toEqual({ x: 200, y: 100 })
    expect(realigned).toEqual({ x: 40, y: 30 })
  })

  it('softens its disc as the brush does, as far as the brush’s own dab reaches', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)

    engine.setBrush({ ...DEFAULT_BRUSH, size: 40, hardness: 0 })
    texturesFromHere()
    dabBy(host, 100, 100)
    const soft = discShown()

    engine.setBrush({ ...DEFAULT_BRUSH, size: 40, hardness: 1 })
    texturesFromHere()
    dabBy(host, 100, 100)
    const hard = discShown()

    // The brush's own box (`CanvasEngine02`): 40 across and a pixel of rim, and the softener's
    // padding of 20 on each side when the edge is soft.
    expect(soft).toMatchObject({ width: 82, height: 82 })
    expect(hard).toMatchObject({ width: 42, height: 42 })
  })

  it('weighs its disc by the brush’s opacity, read on the mask’s alpha', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    engine.setBrush({ ...DEFAULT_BRUSH, opacity: 0.25 })
    texturesFromHere()
    canvasGpu().fills = []

    strokeBy(host, [100, 100], [140, 100])

    expect(canvasGpu().fills.length).toBeGreaterThan(0)
    expect(canvasGpu().fills.every(fill => (fill as { alpha: number }).alpha === 0.25)).toBe(true)
    expect(sampleShown()).toMatchObject({ alpha: 1, maskChannel: 'alpha' })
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
    altPress(host, 450, 450)
    release(450, 450)
    engine.setBrush({ ...DEFAULT_BRUSH, size: 40, hardness: 0 })
    texturesFromHere()

    dabBy(host, 500, 500)

    // 42 document pixels are 84 of a layer shown at half its size, and the softener's padding is
    // 20 of ITS pixels on each side, as a brush's dab there records: the edge is as fine as theirs.
    expect(discShown()).toMatchObject({ width: 124, height: 124 })
    expect(sampleShown()?.mask).toMatchObject({ matrix: { a: 0.5, d: 0.5 } })
    // 50 document pixels off are 100 of the layer's own: read that far along its axes, then laid
    // back by them — the sprite stands where the read lands, taken into the document (s / 2 + 256).
    const read = regionsRead(0).at(-1)
    const placed = sampleShown()?.matrix
    if (!read || !placed) throw new Error('nothing read')
    expect(placed).toMatchObject({ a: 0.5, d: 0.5 })
    expect({ x: read.x - 2 * (placed.tx - 256), y: read.y - 2 * (placed.ty - 256) }).toEqual({
      x: -100,
      y: -100,
    })
  })

  it('builds what its dabs lay once per stroke, not once per move', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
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
    expect(canvasGpu().sprites.filter(sprite => sprite.mask !== null)).toHaveLength(1)
  })

  it('keeps no copy of the surface: what it read into goes with the stroke', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])
    const read = regionsRead(0).map(pass => pass.into)

    expect(read.length).toBeGreaterThan(0)
    expect(noWholeCopy(textures)).toBe(true)
    expect(textures.filter(texture => read.includes(texture.id)).every(t => t.destroyed)).toBe(true)
    expect(discShown()).toMatchObject({ destroyed: true })
  })

  it('closes its stroke when another tool is armed mid-drag, and lays no more', async () => {
    const { engine, host, patches } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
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

  it('closes its stroke and frees what it read with when the window loses the hand', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    const textures = texturesFromHere()
    press(host, 100, 100)
    drag(host, 140, 100)

    window.dispatchEvent(new Event('blur'))
    const read = regionsRead(0).map(pass => pass.into)

    expect(patches).toHaveLength(1)
    expect(read.length).toBeGreaterThan(0)
    expect(textures.filter(texture => read.includes(texture.id)).every(t => t.destroyed)).toBe(true)
    expect(discShown()).toMatchObject({ destroyed: true })
  })

  it('stops at the selection’s edge', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    engine.setSelection({ kind: 'rect', rect: { x: 0, y: 0, width: 200, height: 200 } })
    altPress(host, 300, 200)
    release(300, 200)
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
    altPress(host, 300, 200)
    release(300, 200)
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
    altPress(host, 300, 200)
    release(300, 200)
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

    altPress(host, 300, 200)
    release(300, 200)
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

  it('frees what it read with once laid', async () => {
    const { engine } = await mounted(DEFAULT_CANVAS, 'move')
    const textures = texturesFromHere()

    engine.cloneAlong(LINE, { x: 150, y: 300 }, DEFAULT_BRUSH)
    const read = regionsRead(0).map(pass => pass.into)

    expect(read.length).toBeGreaterThan(0)
    expect(textures.filter(texture => read.includes(texture.id)).every(t => t.destroyed)).toBe(true)
  })

  it('leaves the hand’s source unset, and its tool armed', async () => {
    const { engine, host, clonesUnset, patches } = await mounted(DEFAULT_CANVAS, 'clone')

    engine.cloneAlong(LINE, { x: 150, y: 300 }, DEFAULT_BRUSH)
    strokeBy(host, [300, 300], [320, 300])

    expect(clonesUnset.count).toBe(1)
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
