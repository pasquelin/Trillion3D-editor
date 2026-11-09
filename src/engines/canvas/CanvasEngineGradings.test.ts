// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { BLEND_MODES } from '@shared/domain/canvasBlend'
import {
  groupLayer,
  layerAdjustment,
  pixelLayer,
  type CanvasState,
  type GroupLayer,
  type Layer,
  type LayerAdjustment,
  type LayerBase,
} from './canvasState'
import {
  BLEND_BY_MODE,
  CanvasEngine,
  canvasGpu,
  drag,
  groupContainer,
  mounted,
  press,
  release,
  silentOptions,
  stacked,
} from './canvasEngineTest-fixtures'

/**
 * A layer's adjustments as the engine hangs them — jsdom has no WebGL, so what is tested is what
 * the engine decides: which node carries which pass, in which order, what blends where, and when a
 * pass is let go.
 */

const exposure = layerAdjustment('exposure', 'exposure')
const hue = layerAdjustment('hue', 'hueSaturation')

/** A background, and an ink layer over it carrying `adjustments`, `ink` laid over it. */
const graded = (adjustments: LayerAdjustment[], ink: Partial<LayerBase> = {}): CanvasState =>
  stacked([
    pixelLayer('bg', 'Background'),
    { ...pixelLayer('ink', 'Ink'), adjustments, ...ink } satisfies Layer,
  ])

/** The node a layer drawn apart is in. */
const holderOf = (id: string) => groupContainer(`${id}:apart`)

/** The sprite showing the texture built `id`-th. */
const showing = (id: number) =>
  canvasGpu().sprites.find(sprite => {
    // `as`: the double's sprites keep what they show as `unknown`; a surface's is a built texture.
    const shown = sprite.texture as { id?: number } | null
    return shown?.id === id
  })

/** The ink layer's own sprite: the second texture built, after the background's. */
const inkSprite = () => showing(1)

/** The ink layer's mask sprite: built right after the ink layer's own. */
const inkMask = () => showing(2)

/** Pixi's mask pass, as the double holds it: the sprite it cuts by. */
const cutBy = (sprite: unknown) => expect.objectContaining({ sprite })

describe('the adjustments of a layer', () => {
  it('grade it through passes on a node of its own, in their order, its sprite laid inside', async () => {
    await mounted(graded([exposure, hue]))
    const holder = holderOf('ink')

    expect(holder?.filters).toHaveLength(2)
    expect(holder?.filters[0]).toMatchObject({
      resources: { adjustUniforms: { uniforms: { uExposure: expect.any(Number) } } },
    })
    expect(holder?.filters[1]).toMatchObject({ resources: { hslUniforms: expect.anything() } })
    expect(inkSprite()?.parent).toBe(holder)
    expect(inkSprite()?.filters).toEqual([])
    // Nothing else is graded: no pass in the stack, no node for the background.
    expect(holderOf('bg')).toBeUndefined()
    expect(groupContainer('exposure')).toBeUndefined()
  })

  it('mix by their opacity, and leave out one switched off', async () => {
    const { engine } = await mounted(graded([{ ...exposure, opacity: 0.25 }, hue]))
    expect(holderOf('ink')?.filters[0]).toMatchObject({
      resources: { amountUniforms: { uniforms: { uAmount: 0.25 } } },
    })

    engine.apply(graded([{ ...exposure, visible: false }, hue]))

    expect(holderOf('ink')?.filters).toHaveLength(1)
    expect(holderOf('ink')?.filters[0]).toMatchObject({ resources: { hslUniforms: {} } })
  })

  // Pixi copies and freezes the array on each assignment: a layer dragged must not rewrite it.
  it('write the passes only when they change', async () => {
    const { engine } = await mounted(graded([exposure]))
    const before = holderOf('ink')?.filters

    engine.apply(graded([exposure]))

    expect(holderOf('ink')?.filters).toBe(before)
  })

  it('let their pass go when they leave the layer, and the node once none is left', async () => {
    const { engine } = await mounted(graded([exposure, hue]))
    const holder = holderOf('ink')
    canvasGpu().filtersDestroyed = 0

    engine.apply(graded([hue]))
    expect(canvasGpu().filtersDestroyed).toBe(1)
    expect(holder?.filters).toHaveLength(1)

    engine.apply(graded([]))
    expect(holder?.destroyed).toBe(true)
    expect(inkSprite()?.parent).not.toBe(holder)
    expect(inkSprite()?.parent).not.toBeNull()
  })
})

