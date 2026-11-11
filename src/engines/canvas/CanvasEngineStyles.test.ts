// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { groupLayer, IDENTITY, pixelLayer, type LayerStyles, type PixelLayer } from './canvasState'
import { defaultStyle } from './layerStyles'
import {
  canvasGpu,
  drawsTexture,
  mounted,
  type Placed,
  stacked,
  uniformsOf,
} from './canvasEngineTest-fixtures'

// After the double: the passes are built with its `Shader` and `Mesh`.
const { LayerStyler } = await import('./layerStyler')
const { STYLE_PASSES } = await import('./stylePasses')

/**
 * Layer styles against the Pixi double: which passes a styled layer's look is drawn through, in
 * which order and with what, what the tree shows in its place, what is drawn again when what changes,
 * and what is freed — never what lands on a real GPU.
 */

const NAMES = new Map<string, string>(
  Object.entries(STYLE_PASSES).map(([name, pass]) => [pass.fragment, name]),
)

/** The style passes drawn since the `from`-th pass, by name, each as it ran. */
function stylePasses(from = 0) {
  return canvasGpu()
    .passes.slice(from)
    .flatMap(({ shader, target }) => {
      const name = shader && NAMES.get(shader.fragment)
      return shader && name
        ? [
            {
              name,
              target,
              uniforms: uniformsOf(shader.resources, 'passUniforms'),
              resources: shader.resources,
            },
          ]
        : []
    })
}

const names = (from = 0) => stylePasses(from).map(pass => pass.name)

/** The passes that drew the layer's source: its own surface (texture 0) placed in the picture. */
const sourceDraws = (from = 0) =>
  canvasGpu()
    .passes.slice(from)
    .filter(pass => pass.drawn.some(node => node.shows === 0))

/** The sprite showing the look last composed: the one drawing the composite's target. */
function lookShown(): Placed | undefined {
  const composed = stylePasses()
    .filter(pass => pass.name === 'composite')
    .at(-1)
  return composed && canvasGpu().sprites.find(sprite => drawsTexture(sprite, composed.target))
}

const styled = (styles: LayerStyles, over: Partial<PixelLayer> = {}): PixelLayer => ({
  ...pixelLayer('layer-1', 'Background'),
  styles,
  ...over,
})

const SHADOW_AND_STROKE: LayerStyles = {
  dropShadow: defaultStyle('dropShadow'),
  stroke: defaultStyle('stroke'),
}

