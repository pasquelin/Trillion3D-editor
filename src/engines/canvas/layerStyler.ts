import { type RenderTexture, Sprite, type Renderer } from 'pixi.js'
import { channelsOfPacked, colourOf, linearRgbOf } from '@shared/domain/color'
import { sameSize, type Size } from '../core/geometry'
import type { LayerStyle, LayerStyleKind, LayerStyles } from './canvasLayers'
import {
  blurPlan,
  distanceReach,
  drawOrder,
  jumpSteps,
  matteOf,
  shadowOffset,
  strokeBand,
  styleMargin,
} from './layerStyles'
import { halved } from './halvingBlur'
import { blendIndex } from './styleShaders'
import type { MeshPasses } from './meshPasses'
import { stylePasses, type StylePassName } from './stylePasses'
import { BYTES, formatOf, isFloatFormat, textureIn, type SurfaceFormat } from './surfaceFormat'

/**
 * What a styled layer's look is drawn from, as the engine hands it over: what its source is made
 * of — its pixels' versions, its mask's, where both are placed, the picture's size — and how to
 * draw it.
 */
type StyleJob = {
  /** Changes whenever what `drawSource` would draw does. */
  sourceKey: string
  styles: LayerStyles
  /** The layer's fill opacity: its pixels fade, its styles do not. */
  fill: number
  /** The picture's: a look covers it whole, as the layer's surface does. */
  size: Size
  /**
   * The picture's surfaces' (`SurfaceFormat`): the source and the look are held in it, so a float
   * picture's light past 1 goes through its styles; its colours then in linear light.
   */
  format: SurfaceFormat
  /** The layer's pixels, its mask cut in, into `into` — the picture's corner `margin` pixels in. */
  drawSource: (into: RenderTexture, margin: number) => void
}

/** A shadow's or a glow's matte, blurred, on the level it was blurred at. */
type Matte = { texture: RenderTexture; level: number }

/** What a matte is made from: what the layer leaves bare or the layer, grown, then blurred. */
type MatteSpec = { bare: boolean; dilate: number; sigma: number }

/**
 * One styled layer's look: its composed picture alone, and what it was composed from. What it is
 * drawn from — the source, the distances, the mattes — is borrowed for the drawing and handed back
 * (`spares`): kept per layer, they weighed five pictures a styled layer, 82 MiB at 2048² in bytes
 * and 230 in floats, for a slider that composes again at most a few milliseconds sooner.
 */
type Look = {
  /** What the tree shows in place of the layer's own sprite (`attach`). */
  sprite: Sprite
  output: RenderTexture | null
  /** What `output` was composed from. */
  key: string
}

/** What a look is composed from, borrowed for one drawing (`paint`). */
type Drawing = {
  /** The layer in picture space, with room around it (`styleMargin`). */
  source: RenderTexture
  /** The nearest edge of every pixel of `source`, or null when no style reads it. */
  seeds: RenderTexture | null
  mattes: Map<string, Matte>
  margin: number
}

/**
 * The four effects cut from a blurred matte: whether theirs is what the layer leaves bare, the name
 * the composite reads them by (`u<name>`, `u<name>Matte`, `u<name>Scale`), and whether they are
 * cast by an angle and a distance (`u<name>Offset`).
 */
const MATTED: Readonly<
  Partial<Record<LayerStyleKind, { bare: boolean; name: string; cast: boolean }>>
> = {
  dropShadow: { bare: false, name: 'Drop', cast: true },
  outerGlow: { bare: false, name: 'OuterGlow', cast: false },
  innerShadow: { bare: true, name: 'InnerShadow', cast: true },
  innerGlow: { bare: true, name: 'InnerGlow', cast: false },
}

const matteKey = ({ bare, dilate, sigma }: MatteSpec): string =>
  `${bare ? 'bare' : 'layer'}:${dilate}:${sigma}`

/** The matte each matted effect drawn reads, by kind; two alike share one. */
function mattesOf(styles: LayerStyles): Map<LayerStyleKind, MatteSpec> {
  const specs = new Map<LayerStyleKind, MatteSpec>()
  for (const [kind, style] of drawOrder(styles)) {
    const matted = MATTED[kind]
    if (matted) specs.set(kind, { bare: matted.bare, ...matteOf(style) })
  }
  return specs
}

/**
 * `held` when it is `size` in `format`, else a texture of both and `held` let go. Bytes for what
 * holds no light — a distance's seeds, a matte's coverage.
 */
function sized(
  held: RenderTexture | null,
  size: Size,
  format: SurfaceFormat = BYTES,
): RenderTexture {
  if (held && sameSize(held, size) && formatOf(held) === format) return held
  held?.destroy(true)
  return textureIn(size, format)
}

/** A colour and an opacity as a pass reads them: in linear light on a float picture's. */
const ink = ({ color, opacity }: LayerStyle, linear: boolean): number[] => [
  ...(linear ? linearRgbOf(colourOf(color)) : channelsOfPacked(color)),
  opacity,
]

