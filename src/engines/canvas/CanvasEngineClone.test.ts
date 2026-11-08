// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { DEFAULT_CANVAS, IDENTITY, pixelLayer } from './canvasState'
import {
  canvasGpu,
  copyRead,
  drag,
  drawsTexture,
  mounted,
  nextFrame,
  overlayRecorder,
  padlocked,
  press,
  release,
  stacked,
  strokeBy,
  texturesFromHere,
  type Placed,
} from './canvasEngineTest-fixtures'

/**
 * The clone stamp against the Pixi double: where it reads from, what it lays, what it keeps
 * between strokes and where it is refused — never what lands on a real GPU.
 */

/** A press with ⌥ held: what sets the clone stamp's source. */
function altPress(host: HTMLElement, x: number, y: number): void {
  host.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, altKey: true }))
}

/** A press let go where it landed: one dab. */
function dabBy(host: HTMLElement, x: number, y: number): void {
  press(host, x, y)
  release(x, y)
}

/** The texture the dabs are masked by: their soft disc. */
const discShown = () => {
  const masked = canvasGpu().sprites.find(sprite => sprite.mask !== null)
  // The double's mask is a sprite of its own, which keeps what it shows.
  return (masked?.mask as Placed | undefined)?.texture as { width: number; height: number }
}

