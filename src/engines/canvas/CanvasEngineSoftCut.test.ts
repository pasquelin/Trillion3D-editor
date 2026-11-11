// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BRUSH } from './brush'
import { layerFixture } from './canvas-fixtures'
import type { CanvasSelection, RasterSelection } from './canvasSelection'
import { IDENTITY, pixelLayer, type CanvasState } from './canvasState'
import type { CanvasTool } from './canvasTool'
import { REPLACING } from './strokeBlends'
import {
  canvasGpu,
  drag,
  type FilterPass,
  mounted,
  type Placed,
  press,
  release,
  sourceFrom,
  stacked,
  strokeBy,
  texturesFromHere,
  boundAt,
  WHITE_SOURCE,
} from './canvasEngineTest-fixtures'

/**
 * How a write fades along a soft selection against the Pixi double: what is read before and after
 * it, what it is laid back through, and that a hard selection still costs its stencil alone —
 * never what lands on a real GPU.
 */

/** A 200 × 200 selection at 100, 100: whole in its middle, fading over its outer ten pixels. */
function feathered(): RasterSelection {
  const width = 200
  const height = 200
  const alpha = new Uint8Array(width * height)
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const edge = Math.min(x, y, width - 1 - x, height - 1 - y)
      alpha[y * width + x] = Math.min(255, Math.round((edge / 10) * 255))
    }
  return { kind: 'raster', bounds: { x: 100, y: 100, width, height }, width, height, alpha }
}

/** Whether a filter the double built is the soft cut's: the one mixing before and after. */
const isSoftCut = (filter: object): boolean =>
  'options' in filter && JSON.stringify(filter.options).includes('uBefore')

/**
 * The passes laying a write back faded, onto any surface: the region emptied, then the sprite the
 * pass draws, where it stood then.
 */
function fades(): { hole: Placed; laid: Placed; at: { x: number; y: number } }[] {
  return canvasGpu().passes.flatMap(pass => {
    const [hole, laid] = pass.children
    if (!hole || !laid || !laid.filters.some(isSoftCut)) return []
    return [{ hole, laid, at: { x: laid.position.x, y: laid.position.y } }]
  })
}

/** What the soft cut's pass was built from — its shader and what it reads. */
type BuiltFilter = FilterPass<{ softUniforms: Record<string, Float32Array> }>

const filterOf = (laid: Placed): BuiltFilter => {
  const [filter] = laid.filters
  // The double's `Filter.from` hands back what it was built from: what a case reads it by.
  return filter as BuiltFilter
}

/** A stroke of a tool that copies, its source ⌥-clicked first. */
const copied = (host: HTMLElement) => {
  sourceFrom(host, 250, 250)
  strokeBy(host, [180, 180], [220, 180])
}

/** Each tool's gesture by hand, inside the selection. */
const BY_HAND: [CanvasTool, (host: HTMLElement) => void][] = [
  ['brush', host => strokeBy(host, [180, 180], [220, 180])],
  ['eraser', host => strokeBy(host, [180, 180], [220, 180])],
  ['fill', host => strokeBy(host, [180, 180], [180, 180])],
  ['gradient', host => strokeBy(host, [120, 120], [280, 120])],
  ['clone', copied],
  ['heal', copied],
  ['spotHeal', host => strokeBy(host, [180, 180], [220, 180])],
  ['blur', host => strokeBy(host, [180, 180], [220, 180])],
]

async function under(selection: CanvasSelection, tool: CanvasTool, state?: CanvasState) {
  const harness = await mounted(state ?? stacked([layerFixture()]), tool)
  harness.engine.setBrush({ ...DEFAULT_BRUSH, size: 20 })
  harness.engine.setSelection(selection)
  texturesFromHere()
  return harness
}