/**
 * Draws layer styles — the editor's own, on the GPU, Photoshop's six effects: each styled layer's
 * look, its pixels with what is drawn around and over them, into a picture-sized texture of its own
 * that the tree shows in place of the layer, under the layer's blend and opacity (`attach`).
 *
 * In picture space, so a shadow falls the same way however the layer is turned, and a save, a
 * merge and a `.psd` read the very pixels the screen shows. From the layer's source: its pixels,
 * its mask cut in, with room around the picture for what lies past its edge. Then, as the styles
 * need them: the distance of every pixel to the layer's edge (a jump flood), which a stroke and a
 * matte's growth read; the mattes, grown then blurred on a level shrunk until the blur's taps stay
 * a pixel apart; and the composite. Each kept while what made it holds (`Look`).
 */
export class LayerStyler {
  private readonly passes: MeshPasses<StylePassName>
  private readonly looks = new Map<string, Look>()
  private told = false

  constructor(
    renderer: Renderer,
    private readonly onProblem: (error: Error) => void,
  ) {
    this.passes = stylePasses(renderer)
  }

  /**
   * The sprite that shows `layerId`'s look, kept from now on and drawn by the next `paint` — or
   * null when the passes do not compile on this GPU, which is said once: the layer then draws
   * without its styles rather than not at all.
   */
  hold(layerId: string): Sprite | null {
    const failure = this.passes.failure()
    if (failure) {
      if (!this.told) this.onProblem(new Error(`not drawn on this GPU (${failure})`))
      this.told = true
      return null
    }
    const held = this.looks.get(layerId)
    if (held) return held.sprite
    const look: Look = { sprite: new Sprite(), output: null, key: '' }
    this.looks.set(layerId, look)
    return look.sprite
  }

  /** The sprite of a look held, or null. */
  shown(layerId: string): Sprite | null {
    return this.looks.get(layerId)?.sprite ?? null
  }

  /** The look of `layerId` as last painted — the picture a save, a merge and a `.psd` read. */
  picture(layerId: string): RenderTexture | null {
    const look = this.looks.get(layerId)
    return look?.key ? look.output : null
  }

  /** The layers whose look is held. */
  held(): string[] {
    return [...this.looks.keys()]
  }

  /**
   * `layerId`'s look to be drawn again from its source at the next `paint`, whatever the key says:
   * what its sprites show changed in place — a filter's preview, run again into the same texture.
   */
  stale(layerId: string): void {
    const look = this.looks.get(layerId)
    if (look) look.key = ''
  }

  /** Lets go of `layerId`'s look and all it was drawn from: its layer no longer wears a style. */
  forget(layerId: string): void {
    const look = this.looks.get(layerId)
    if (!look) return
    this.looks.delete(layerId)
    look.sprite.destroy()
    look.output?.destroy(true)
    // The last look gone, the spares would sit on the card for nothing.
    if (this.looks.size === 0) this.passes.spares.release()
  }

  dispose(): void {
    for (const id of this.held()) this.forget(id)
    this.passes.dispose()
  }

  /**
   * Draws `layerId`'s look again when what it is composed from changed: its source, the distances
   * and the mattes drawn into textures borrowed from the spares, the look composed, and they handed
   * back — the spares then kept at this drawing's sizes alone (`keepOnly`), what the next drawing
   * of a stroke on this layer asks for again.
   */
  paint(layerId: string, job: StyleJob): void {
    const look = this.looks.get(layerId)
    if (!look) return
    const margin = styleMargin(job.styles)
    const key = `${job.sourceKey}|${margin}|${job.format}|${job.fill}|${JSON.stringify(job.styles)}`
    if (key === look.key) return
    const { spares } = this.passes
    const taken: Size[] = []
    const borrow = (size: Size, format?: SurfaceFormat): RenderTexture => {
      taken.push({ width: size.width, height: size.height })
      return spares.take(size, format)
    }
    const size = { width: job.size.width + 2 * margin, height: job.size.height + 2 * margin }
    const source = borrow(size, job.format)
    job.drawSource(source, margin)
    const reach = distanceReach(job.styles)
    const seeds = reach === 0 ? null : this.flood(source, reach, borrow)
    const specs = mattesOf(job.styles)
    const mattes = new Map<string, Matte>()
    for (const spec of specs.values())
      if (!mattes.has(matteKey(spec)))
        mattes.set(matteKey(spec), this.matte(source, seeds, spec, borrow))
    const output = sized(look.output, job.size, job.format)
    look.output = output
    look.sprite.texture = output
    this.compose(output, { source, seeds, mattes, margin }, job, specs)
    look.key = key
    for (const texture of [source, seeds, ...[...mattes.values()].map(matte => matte.texture)])
      if (texture) spares.give(texture)
    spares.keepOnly(taken)
  }