/**
 * Pixi lays a node that carries passes as normal, and a sprite's blend inside a pass reads the
 * pass's empty texture: an inverted red laid in multiply over blue came out white on the GPU. So
 * the sprite of a graded layer is laid normal, and its blend is a pass of its own, last, reading
 * what is under the node.
 */
describe('the blend of a graded layer', () => {
  it('is a pass of its own after the adjustments, for every mode, its sprite laid normal', async () => {
    const { engine } = await mounted(graded([hue]))

    for (const blend of BLEND_MODES) {
      engine.apply(graded([hue], { blend }))
      const passes = holderOf('ink')?.filters ?? []

      expect(inkSprite()?.blendMode, blend).toBe('normal')
      if (blend === 'normal') expect(passes, blend).toHaveLength(1)
      else expect(passes.at(-1), blend).toMatchObject({ blendMode: BLEND_BY_MODE[blend] })
    }
  })

  it('stays the sprite’s own while no adjustment shows', async () => {
    await mounted(graded([{ ...hue, visible: false }], { blend: 'overlay' }))

    expect(inkSprite()?.blendMode).toBe('overlay')
    expect(holderOf('ink')).toBeUndefined()
  })

  // The node goes round the clip, and cuts by the mask in its own first pass: a mask nested under
  // the clip's was not cut on the GPU — the masked-out half of a clipped layer showed.
  it('cuts the layer by its mask first, inside the node, clipped or not, faded, then blends it', async () => {
    const cut: Partial<LayerBase> = {
      blend: 'overlay',
      opacity: 0.5,
      clipped: true,
      mask: { enabled: true, linked: true },
    }
    await mounted(graded([hue], cut))
    const holder = holderOf('ink')
    const clip = inkSprite()?.parent

    expect(clip?.parent).toBe(holder)
    expect(holder?.filters).toHaveLength(3)
    expect(holder?.filters[0]).toEqual(cutBy(inkMask()))
    expect(holder?.filters[2]).toMatchObject({ blendMode: 'overlay' })
    expect(inkSprite()?.mask).toBeNull()
    // In the tree for its place alone, never drawn.
    expect(inkMask()?.parent).toBe(clip)
    expect(inkMask()?.renderable).toBe(false)
    expect(inkSprite()?.alpha).toBe(0.5)
    expect(holder?.alpha).toBe(1)
  })

  it('of a group, comes after its adjustments, or alone when it has none', async () => {
    const group = (blend: GroupLayer['blend'], adjustments: LayerAdjustment[]): GroupLayer => ({
      ...groupLayer('g', 'G', [pixelLayer('a', 'A')]),
      blend,
      adjustments,
    })
    const { engine } = await mounted(stacked([group('multiply', [hue])]))
    expect(groupContainer('g')?.filters).toHaveLength(2)
    expect(groupContainer('g')?.filters[0]).toMatchObject({ resources: { hslUniforms: {} } })
    expect(groupContainer('g')?.filters[1]).toMatchObject({ blendMode: 'multiply' })

    engine.apply(stacked([group('overlay', [])]))
    expect(groupContainer('g')?.filters).toEqual([
      expect.objectContaining({ blendMode: 'overlay' }),
    ])
  })
})

/**
 * A mask and a clip are passes too, so a layer in another blend than normal under either reads
 * nothing of the stack inside them: overlay under a mask came out black on the GPU. It is drawn
 * apart, adjustment or not, its blend last over the stack.
 */
describe('a layer cut by its mask or its clip, in another blend than normal', () => {
  it('is drawn apart when masked: its mask, then its blend', async () => {
    await mounted(graded([], { blend: 'overlay', mask: { enabled: true, linked: true } }))
    const holder = holderOf('ink')

    expect(holder?.filters).toEqual([
      cutBy(inkMask()),
      expect.objectContaining({ blendMode: 'overlay' }),
    ])
    expect(inkSprite()?.parent).toBe(holder)
    expect(inkSprite()?.blendMode).toBe('normal')
    expect(inkSprite()?.mask).toBeNull()
  })

  it('is drawn apart when clipped, around its clip', async () => {
    await mounted(graded([], { blend: 'multiply', clipped: true }))
    const holder = holderOf('ink')

    expect(holder?.filters).toEqual([expect.objectContaining({ blendMode: 'multiply' })])
    expect(inkSprite()?.parent?.parent).toBe(holder)
    expect(inkSprite()?.blendMode).toBe('normal')
  })

  // The cheap path: nothing reads the stack through a pass.
  it('stays on its own sprite in normal, or uncut', async () => {
    const { engine } = await mounted(graded([], { mask: { enabled: true, linked: true } }))
    expect(holderOf('ink')).toBeUndefined()
    expect(inkSprite()?.mask).toBe(inkMask())

    engine.apply(graded([], { blend: 'overlay' }))
    expect(holderOf('ink')).toBeUndefined()
    expect(inkSprite()?.blendMode).toBe('overlay')
  })

  it('goes back to its own sprite, its mask on it, once nothing cuts it', async () => {
    const masked = {
      blend: 'overlay',
      mask: { enabled: true, linked: true },
    } satisfies Partial<LayerBase>
    const { engine } = await mounted(graded([], masked))
    const holder = holderOf('ink')

    engine.apply(graded([], { ...masked, blend: 'normal' }))

    expect(holder?.destroyed).toBe(true)
    expect(inkSprite()?.mask).toBe(inkMask())
    expect(inkSprite()?.parent).not.toBe(holder)
  })
})

