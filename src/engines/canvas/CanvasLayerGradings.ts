import {
  AlphaFilter,
  ColorBlend,
  ColorBurnBlend,
  ColorDodgeBlend,
  Container,
  DarkenBlend,
  DifferenceBlend,
  DivideBlend,
  ExclusionBlend,
  HardLightBlend,
  HardMixBlend,
  LightenBlend,
  LinearBurnBlend,
  LinearDodgeBlend,
  LinearLightBlend,
  LuminosityBlend,
  MaskFilter,
  OverlayBlend,
  PinLightBlend,
  RenderTexture,
  SaturationBlend,
  SoftLightBlend,
  SubtractBlend,
  VividLightBlend,
  type Filter,
  type Texture,
} from 'pixi.js'
import type { BlendMode } from '@shared/domain/canvasBlend'
import { adjustmentsOf, type AdjustmentKind, type Layer, type LayerAdjustment } from './canvasState'
import { BLEND_BY_MODE } from './canvasEngineSupport1'
import { drawnApart, maskKey } from './compositor'
import { copyOf, hangPasses } from './canvasEngineSupport2'
import { HueBlend } from './hueBlend'
import { hasStyles } from './layerStyles'
import { gradingFor, type LayerGrading } from './layerFilters'
import { CanvasLayerTree } from './CanvasLayerTree'

/**
 * Something the engine holds for a node it draws — an adjustment's pass, the node a layer is
 * drawn apart in, a mask's pass, a group's fade — and the sweep that last touched it: whatever a
 * sweep did not touch left the stack, or stopped being drawn so (`reconcile`, `sweepOut`).
 */
type Held<T> = T & { seen: number }

/** An adjustment's pass, and the kind it was built for: a pass draws one kind and no other. */
type Grading = Held<{ kind: AdjustmentKind; filter: LayerGrading }>

/** Where an adjustment's pass is kept: under its layer too, so two layers never share one. */
const gradingKey = (layerId: string, adjustmentId: string): string => `${layerId}/${adjustmentId}`

/** A pass drawn in one of the GPU's own blends: what its output takes as it is laid. */
const laidIn = (mode: BlendMode) => () =>
  Object.assign(new AlphaFilter(), { blendMode: BLEND_BY_MODE[mode] })

/**
 * The pass that lays a node's composite over what is under it in each blend: none for normal, a
 * neutral pass drawn in the GPU's own blend for the two Pixi draws so, and for the others Pixi's
 * own blend filters, which read what is under the node — the very passes Pixi lays a sprite of
 * that blend with. Every mode is here, so one added and not drawn fails to compile.
 */
const BLEND_PASSES: Readonly<Record<BlendMode, (() => Filter) | null>> = {
  normal: null,
  multiply: laidIn('multiply'),
  screen: laidIn('screen'),
  darken: () => new DarkenBlend(),
  'color-burn': () => new ColorBurnBlend(),
  'linear-burn': () => new LinearBurnBlend(),
  lighten: () => new LightenBlend(),
  'color-dodge': () => new ColorDodgeBlend(),
  'linear-dodge': () => new LinearDodgeBlend(),
  overlay: () => new OverlayBlend(),
  'soft-light': () => new SoftLightBlend(),
  'hard-light': () => new HardLightBlend(),
  'vivid-light': () => new VividLightBlend(),
  'linear-light': () => new LinearLightBlend(),
  'pin-light': () => new PinLightBlend(),
  'hard-mix': () => new HardMixBlend(),
  difference: () => new DifferenceBlend(),
  exclusion: () => new ExclusionBlend(),
  subtract: () => new SubtractBlend(),
  divide: () => new DivideBlend(),
  hue: () => new HueBlend(),
  saturation: () => new SaturationBlend(),
  color: () => new ColorBlend(),
  luminosity: () => new LuminosityBlend(),
}

/** What the node of a layer drawn apart is called in the scene: a handle for tests, never shown. */
const holderLabel = (layerId: string): string => `${layerId}:apart`

/**
 * The adjustments of each layer, made real: one pass per adjustment, in the order they grade, so
 * they grade that layer and nothing else of the picture. A merge and a `.psd`'s layers read the
 * layer through the same passes (`gradedPixels`), so what they keep is what the screen shows.
 *
 * Pixi lays a node that carries a pass as `normal`, whatever its blend: inside the pass, a sprite's
 * blend reads the pass's empty texture, not the stack — and a mask is such a pass. So a layer with
 * an adjustment, or in another blend than normal under a mask or a clip, is drawn in a node of its
 * own (`apartHolder`, `drawnApart`), around its clip, its sprite laid normal inside it; the node's
 * passes are its mask, its adjustments, then its blend, reading what is under the node
 * (`BLEND_PASSES`). A group composited offscreen takes its blend the same way.
 */