describe('a styled layer', () => {
  it('draws its look through the passes in order: source, distances, matte, blur, composite', async () => {
    await mounted(stacked([styled(SHADOW_AND_STROKE)]))

    // The layer placed in the picture, once.
    expect(sourceDraws()).toHaveLength(1)
    // A 3-pixel stroke needs edges within 5: the seeds, then jumps of 4, 2, 1 and one more of 1.
    // A 5-pixel shadow, a deviation of 2.5: cut at full size, blurred across then down.
    expect(names()).toEqual([
      'seed',
      'jump',
      'jump',
      'jump',
      'jump',
      'matte',
      'gauss',
      'gauss',
      'composite',
    ])
    expect(
      stylePasses()
        .filter(pass => pass.name === 'jump')
        .map(pass => pass.uniforms.uStep),
    ).toEqual([4, 2, 1, 1])
    const composite = stylePasses().find(pass => pass.name === 'composite')
    expect(composite?.uniforms).toMatchObject({
      uFill: 1,
      uSeeded: 1,
      uDrop: [0, 0, 0, 0.75],
      uStroke: [0, 0, 0, 1],
      uStrokeBand: [3, 0],
    })
    const offset = composite?.uniforms.uDropOffset
    expect(Array.isArray(offset) && offset.map(one => Number(one).toFixed(3))).toEqual([
      '2.500',
      '4.330',
    ])
  })

  // Its light past 1 goes through its styles: never through bytes, its colours in linear light.
  it('draws a float picture’s look in its floats, its colours in linear light', async () => {
    const red = { ...defaultStyle('stroke'), color: 0x800000 }
    await mounted({ ...stacked([styled({ ...SHADOW_AND_STROKE, stroke: red })]), depth: 'float' })

    const formats = (name: string) =>
      new Set(
        stylePasses()
          .filter(pass => pass.name === name)
          .map(
            pass => canvasGpu().textures.find(texture => texture.id === pass.target)?.source.format,
          ),
      )
    expect(formats('composite')).toEqual(new Set(['rgba32float']))
    // What holds no light — a distance's seeds, a matte's coverage — stays in bytes.
    expect(formats('jump')).toEqual(new Set(['bgra8unorm']))
    expect(formats('matte')).toEqual(new Set(['bgra8unorm']))
    const composite = stylePasses().find(pass => pass.name === 'composite')
    // sRGB 128 is linear 0.2158; the last digits of a power differ between Node versions.
    expect(composite?.uniforms.uStroke).toEqual([expect.closeTo(0.2158605, 6), 0, 0, 1])
  })

  it('builds every pass as GLSL ES 3.00, and frees them all with the engine', async () => {
    // What an engine frees of its own, styles aside: the brush's softener.
    const { engine } = await mounted(stacked([styled(SHADOW_AND_STROKE)]))
    const drawn = canvasGpu().passes.flatMap(({ shader }) => (shader ? [shader.fragment] : []))

    expect(drawn.length).toBeGreaterThan(0)
    for (const glsl of drawn) expect(glsl.startsWith('#version 300 es\n')).toBe(true)

    engine.dispose()
    // All seven, built at once to be probed before the first was drawn.
    expect(canvasGpu().shadersDestroyed).toBe(Object.keys(STYLE_PASSES).length)
  })

  it('shows its look in its place, at its opacity and in its blend, its fill in the look', async () => {
    const layer = styled(SHADOW_AND_STROKE, { opacity: 0.5, fillOpacity: 0.25, blend: 'multiply' })
    await mounted(stacked([layer]))
    const surface = canvasGpu().sprites.find(sprite => drawsTexture(sprite, 0))
    const look = lookShown()

    expect(look?.parent).not.toBeNull()
    expect(surface?.parent ?? null).toBeNull()
    expect(look).toMatchObject({ alpha: 0.5, blendMode: 'multiply', visible: true })
    expect(stylePasses().find(pass => pass.name === 'composite')?.uniforms.uFill).toBe(0.25)
  })

  it('cuts its mask into the source, and shows no mask sprite of its own', async () => {
    const layer = styled(SHADOW_AND_STROKE, { mask: { enabled: true, linked: true } })
    await mounted(stacked([layer]))
    const [draw] = sourceDraws()
    const [stencil, pixels] = draw?.drawn ?? []

    // The mask is the second texture built.
    expect(stencil?.shows).toBe(1)
    expect(pixels?.mask).toBe(stencil?.node)
    const maskSprite = canvasGpu().sprites.find(
      sprite => drawsTexture(sprite, 1) && sprite !== stencil?.node,
    )
    expect(maskSprite?.parent ?? null).toBeNull()
  })

  // Kept per layer, the source, the distances and the mattes weighed five pictures a styled layer:
  // a change draws them all again, and the look alone stays between two drawings.
  it('composes the look again from its source at each change, and nothing when none', async () => {
    const { engine } = await mounted(stacked([styled(SHADOW_AND_STROKE)]))
    const at = () => canvasGpu().passes.length
    const everything = [
      'seed',
      'jump',
      'jump',
      'jump',
      'jump',
      'matte',
      'gauss',
      'gauss',
      'composite',
    ]

    // The stroke's colour: from the source up.
    let from = at()
    const recoloured = {
      ...SHADOW_AND_STROKE,
      stroke: { ...defaultStyle('stroke'), color: 0xff0000 },
    }
    engine.apply(stacked([styled(recoloured)]))
    expect(names(from)).toEqual(everything)
    expect(sourceDraws(from)).toHaveLength(1)

    // Drawn again with nothing changed: nothing.
    from = at()
    engine.apply(stacked([styled(recoloured)]))
    expect(names(from)).toEqual([])

    // Its pixels: everything again.
    from = at()
    engine.fillLayer(null, 0x00ff00)
    expect(sourceDraws(from)).toHaveLength(1)
    expect(names(from)).toEqual(everything)
  })

  // What a drawing borrows is the spares', kept at the last drawing's sizes for every layer alike:
  // a styled layer more is its own pixels and its look, nothing else.
  it('holds a look per styled layer, and one set of spares for them all', async () => {
    const alive = () => canvasGpu().textures.filter(texture => !texture.destroyed).length
    await mounted(stacked([styled(SHADOW_AND_STROKE)]))
    const one = alive()
    canvasGpu().textures.length = 0

    await mounted(
      stacked([
        styled(SHADOW_AND_STROKE),
        styled(SHADOW_AND_STROKE, { id: 'layer-2' }),
        styled(SHADOW_AND_STROKE, { id: 'layer-3' }),
      ]),
    )

    // Two layers more: their surfaces and their looks.
    expect(alive()).toBe(one + 4)
  })

  it('draws its pixels plain again once its styles are switched off, its look let go', async () => {
    const { engine } = await mounted(stacked([styled(SHADOW_AND_STROKE)]))
    const look = lookShown()
    const freed = canvasGpu().texturesDestroyed

    const off = { stroke: { ...defaultStyle('stroke'), enabled: false } }
    engine.apply(stacked([styled(off)]))

    expect(look?.destroyed).toBe(true)
    // Its output, its source, its distances, its matte — and the spare its blur borrowed: the
    // last look gone, no spare is kept.
    expect(canvasGpu().texturesDestroyed - freed).toBe(5)
    expect(canvasGpu().sprites.find(sprite => drawsTexture(sprite, 0))?.parent).not.toBeNull()
  })

  it('wears no style when it has no pixels of its own', async () => {
    const group = {
      ...groupLayer('g', 'G', [pixelLayer('layer-1', 'Background')]),
      styles: SHADOW_AND_STROKE,
    }
    await mounted(stacked([group]))

    expect(names()).toEqual([])
  })

  it('draws its pixels, without its styles, where the passes do not compile', async () => {
    const hold = vi.spyOn(LayerStyler.prototype, 'hold').mockReturnValue(null)
    try {
      await mounted(stacked([styled(SHADOW_AND_STROKE)]))
      expect(names()).toEqual([])
      expect(canvasGpu().sprites.find(sprite => drawsTexture(sprite, 0))?.parent).not.toBeNull()
    } finally {
      hold.mockRestore()
    }
  })
})