describe('a stroke on a graded layer', () => {
  // The stroke is written into the layer's own pixels as it goes, which its node grades: what the
  // hand sees while it paints is what the stroke leaves.
  it('paints the layer’s own pixels, under its passes, while it is drawn', async () => {
    const { host } = await mounted({ ...graded([hue]), activeLayerId: 'ink' })
    canvasGpu().painted = []

    press(host, 200, 200)
    drag(host, 260, 240)

    expect(canvasGpu().painted).toContain(1)
    expect(inkSprite()?.parent).toBe(holderOf('ink'))
    expect(holderOf('ink')?.filters).toHaveLength(1)
    release()
  })
})

// Read before the renderer is up, a refusal greyed the menus and skipped a redo on a page that
// may well compile the passes.
describe('whether the page grades pixels', () => {
  it('is taken as yes until the renderer is up, and then as the page answers', async () => {
    expect(new CanvasEngine(silentOptions()).gradesPixels()).toBe(true)

    canvasGpu().webGL2 = false
    const { engine } = await mounted(stacked([pixelLayer('bg', 'Background')]))
    expect(engine.gradesPixels()).toBe(false)
  })
})

describe('a merge of a graded layer', () => {
  const threeLayers = () =>
    stacked([
      { ...pixelLayer('bg', 'Background'), adjustments: [hue] },
      pixelLayer('a', 'A'),
      pixelLayer('b', 'B'),
    ])

  /** What a bake renders: the layer's pixels on a sprite carrying its passes. */
  const bakes = () => canvasGpu().passes.filter(pass => pass.container.filters.length > 0)

  it('bakes the lower layer’s adjustments into its pixels once, however many layers go in', async () => {
    const { engine } = await mounted(threeLayers())
    canvasGpu().passes = []

    engine.mergeInto('bg', ['a', 'b'])

    expect(bakes()).toHaveLength(1)
  })

  // A redo merges again into the pixels its undo poured back, which hold no adjustment yet.
  it('bakes them again at each redo, into the pixels the undo poured back', async () => {
    const { engine } = await mounted(threeLayers())
    canvasGpu().passes = []

    for (let apply = 0; apply < 3; apply += 1) {
      const token = engine.keepSurfaces(['bg'], 'layer:merge:1')
      engine.mergeInto('bg', ['a', 'b'])
      expect(token && engine.restoreSurfaces(token)).toBe(true)
    }

    expect(bakes()).toHaveLength(3)
  })

  // Laid as it is, the merge would leave that layer out, and the stack drop it.
  it('is not ready while a surface is not up, and writes nothing', async () => {
    const { engine } = await mounted(threeLayers())
    canvasGpu().passes = []

    expect(engine.mergeReady('bg', ['a', 'gone'])).toBe('readBusy')
    expect(engine.mergeInto('bg', ['a', 'gone'])).toBe('readBusy')
    expect(canvasGpu().passes).toEqual([])
    expect(engine.mergeReady('bg', ['a', 'b'])).toBeNull()
  })

  // The upper layer's adjustments go into a copy of its pixels, and that copy is laid in its blend.
  it('lays the upper layer graded, in its blend, never through a pass that would drop it', async () => {
    const state = stacked([
      pixelLayer('bg', 'Background'),
      { ...pixelLayer('a', 'A'), adjustments: [hue], blend: 'multiply' },
    ])
    const { engine } = await mounted(state)
    canvasGpu().passes = []

    engine.mergeInto('bg', ['a'])

    const intoBackground = canvasGpu().passes.filter(pass => pass.target === 0)
    const laid = intoBackground.flatMap(pass => [
      ...pass.drawn,
      ...pass.drawn.flatMap(one => one.inner),
    ])
    expect(laid.some(one => one.blendMode === 'multiply' && one.filters.length === 0)).toBe(true)
    expect(laid.some(one => one.shows === 1)).toBe(false)
  })
})
