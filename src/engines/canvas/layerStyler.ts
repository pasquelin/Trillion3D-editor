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

/**
 * A shadow's or a glow's matte, blurred, on the level it was blurred at — `stale` once the source
 * it was cut from was drawn again, and drawn again in its own texture.
 */
type Matte = { texture: RenderTexture; level: number; stale: boolean }

/** What a matte is made from: what the layer leaves bare or the layer, grown, then blurred. */
type MatteSpec = { bare: boolean; dilate: number; sigma: number }

/**
 * One styled layer's look and everything it is drawn from, each part kept while what made it
 * holds: a slider of the stroke's colour composes again, and nothing else.
 */
type Look = {
  /** What the tree shows in place of the layer's own sprite (`attach`). */
  sprite: Sprite
  output: RenderTexture | null
  /** The layer in picture space, with room around it (`styleMargin`). */
  source: RenderTexture | null
  sourceKey: string
  /** The nearest edge of every pixel of `source`, found within `seedsReach` pixels. */
  seeds: RenderTexture | null
  seedsReach: number
  mattes: Map<string, Matte>
  /** What `output` was composed from. */
  key: string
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
    const look: Look = {
      sprite: new Sprite(),
      output: null,
      source: null,
      sourceKey: '',
      seeds: null,
      seedsReach: 0,
      mattes: new Map(),
      key: '',
    }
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
    if (!look) return
    look.sourceKey = ''
    look.key = ''
  }

  /** Lets go of `layerId`'s look and all it was drawn from: its layer no longer wears a style. */
  forget(layerId: string): void {
    const look = this.looks.get(layerId)
    if (!look) return
    this.looks.delete(layerId)
    look.sprite.destroy()
    for (const texture of [look.output, look.source, look.seeds]) texture?.destroy(true)
    for (const matte of look.mattes.values()) matte.texture.destroy(true)
    // The last look gone, the spares would sit on the card for nothing.
    if (this.looks.size === 0) this.passes.spares.release()
  }

  dispose(): void {
    for (const id of this.held()) this.forget(id)
    this.passes.dispose()
  }

  /** Draws `layerId`'s look again — what of it `job` changed, and nothing else. */
  paint(layerId: string, job: StyleJob): void {
    const look = this.looks.get(layerId)
    if (!look) return
    const margin = styleMargin(job.styles)
    const source = this.drawSource(look, job, margin)
    const reach = distanceReach(job.styles)
    if (reach === 0) this.dropSeeds(look)
    else if (reach > look.seedsReach) this.flood(look, source, reach)
    const specs = mattesOf(job.styles)
    this.drawMattes(look, source, specs)
    const key = `${look.sourceKey}|${look.seedsReach}|${job.fill}|${JSON.stringify(job.styles)}`
    if (key === look.key) return
    const output = sized(look.output, job.size, job.format)
    look.output = output
    look.sprite.texture = output
    this.compose(look, { source, output, margin }, job, specs)
    look.key = key
  }

  /**
   * The source, drawn again when what it is drawn from changed, and all that was read off it marked
   * to be drawn again — in the textures it already holds: a stroke on a styled layer changes its
   * pixels at every dab, and a texture allocated per dab is a stall per dab.
   */
  private drawSource(look: Look, job: StyleJob, margin: number): RenderTexture {
    const sourceKey = `${job.sourceKey}|${margin}|${job.format}`
    if (look.source && look.sourceKey === sourceKey) return look.source
    const size = { width: job.size.width + 2 * margin, height: job.size.height + 2 * margin }
    const source = sized(look.source, size, job.format)
    job.drawSource(source, margin)
    look.source = source
    look.sourceKey = sourceKey
    look.seedsReach = 0
    for (const matte of look.mattes.values()) matte.stale = true
    look.key = ''
    return source
  }

  private dropSeeds(look: Look): void {
    look.seeds?.destroy(true)
    look.seeds = null
    look.seedsReach = 0
  }

  /**
   * Every pixel's nearest edge of the layer, by a jump flood: the edge pixels marked, then each
   * pixel takes the nearest its neighbours know, a jump at a time — `log2(reach)` passes over the
   * source, whatever the picture holds.
   */
  private flood(look: Look, source: RenderTexture, reach: number): void {
    let into = sized(look.seeds, source)
    let spare = this.passes.spares.take(source)
    this.passes.run('seed', into, { textures: { uSource: source } })
    for (const step of jumpSteps(reach)) {
      this.passes.run('jump', spare, {
        uniforms: { uStep: step },
        textures: { uSource: source, uSeeds: into },
      })
      ;[into, spare] = [spare, into]
    }
    this.passes.spares.give(spare)
    look.seeds = into
    look.seedsReach = reach
  }

  /**
   * The mattes the styles read, each drawn where it is stale or new — a new one in the texture of
   * one no longer read, as a size slider dragged trades one for the next at every move.
   */
  private drawMattes(
    look: Look,
    source: RenderTexture,
    specs: ReadonlyMap<LayerStyleKind, MatteSpec>,
  ): void {
    const wanted = new Map([...specs.values()].map(spec => [matteKey(spec), spec]))
    const unread: RenderTexture[] = []
    for (const [key, matte] of look.mattes) {
      if (wanted.has(key)) continue
      unread.push(matte.texture)
      look.mattes.delete(key)
    }
    for (const [key, spec] of wanted) {
      const held = look.mattes.get(key)
      if (held && !held.stale) continue
      look.mattes.set(key, this.matte(look, source, spec, held?.texture ?? unread.pop() ?? null))
    }
    for (const texture of unread) texture.destroy(true)
  }

  /**
   * One matte, into `into` when it fits: grown and cut at full size, or at half size already when
   * its blur runs smaller, halved down to the level it is blurred at, then blurred across and down
   * there. The levels between are borrowed.
   */
  private matte(
    look: Look,
    source: RenderTexture,
    spec: MatteSpec,
    into: RenderTexture | null,
  ): Matte {
    const plan = blurPlan(spec.sigma)
    const sizes: Size[] = [{ width: source.width, height: source.height }]
    for (let level = 1; level <= plan.level; level += 1)
      sizes.push(halved(sizes[level - 1] ?? source))
    const size = sizes[plan.level] ?? source
    const texture = sized(into, size)
    const cut = {
      uniforms: {
        uDilate: spec.dilate,
        uInverse: spec.bare ? 1 : 0,
        uSeeded: look.seeds ? 1 : 0,
      },
      textures: { uSource: source, ...(look.seeds ? { uSeeds: look.seeds } : {}) },
    }
    const target = (level: number): RenderTexture =>
      level === plan.level ? texture : this.passes.spares.take(sizes[level] ?? size)
    let level = plan.level === 0 ? 0 : 1
    let drawn = target(level)
    this.passes.run(level === 0 ? 'matte' : 'matteHalf', drawn, cut)
    while (level < plan.level) {
      const smaller = target(level + 1)
      this.passes.run('half', smaller, { textures: { uSource: drawn } })
      this.passes.spares.give(drawn)
      drawn = smaller
      level += 1
    }
    if (plan.sigma > 0) this.blur(texture, plan)
    return { texture, level: plan.level, stale: false }
  }

  /** A Gaussian over `texture`, across into a spare, then down back into it. */
  private blur(texture: RenderTexture, { sigma, reach }: { sigma: number; reach: number }): void {
    const spare = this.passes.spares.take(texture)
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
    look: Look,
    { source, output, margin }: { source: RenderTexture; output: RenderTexture; margin: number },
    job: StyleJob,
    specs: ReadonlyMap<LayerStyleKind, MatteSpec>,
  ): void {
    const { styles } = job
    const linear = isFloatFormat(job.format)
    const textures: Record<string, RenderTexture> = { uSource: source }
    if (look.seeds) textures.uSeeds = look.seeds
    const uniforms: Record<string, number | number[]> = {
      uMargin: [margin, margin],
      uFill: job.fill,
      uSeeded: look.seeds ? 1 : 0,
    }
    // Each matte read where the source point falls, its level's scale taken back to the source's.
    for (const [kind, spec] of specs) {
      const style = styles[kind]
      const matted = MATTED[kind]
      const matte = look.mattes.get(matteKey(spec))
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
    if (stroke?.enabled && look.seeds) {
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