export abstract class CanvasLayerGradings extends CanvasLayerTree {
  private readonly gradings = new Map<string, Grading>()

  /** The node each layer drawn apart is in, by layer (`apartHolder`). */
  private readonly holders = new Map<string, Held<{ node: Container }>>()

  /** The pass cutting each layer drawn apart by its mask, by layer (`maskPassOf`). */
  private readonly maskPasses = new Map<string, Held<{ pass: MaskFilter }>>()

  /** The pass fading each faded group's composite, by group (`fadeOf`). */
  private readonly fades = new Map<string, Held<{ pass: AlphaFilter }>>()

  /** Built on the first isolated group, and only then (`isolationPass`). */
  private isolation: AlphaFilter | null = null

  /** One pass per blend, shared by every node that blends so: a pass holds no node's state. */
  private readonly blendPasses = new Map<BlendMode, Filter>()

  /** Which sweep of `reconcile` this is: what the layers touch while they sync is kept. */
  private sweep = 0

  /**
   * Whether adjustments can be drawn into pixels here — by a merge, a flatten, a `.psd`, the wand's
   * read: their passes are GLSL ES 3.00, which WebGL 2 alone compiles, as the strokes' blends
   * (`strokeBlends`). Unknown until the renderer is up, and then allowed: nothing is drawn yet,
   * and a refusal read then would grey the menus and skip a redo for a page that may well have it.
   */
  gradesPixels(): boolean {
    return !this.app || this.strokeBlends
  }

  /**
   * The passes of a layer's adjustments, shown ones only, in the order they grade: each built the
   * first time, its uniforms written only when its settings or its opacity change.
   */
  protected gradingsOf(layer: Layer): LayerGrading[] {
    return adjustmentsOf(layer).flatMap(adjustment => {
      if (!adjustment.visible) return []
      const pass = this.passOf(layer.id, adjustment)
      pass.gradeLayer(adjustment)
      pass.mixAmount(adjustment.opacity)
      return [pass]
    })
  }

  /**
   * `map`'s entry for `key`, made the first time — or again, should `fits` turn the held one down —
   * and marked as this sweep's: what no sweep touches leaves (`sweepOut`).
   */
  private touched<T>(
    map: Map<string, Held<T>>,
    key: string,
    make: () => T,
    fits: (held: T) => boolean = () => true,
    destroy?: (held: T) => void,
  ): Held<T> {
    const was = map.get(key)
    const kept = was && fits(was) ? was : null
    if (was && !kept) destroy?.(was)
    // Set only when made: a drag sweeps sixty times a second over what it already holds.
    const held = kept ?? { ...make(), seen: 0 }
    if (!kept) map.set(key, held)
    held.seen = this.sweep
    return held
  }

  /** What the last sweep did not touch in `map`, destroyed and let go. */
  private sweepOut<T>(map: Map<string, Held<T>>, destroy: (held: T) => void): void {
    for (const [key, held] of map) {
      if (held.seen === this.sweep) continue
      destroy(held)
      map.delete(key)
    }
  }

  /** A pass draws one kind and no other: one of another kind is built again. */
  private passOf(layerId: string, adjustment: LayerAdjustment): LayerGrading {
    return this.touched(
      this.gradings,
      gradingKey(layerId, adjustment.id),
      () => ({
        kind: adjustment.kind,
        filter: gradingFor(adjustment.kind, this.linear),
      }),
      held => held.kind === adjustment.kind,
      held => held.filter.destroy(),
    ).filter
  }

  /** The pass that lays a node's composite over what is under it in `mode`; none for normal. */
  protected blendPassOf(mode: BlendMode): Filter | null {
    const make = BLEND_PASSES[mode]
    if (!make) return null
    const held = this.blendPasses.get(mode) ?? make()
    this.blendPasses.set(mode, held)
    return held
  }