describe('a write under a soft selection', () => {
  it.each(BY_HAND)('fades every write of the %s along its edge', async (tool, gesture) => {
    const { host, patches } = await under(feathered(), tool)

    gesture(host)

    const writes = fades()
    expect(writes.length).toBeGreaterThan(0)
    for (const { laid } of writes)
      expect(filterOf(laid).options?.gl?.fragment).toContain('mix(texture(uBefore')
    // Still one undo step, its tiles kept as for any other write.
    expect(patches).toHaveLength(1)
  })

  it('reads the region before and after the write, and lays the fade back over it', async () => {
    const { host } = await under(feathered(), 'brush')

    strokeBy(host, [180, 180], [180, 180])

    const [fade] = fades()
    if (!fade) throw new Error('no fade')
    const reads = canvasGpu().passes.filter(pass => {
      const [read] = pass.drawn
      return read !== undefined && read.x === -fade.at.x && read.x < 0
    })
    // The reader moved so the region lands in each scratch's corner: before, then after.
    expect(reads.length).toBeGreaterThanOrEqual(2)
    expect(reads[0]?.target).not.toBe(reads[1]?.target)
    // The hole empties exactly the region the fade is laid on.
    expect(canvasGpu().stamps).toContainEqual(expect.objectContaining({ x: fade.at.x }))
    // The pass reads the region before and the selection's cut, from the scratch they were read to.
    const resources = boundAt(filterOf(fade.laid))
    const scratch = canvasGpu().textures.map(texture => texture.source)
    expect(scratch).toContain(resources.uBefore)
    expect(scratch).toContain(resources.uCut)
    // Let go of once laid: a scratch grown into a larger one while the pass held it, Pixi warns of.
    const { uBefore, uCut } = filterOf(fade.laid).resources
    expect([uBefore, uCut]).toEqual([WHITE_SOURCE, WHITE_SOURCE])
  })

  // Each pass of a stroke lays the surface as its press found it again, its coverage over it: faded
  // from what the last pass left, a slow hand would fade the edge again and again until hard.
  it('fades each pass of a stroke from what the surface held at its press', async () => {
    const { host } = await under(feathered(), 'brush')

    press(host, 180, 180)
    drag(host, 200, 180)
    drag(host, 220, 180)
    release(220, 180)

    const laid = fades()
    expect(laid.length).toBeGreaterThan(1)
    // Each `before`: the surface read, the press's photographs laid over it in place.
    const befores = canvasGpu().passes.filter(({ drawn: [read, shifted] }) =>
      Boolean(read?.blendMode === REPLACING && read.x < 0 && shifted?.inner.length),
    )
    expect(befores).toHaveLength(laid.length)
    for (const { drawn } of befores) {
      const [read, shifted] = drawn
      expect(shifted?.x).toBe(read?.x)
      const photographs = shifted?.inner.flatMap(sheet => sheet.inner) ?? []
      expect(photographs.length).toBeGreaterThan(0)
      for (const photograph of photographs) expect(photograph.blendMode).toBe(REPLACING)
    }
  })

  // The Filter menu writes as every tool does: its result faded along the edge, applied or shown.
  it('fades a filter applied, and the one previewed, along its edge', async () => {
    const { engine, patches } = await under(feathered(), 'move')

    expect(engine.previewFilter(null, { filter: 'gaussianBlur', radius: 2 })).toBeNull()
    const previewed = fades()
    engine.endFilterPreview()
    texturesFromHere()
    expect(engine.filterLayer(null, { filter: 'gaussianBlur', radius: 2 })).toBeNull()

    expect(previewed).toHaveLength(1)
    expect(fades()).toHaveLength(1)
    // The preview made no entry; the filter applied, one.
    expect(patches).toHaveLength(1)
  })

  it('cuts with the selection’s own cells, laid where it was drawn', async () => {
    const soft = feathered()
    const { host } = await under(soft, 'brush')

    strokeBy(host, [180, 180], [180, 180])

    const cutPass = canvasGpu().passes.find(pass => {
      const [placed] = pass.children
      return placed?.texture !== undefined && pass.clear && placed.scale.x === 1
    })
    const [sprite] = cutPass?.children ?? []
    expect(sprite?.position).toMatchObject({ x: 100, y: 100 })
    // Each cell's share in all four bytes: premultiplied white, its alpha the share.
    const source = (sprite?.texture as { source: { resource: Uint8Array } }).source
    expect([...source.resource.subarray(0, 4)]).toEqual([0, 0, 0, 0])
    const middle = (100 * 200 + 100) * 4
    expect([...source.resource.subarray(middle, middle + 4)]).toEqual([255, 255, 255, 255])
  })

  it('builds its scratch once a gesture, and lets it go at its end', async () => {
    const { host } = await under(feathered(), 'brush')
    const before = canvasGpu().texturesDestroyed

    strokeBy(host, [180, 180], [220, 180])

    expect(canvasGpu().texturesDestroyed - before).toBeGreaterThanOrEqual(3)
    expect(canvasGpu().filtersDestroyed).toBeGreaterThan(0)
  })

  it('fades in the surface’s own pixels on a moved layer, cut where the selection lies', async () => {
    const still = await under(feathered(), 'brush')
    strokeBy(still.host, [180, 180], [180, 180])
    const [unmoved] = fades()
    texturesFromHere()

    const moved = stacked([layerFixture({ transform: { ...IDENTITY, x: 50, y: 30 } })])
    const shifted = await under(feathered(), 'brush', moved)
    strokeBy(shifted.host, [180, 180], [180, 180])
    const [fade] = fades()
    const cut = canvasGpu().passes.find(pass => pass.clear && pass.children[0]?.texture)

    // The same dab, 50 and 30 pixels further up the layer's own pixels.
    expect(fade?.at).toEqual({ x: (unmoved?.at.x ?? 0) - 50, y: (unmoved?.at.y ?? 0) - 30 })
    // The selection is carried into them as the brush is: its place there is the surface's.
    expect(cut?.container.children[0]?.position).toMatchObject({ x: 100, y: 100 })
  })
})

describe('a write under a hard selection', () => {
  it('is cut by its stencil alone, with nothing read nor laid back', async () => {
    const box: CanvasSelection = { kind: 'rect', rect: { x: 100, y: 100, width: 200, height: 200 } }
    const { host } = await under(box, 'brush')

    strokeBy(host, [180, 180], [220, 180])

    expect(fades()).toEqual([])
    expect(canvasGpu().passes.filter(pass => pass.target === 0).length).toBeGreaterThan(0)
  })

  it('stays hard after a combine of hard regions', async () => {
    const hard: RasterSelection = {
      kind: 'raster',
      bounds: { x: 100, y: 100, width: 2, height: 1 },
      width: 2,
      height: 1,
      alpha: Uint8Array.of(255, 0),
    }
    const { host } = await under(hard, 'fill')

    strokeBy(host, [100, 100], [100, 100])

    expect(fades()).toEqual([])
  })
})

describe('a mask made from a soft selection', () => {
  it('is drawn from its cells, so its edge hides by degrees', async () => {
    const layer = { ...pixelLayer('layer-1', 'Background'), mask: { enabled: true, linked: true } }
    const { engine } = await under(null, 'brush', stacked([layer]))

    engine.fillMask(layer.id, feathered())

    const drawn = canvasGpu().passes.at(-1)?.children[0]?.children ?? []
    expect(drawn.some(node => node.texture !== undefined && node.position.x === 100)).toBe(true)
  })
})
