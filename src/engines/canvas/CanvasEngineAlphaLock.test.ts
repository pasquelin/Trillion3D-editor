// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { layerFixture } from './canvas-fixtures'
import { IDENTITY, UNLOCKED, type CanvasState } from './canvasState'
import type { CanvasTool } from './canvasTool'
import {
  canvasGpu,
  drag,
  mounted,
  press,
  readsAndWrites,
  regionsRead,
  release,
  stacked,
  strokeBy,
  texturesFromHere,
  type Placed,
} from './canvasEngineTest-fixtures'

/**
 * Photoshop's « Lock transparent pixels » against the Pixi double: every tool that writes pixels
 * writes as it always has, then each pixel's alpha is put back as it was — never what lands on a
 * real GPU.
 */

/** One pixel layer whose transparency is locked, maybe moved; its pixels are texture 0. */
const alphaLocked = (transform = IDENTITY): CanvasState =>
  stacked([layerFixture({ locked: { ...UNLOCKED, alpha: true }, transform })])

/** What the last pass putting the alpha back laid: the hole, what was kept, the colour under it. */
function lastPutBack(): { hole: Placed; kept: Placed; colour: Placed } {
  const pass = canvasGpu()
    .passes.filter(({ children: [, kept, colour] }) => kept && colour?.mask === kept)
    .at(-1)
  const [hole, kept, colour] = pass?.children ?? []
  if (!hole || !kept || !colour) throw new Error('no alpha put back')
  return { hole, kept, colour }
}

/** How many writes the surface took, and how many of them had their alpha put back after. */
function writesKept(): { writes: number; kept: number } {
  const order = readsAndWrites()
  let kept = 0
  for (const [at, kind] of order.entries())
    // Read before, written, read after, put back.
    if (kind === 'alpha' && order.slice(at - 3, at).join() === 'read,write,read') kept += 1
  return { writes: order.filter(kind => kind === 'write').length, kept }
}

/** Each tool's gesture by hand on a locked layer. */
const BY_HAND: [CanvasTool, (host: HTMLElement) => void][] = [
  ['brush', host => strokeBy(host, [100, 100], [140, 100])],
  ['pencil', host => strokeBy(host, [100, 100], [140, 100])],
  ['fill', host => strokeBy(host, [100, 100], [100, 100])],
  ['gradient', host => strokeBy(host, [100, 100], [300, 100])],
  [
    'clone',
    host => {
      host.dispatchEvent(
        new PointerEvent('pointerdown', { clientX: 300, clientY: 200, altKey: true }),
      )
      release(300, 200)
      strokeBy(host, [100, 100], [140, 100])
    },
  ],
  ['blur', host => strokeBy(host, [100, 100], [140, 100])],
  ['sharpen', host => strokeBy(host, [100, 100], [140, 100])],
]

describe('a layer whose transparency is locked', () => {
  it.each(BY_HAND)('has its alpha put back after every write of the %s', async (tool, gesture) => {
    const { host, patches } = await mounted(alphaLocked(), tool)
    texturesFromHere()

    gesture(host)

    const { writes, kept } = writesKept()
    expect(writes).toBeGreaterThan(0)
    expect(kept).toBe(writes)
    expect(patches).toHaveLength(1)
  })

  it('has its alpha put back after every write laid by call', async () => {
    const { engine } = await mounted(alphaLocked(), 'move')
    const line = [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ]
    const ink = { from: 0xff0000, to: 0x0000ff, opacity: 1 }
    const calls = [
      () => engine.strokeAlong(line, 'brush', DEFAULT_BRUSH),
      () => engine.fillLayer(null, 0xff0000),
      () => engine.gradientLayer(null, { from: line[0], to: line[1] }, ink),
      () => engine.cloneAlong(line, { x: 300, y: 300 }, DEFAULT_BRUSH),
      () => engine.retouchAlong(line, 'blur', DEFAULT_BRUSH, 1),
      () => engine.retouchAlong(line, 'sharpen', DEFAULT_BRUSH, 1),
    ]

    for (const call of calls) {
      texturesFromHere()
      expect(call()).toBeNull()
      const { writes, kept } = writesKept()
      expect(writes).toBeGreaterThan(0)
      expect(kept).toBe(writes)
    }
  })

  it('lays back the colour written, at full coverage, under the alpha read before it', async () => {
    const { host } = await mounted(alphaLocked(), 'brush')
    texturesFromHere()

    press(host, 100, 100)
    release(100, 100)

    // The dab's box — 24 across, a pixel of rim, 3 of softened edge — read before and after.
    const [before, after] = regionsRead(0)
    const { hole, kept, colour } = lastPutBack()
    expect(before).toMatchObject({ x: 84, y: 84 })
    expect(after).toMatchObject({ x: 84, y: 84 })
    expect(before?.into).not.toBe(after?.into)
    expect(canvasGpu().stamps.at(-1)).toEqual({ x: 84, y: 84, width: 32, height: 32 })
    expect(hole.blendMode).toBe('erase')
    expect(kept).toMatchObject({ texture: { id: before?.into }, position: { x: 84, y: 84 } })
    expect(colour).toMatchObject({ texture: { id: after?.into }, position: { x: 84, y: 84 } })
    expect(colour.maskChannel).toBe('alpha')
    // Pixi's pass unpremultiplies, then premultiplies by the alpha its matrix gives: one.
    const [pass] = colour.filters as { matrix?: number[] }[]
    expect(pass?.matrix).toEqual([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1])
  })

  it('reads and puts back in the layer’s own pixels when it is scaled', async () => {
    const { host } = await mounted(alphaLocked({ ...IDENTITY, scaleX: 0.5, scaleY: 0.5 }), 'brush')
    texturesFromHere()

    // On the layer, halved about its centre: document 500 is its pixel 488.
    press(host, 500, 500)
    release(500, 500)

    // 26 document pixels are 52 of its own, and the softened edge 3 of them on each side.
    expect(regionsRead(0)[0]).toMatchObject({ x: 459, y: 459 })
    expect(lastPutBack().colour.position).toMatchObject({ x: 459, y: 459 })
  })

  it('puts the alpha back under a selection too, the write itself cut to it', async () => {
    const { engine, host } = await mounted(alphaLocked(), 'brush')
    engine.setSelection({ kind: 'rect', rect: { x: 0, y: 0, width: 110, height: 110 } })
    texturesFromHere()

    strokeBy(host, [100, 100], [140, 100])

    const { writes, kept } = writesKept()
    // The write goes through the selection's stencil; the put-back needs none.
    expect(canvasGpu().passes.some(pass => pass.target === 0 && pass.children[0]?.mask)).toBe(true)
    expect(kept).toBe(writes)
  })

  it('builds what it puts back with once per stroke, and lets it go at its end', async () => {
    const { host } = await mounted(alphaLocked(), 'brush')
    const textures = texturesFromHere()

    press(host, 100, 100)
    // A longer move first: what it reads into is grown to it once.
    drag(host, 160, 100)
    const built = canvasGpu().texturesCreated
    const nodes = canvasGpu().containers.length
    drag(host, 180, 100)
    drag(host, 200, 100)
    const after = { textures: canvasGpu().texturesCreated, nodes: canvasGpu().containers.length }
    const read = regionsRead(0).map(pass => pass.into)
    release(200, 100)

    expect(read.length).toBeGreaterThan(0)
    expect(after).toEqual({ textures: built, nodes })
    expect(textures.filter(texture => read.includes(texture.id)).every(t => t.destroyed)).toBe(true)
  })
})