  /**
   * What a layer that draws is laid with: nothing while it is not drawn apart — its sprite then
   * blends itself, cut by its own mask — else, on the node it is in, its mask, its adjustments,
   * then its blend, its sprite laid normal inside. A styled layer's look holds its mask and its
   * adjustments (`LayerStyler`), whose passes it is drawn through and are kept for it: only its
   * blend is left to its node. What its sprite's own blend is to be.
   */
  protected hangLayerPasses(layer: Layer): BlendMode {
    const styled = hasStyles(layer)
    const gradings = this.gradingsOf(layer)
    if (!drawnApart(layer)) return layer.blend
    const mask = !styled && layer.mask?.enabled ? this.maskPassOf(layer.id) : null
    const blend = this.blendPassOf(layer.blend)
    const passes = [...(mask ? [mask] : []), ...(styled ? [] : gradings), ...(blend ? [blend] : [])]
    hangPasses(this.apartHolder(layer.id), passes)
    return 'normal'
  }

  /**
   * The pass that cuts a layer drawn apart by its mask: Pixi's own mask pass, on the mask's
   * sprite, hung first on the layer's node rather than nested under its clip. None before the
   * mask's surface exists.
   */
  private maskPassOf(layerId: string): MaskFilter | null {
    const sprite = this.surfaces.get(maskKey(layerId))?.sprite
    if (!sprite) return null
    const { pass } = this.touched(this.maskPasses, layerId, () => ({
      pass: new MaskFilter({ sprite }),
    }))
    if (pass.sprite !== sprite) pass.setSprite(sprite)
    return pass
  }

  /**
   * The pass that fades a group's composite to its opacity — one, after its adjustments, before
   * its blend (`syncGroup`) — or null at full opacity, where the sweep lets it go.
   */
  protected fadeOf(group: Layer): AlphaFilter | null {
    if (group.opacity >= 1) return null
    const { pass } = this.touched(this.fades, group.id, () => ({ pass: new AlphaFilter() }))
    pass.alpha = group.opacity
    return pass
  }

  /**
   * The neutral pass an isolated group composites on itself with: one per engine, shared by every
   * isolated group — a filter carries no per-object state —, built on the first, let go with the
   * engine (`disposeGradings`). Most documents never hold one.
   */
  protected isolationPass(): AlphaFilter {
    this.isolation ??= new AlphaFilter()
    return this.isolation
  }

  protected apartHolder(layerId: string): Container {
    const make = () => ({ node: new Container({ label: holderLabel(layerId) }) })
    return this.touched(this.holders, layerId, make).node
  }

  /**
   * Every layer syncs in `super.reconcile`, touching the passes and the node it is drawn with: what
   * none touched left with its adjustment, its mask or its layer, or stopped showing — its sprite
   * is drawn without it now. Swept over what is held, never over the stack: a drag reconciles
   * sixty times a second, and most pictures hold nothing here.
   */
  protected reconcile(): void {
    this.sweep += 1
    super.reconcile()
    this.dropUnseen()
  }

  /** Every pass and node let go, the engine going down: a tone table's texture with its pass. */
  protected disposeGradings(): void {
    // A sweep nothing touches: every one held is unseen.
    this.sweep += 1
    this.dropUnseen()
    for (const pass of this.blendPasses.values()) pass.destroy()
    this.blendPasses.clear()
    this.isolation?.destroy()
    this.isolation = null
  }

  /** What the last sweep did not touch, destroyed and let go. */
  private dropUnseen(): void {
    this.sweepOut(this.gradings, held => held.filter.destroy())
    this.sweepOut(this.holders, held => {
      // Emptied first: its sprite lives on without it.
      held.node.removeChildren()
      held.node.destroy()
    })
    this.sweepOut(this.maskPasses, held => held.pass.destroy())
    this.sweepOut(this.fades, held => held.pass.destroy())
  }

  /**
   * `texture` — a layer's pixels, or the same with its mask cut in — graded by the layer's shown
   * adjustments, in a texture of its own the caller frees; null when none shows. A grading reads
   * each pixel alone and keeps its alpha, so before or after the mask cuts it comes to the same.
   * Its passes compile on WebGL 2 alone: whoever asks has read `gradeRefusal` first — the rules of
   * an edit, the wand, a `.psd`.
   */
  protected gradedPixels(layer: Layer, texture: Texture): RenderTexture | null {
    const renderer = this.app?.renderer
    const passes = this.gradingsOf(layer)
    if (!renderer || passes.length === 0) return null
    return copyOf(renderer, texture, carried => {
      carried.filters = passes
    })
  }
}