  /**
   * Every pixel's nearest edge of the layer, by a jump flood: the edge pixels marked, then each
   * pixel takes the nearest its neighbours know, a jump at a time — `log2(reach)` passes over the
   * source, whatever the picture holds.
   */
  private flood(
    source: RenderTexture,
    reach: number,
    borrow: (size: Size) => RenderTexture,
  ): RenderTexture {
    let into = borrow(source)
    let spare = borrow(source)
    this.passes.run('seed', into, { textures: { uSource: source } })
    for (const step of jumpSteps(reach)) {
      this.passes.run('jump', spare, {
        uniforms: { uStep: step },
        textures: { uSource: source, uSeeds: into },
      })
      ;[into, spare] = [spare, into]
    }
    this.passes.spares.give(spare)
    return into
  }

  /**
   * One matte: grown and cut at full size, or at half size already when its blur runs smaller,
   * halved down to the level it is blurred at, then blurred across and down there.
   */
  private matte(
    source: RenderTexture,
    seeds: RenderTexture | null,
    spec: MatteSpec,
    borrow: (size: Size) => RenderTexture,
  ): Matte {
    const plan = blurPlan(spec.sigma)
    const sizes: Size[] = [{ width: source.width, height: source.height }]
    for (let level = 1; level <= plan.level; level += 1)
      sizes.push(halved(sizes[level - 1] ?? source))
    const cut = {
      uniforms: { uDilate: spec.dilate, uInverse: spec.bare ? 1 : 0, uSeeded: seeds ? 1 : 0 },
      textures: { uSource: source, ...(seeds ? { uSeeds: seeds } : {}) },
    }
    let level = plan.level === 0 ? 0 : 1
    let drawn = borrow(sizes[level] ?? source)
    this.passes.run(level === 0 ? 'matte' : 'matteHalf', drawn, cut)
    while (level < plan.level) {
      const smaller = borrow(sizes[level + 1] ?? source)
      this.passes.run('half', smaller, { textures: { uSource: drawn } })
      this.passes.spares.give(drawn)
      drawn = smaller
      level += 1
    }
    if (plan.sigma > 0) this.blur(drawn, plan, borrow)
    return { texture: drawn, level: plan.level }
  }

  /** A Gaussian over `texture`, across into a spare, then down back into it. */
  private blur(
    texture: RenderTexture,
    { sigma, reach }: { sigma: number; reach: number },
    borrow: (size: Size) => RenderTexture,
  ): void {
    const spare = borrow(texture)
    const uniforms = { uSigma: sigma, uReach: reach }
    this.passes.run('gauss', spare, {
      uniforms: { ...uniforms, uAxis: [1, 0] },
      textures: { uSource: texture },
    })
    this.passes.run('gauss', texture, {
      uniforms: { ...uniforms, uAxis: [0, 1] },
      textures: { uSource: spare },
    })
    this.passes.spares.give(spare)
  }

  /** The look itself: the layer's pixels and each effect, in Photoshop's order (`styleShaders`). */
  private compose(
    output: RenderTexture,
    { source, seeds, mattes, margin }: Drawing,
    job: StyleJob,
    specs: ReadonlyMap<LayerStyleKind, MatteSpec>,
  ): void {
    const { styles } = job
    const linear = isFloatFormat(job.format)
    const textures: Record<string, RenderTexture> = { uSource: source }
    if (seeds) textures.uSeeds = seeds
    const uniforms: Record<string, number | number[]> = {
      uMargin: [margin, margin],
      uFill: job.fill,
      uSeeded: seeds ? 1 : 0,
    }
    // Each matte read where the source point falls, its level's scale taken back to the source's.
    for (const [kind, spec] of specs) {
      const style = styles[kind]
      const matted = MATTED[kind]
      const matte = mattes.get(matteKey(spec))
      if (!style || !matted || !matte) continue
      const { name } = matted
      const across = matte.texture.width * 2 ** matte.level
      const down = matte.texture.height * 2 ** matte.level
      textures[`u${name}Matte`] = matte.texture
      uniforms[`u${name}Scale`] = [1 / across, 1 / down]
      uniforms[`u${name}`] = ink(style, linear)
      if (matted.cast) {
        const { x, y } = shadowOffset(style.angle, style.distance)
        uniforms[`u${name}Offset`] = [x, y]
      }
    }
    uniforms.uInnerGlowCentre = styles.innerGlow?.source === 'center' ? 1 : 0
    const stroke = styles.stroke
    if (stroke?.enabled && seeds) {
      const { outside, inside } = strokeBand(stroke)
      uniforms.uStroke = ink(stroke, linear)
      uniforms.uStrokeBand = [outside, inside]
    }
    const overlay = styles.colorOverlay
    if (overlay?.enabled) {
      uniforms.uOverlay = ink(overlay, linear)
      uniforms.uOverlayBlend = blendIndex(overlay.blend)
    }
    this.passes.run('composite', output, { uniforms, textures })
  }
}