describe('what is read of a styled layer', () => {
  it('composes a hidden layer’s look only when it is read', async () => {
    const { engine } = await mounted(stacked([styled(SHADOW_AND_STROKE, { visible: false })]))
    expect(names()).toEqual([])
    // Nor one in a hidden group: nothing of it reaches the screen.
    const inHidden = { ...groupLayer('g', 'Group', [styled(SHADOW_AND_STROKE)]), visible: false }
    await mounted(stacked([inHidden]))
    expect(names()).toEqual([])

    const [picture] = [...(engine.layerPictures() ?? [])]

    expect(picture?.styled).toBe(true)
    expect(names().at(-1)).toBe('composite')
  })

  it('reads its look for a .psd as far as its effects reach, its styles drawn in', async () => {
    // Moved 600 in: the shadow, 5 away and softened by 2.5 (three deviations), reaches 14.5 back
    // with its 2 of antialiasing — the stroke, 3 out, less.
    const moved = styled(SHADOW_AND_STROKE, { transform: { ...IDENTITY, x: 600, y: 600 } })
    const { engine } = await mounted(stacked([moved]))

    const [picture] = [...(engine.layerPictures() ?? [])]

    expect(picture).toMatchObject({ layerId: 'layer-1', left: 585, top: 585, styled: true })
    expect(picture?.image).toMatchObject({ width: 439, height: 439 })
    expect(canvasGpu().sampled.at(-1)).toMatchObject({ x: 585, y: 585, width: 439, height: 439 })
  })

  it('merges its look into the layer under it, at its opacity, the fill already in it', async () => {
    const above = { ...styled(SHADOW_AND_STROKE, { opacity: 0.6, fillOpacity: 0.2 }), id: 'above' }
    const { engine } = await mounted(stacked([pixelLayer('below', 'Below'), above]))
    const look = stylePasses().find(pass => pass.name === 'composite')?.target
    const from = canvasGpu().passes.length

    engine.mergeInto('below', ['above'])

    const merged = canvasGpu()
      .passes.slice(from)
      .find(pass => pass.target === 0)
    const carried = merged?.children[0]
    expect(look !== undefined && carried && drawsTexture(carried, look)).toBe(true)
    expect(carried?.alpha).toBe(0.6)
  })

  it('composes the look before a flatten reads the picture', async () => {
    const { engine } = await mounted(stacked([styled(SHADOW_AND_STROKE)]))
    let shown: boolean | undefined
    canvasGpu().drawing = () => {
      shown = lookShown()?.visible
    }

    await engine.flatten()

    expect(shown).toBe(true)
  })
})

describe('the passes on a GPU that cannot compile them', () => {
  /** A WebGL context whose every program fails to link, its compiler saying why. */
  const failing = () => ({
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    LINK_STATUS: 3,
    createShader: () => ({}),
    createProgram: () => ({}),
    shaderSource: () => undefined,
    compileShader: () => undefined,
    attachShader: () => undefined,
    linkProgram: () => undefined,
    getProgramParameter: () => false,
    getShaderInfoLog: () => 'ERROR: 0:12: no matching overload',
    getProgramInfoLog: () => '',
    deleteProgram: () => undefined,
    deleteShader: () => undefined,
  })

  it('say why, once, and hold no look: the layer draws without its styles', () => {
    const problems: string[] = []
    const render = vi.fn()
    // `as`: a renderer reduced to the WebGL context the probe asks, which is all it reads here.
    const renderer = { gl: failing(), render } as unknown as ConstructorParameters<
      typeof LayerStyler
    >[0]
    const styler = new LayerStyler(renderer, error => problems.push(error.message))

    expect(styler.hold('a')).toBeNull()
    expect(styler.hold('b')).toBeNull()
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain('seed: ERROR: 0:12: no matching overload')
    // Nothing was drawn through a pass that does not compile.
    expect(render).not.toHaveBeenCalled()
  })
})