/** The sprites drawing `texture` — the dabs of a clone stroke, for its copy. */
const spritesOf = (texture: unknown) =>
  canvasGpu().sprites.filter(sprite => sprite.texture === texture)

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

  it('lays a COPY of the surface, moved by the source less the press, as one history entry', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    const textures = texturesFromHere()

    press(host, 100, 100)
    drag(host, 140, 100)
    const [copy] = textures
    const held = copy?.destroyed
    release(140, 100)

    // The copy, at the surface's size, poured before any dab: the surface is never read live.
    expect(copy).toMatchObject({ width: 1024, height: 1024 })
    expect(canvasGpu().painted[0]).toBe(copy?.id)
    // Written on the base layer's surface, built first.
    expect(canvasGpu().painted).toContain(0)
    const dabs = spritesOf(copy)
    expect(dabs.length).toBeGreaterThan(0)
    for (const dab of dabs) {
      expect(dab.matrix).toEqual({ a: 1, b: 0, c: 0, d: 1, tx: -200, ty: -100 })
      expect(dab.mask).not.toBeNull()
    }
    expect(patches).toHaveLength(1)
    expect(held).toBe(false)
    // Kept for the next stroke: see the case on reusing it.
    expect(copy?.destroyed).toBe(false)
  })

  it('keeps the offset of its first stroke for the next one, until the next ⌥-click', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    strokeBy(host, [100, 100], [140, 100])

    texturesFromHere()
    strokeBy(host, [500, 500], [520, 500])
    const kept = spritesOf(copyRead())[0]?.matrix

    altPress(host, 80, 90)
    release(80, 90)
    texturesFromHere()
    strokeBy(host, [40, 60], [60, 60])
    const realigned = spritesOf(copyRead())[0]?.matrix

    expect(kept).toMatchObject({ tx: -200, ty: -100 })
    expect(realigned).toMatchObject({ tx: -40, ty: -30 })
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

  it('draws its disc in the layer’s own pixels, softened there as the brush is', async () => {
    const halved = stacked([
      {
        ...pixelLayer('layer-1', 'Background'),
        transform: { ...IDENTITY, scaleX: 0.5, scaleY: 0.5 },
      },
    ])
    const { engine, host } = await mounted(halved, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    engine.setBrush({ ...DEFAULT_BRUSH, size: 40, hardness: 0 })
    texturesFromHere()

    dabBy(host, 500, 500)

    // 42 document pixels are 84 of a layer shown at half its size, and the softener's padding is
    // 20 of ITS pixels on each side, as a brush's dab there records: the edge is as fine as theirs.
    expect(discShown()).toMatchObject({ width: 124, height: 124 })
    const mask = canvasGpu().sprites.find(sprite => sprite.mask !== null)?.mask
    expect(mask && 'matrix' in mask ? mask.matrix : null).toMatchObject({ a: 0.5, d: 0.5 })
  })

  it('builds what its dabs lay once per stroke, not once per move', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    texturesFromHere()

    press(host, 100, 100)
    // A longer move first: the disc is grown to it once, and the shorter ones after fit in it.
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
    expect(spritesOf(copyRead())).toHaveLength(1)
  })

  it('pours into the copy it kept for the next stroke on a surface of the same size', async () => {
    const { host } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    texturesFromHere()
    strokeBy(host, [100, 100], [140, 100])
    const first = copyRead()

    const built = texturesFromHere()
    strokeBy(host, [200, 100], [240, 100])

    expect(copyRead()).toBe(first)
    expect(built.some(texture => texture.width === 1024)).toBe(false)
    expect(first?.destroyed).toBe(false)
  })

  it('copies the surface afresh once its size changed, letting the old copy go', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    texturesFromHere()
    strokeBy(host, [100, 100], [140, 100])
    const first = copyRead()

    engine.resampleSurfaces({ width: 512, height: 512 })
    engine.apply({ ...DEFAULT_CANVAS, width: 512, height: 512 })
    const keptThrough = first?.destroyed
    texturesFromHere()
    strokeBy(host, [100, 100], [140, 100])

    // Poured into a copy of the old size, the stroke read pixels that were no longer there.
    expect(keptThrough).toBe(false)
    expect(copyRead()).toMatchObject({ width: 512, height: 512 })
    expect(first?.destroyed).toBe(true)
  })

  it('lets the copy go when another tool is armed, and with the engine', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    texturesFromHere()
    strokeBy(host, [100, 100], [140, 100])
    const first = copyRead()
    engine.setTool('brush')
    const afterTool = first?.destroyed

    engine.setTool('clone')
    texturesFromHere()
    strokeBy(host, [100, 100], [140, 100])
    const second = copyRead()
    engine.dispose()

    expect(afterTool).toBe(true)
    expect(second?.destroyed).toBe(true)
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

  it('closes its stroke and lets the copy go when the window loses the hand', async () => {
    const { host, patches } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    texturesFromHere()
    press(host, 100, 100)
    drag(host, 140, 100)
    const copy = copyRead()

    window.dispatchEvent(new Event('blur'))

    expect(patches).toHaveLength(1)
    expect(copy?.destroyed).toBe(true)
  })

  it('lays the brush’s opacity', async () => {
    const { engine, host } = await mounted(DEFAULT_CANVAS, 'clone')
    altPress(host, 300, 200)
    release(300, 200)
    engine.setBrush({ ...DEFAULT_BRUSH, opacity: 0.25 })
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    expect(spritesOf(textures[0]).every(dab => dab.alpha === 0.25)).toBe(true)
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
    const textures = texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    // The layer's texture is built first, its mask second: the copy is poured from the mask.
    const poured = canvasGpu().sprites.find(sprite => drawsTexture(sprite, 1))
    expect(poured).toBeDefined()
    expect(canvasGpu().painted).toContain(1)
    expect(canvasGpu().painted).not.toContain(0)
    expect(spritesOf(textures[0]).length).toBeGreaterThan(0)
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
    const textures = texturesFromHere()

    expect(engine.cloneAlong(LINE, { x: 150, y: 300 }, DEFAULT_BRUSH)).toBeNull()

    const [copy] = textures
    expect(spritesOf(copy)[0]?.matrix).toMatchObject({ tx: -50, ty: -200 })
    expect(patches).toHaveLength(1)
  })

  // The copy is the whole surface — 256 MB at 8192² — kept only for a stroke by hand to pour into.
  it('lets its copy go unless the hand holds a tool that reads one', async () => {
    const moving = await mounted(DEFAULT_CANVAS, 'move')
    const underMove = texturesFromHere()
    moving.engine.cloneAlong(LINE, { x: 150, y: 300 }, DEFAULT_BRUSH)
    const blurring = await mounted(DEFAULT_CANVAS, 'blur')
    const underBlur = texturesFromHere()
    blurring.engine.cloneAlong(LINE, { x: 150, y: 300 }, DEFAULT_BRUSH)

    expect(underMove[0]?.destroyed).toBe(true)
    expect(underBlur[0]?.destroyed).toBe(false)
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
