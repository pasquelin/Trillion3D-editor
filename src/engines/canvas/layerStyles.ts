import { BLEND_MODES } from '@shared/domain/canvasBlend'
import { colourOf } from '@shared/domain/color'
import { isRecord, oneOf, readBoolean, readNumber } from '@shared/guards'
import { bound, clamp } from '@shared/numeric'
import type {
  GlowSource,
  Layer,
  LayerStyle,
  LayerStyleKind,
  LayerStyles,
  StrokePosition,
} from './canvasLayers'
import { holdsPixels } from './canvasState'

/**
 * Layer styles as plain data and arithmetic: their defaults and ranges, the order they are drawn
 * in, and what the GPU passes that draw them are planned from (`layerStyler.ts`) — how far an
 * effect reaches, how hard its matte is grown, how much it is blurred and at which scale. No Pixi:
 * the panel, the actions and the file read this too.
 */

/** A setting of a style, every one but its switch. */
export type StyleField = Exclude<keyof LayerStyle, 'enabled'>

/** Photoshop's list, the topmost effect first: what the panel and the menu show, in that order. */
export const STYLE_KINDS: readonly LayerStyleKind[] = [
  'stroke',
  'innerShadow',
  'innerGlow',
  'colorOverlay',
  'outerGlow',
  'dropShadow',
]

/** The settings each kind reads, in the order its section shows them. */
export const STYLE_FIELDS: Record<LayerStyleKind, readonly StyleField[]> = {
  dropShadow: ['color', 'opacity', 'angle', 'distance', 'spread', 'size'],
  innerShadow: ['color', 'opacity', 'angle', 'distance', 'spread', 'size'],
  outerGlow: ['color', 'opacity', 'spread', 'size'],
  innerGlow: ['color', 'opacity', 'source', 'spread', 'size'],
  stroke: ['size', 'position', 'color', 'opacity'],
  colorOverlay: ['color', 'blend', 'opacity'],
}

export const STROKE_POSITIONS: readonly StrokePosition[] = ['outside', 'inside', 'center']

export const GLOW_SOURCES: readonly GlowSource[] = ['edge', 'center']

/** What each number may be, whoever sets it: the actions, the sliders, a file read back. */
export const STYLE_RANGE = {
  opacity: { min: 0, max: 1 },
  angle: { min: -180, max: 180 },
  distance: { min: 0, max: 1000 },
  spread: { min: 0, max: 1 },
  size: { min: 0, max: 250 },
  /** A stroke of no width draws nothing: it starts at one pixel. */
  strokeSize: { min: 1, max: 250 },
}

/** A number a style holds. */
export type StyleNumber = 'opacity' | 'angle' | 'distance' | 'spread' | 'size'

/** The range `field` of a style of `kind` is held to: a stroke's size starts at a pixel. */
export const styleRange = (
  kind: LayerStyleKind,
  field: StyleNumber,
): { min: number; max: number } =>
  field === 'size' && kind === 'stroke' ? STYLE_RANGE.strokeSize : STYLE_RANGE[field]

/** What a field another kind reads rests at. */
const NEUTRAL: LayerStyle = {
  enabled: true,
  color: 0x000000,
  opacity: 1,
  angle: 120,
  distance: 0,
  spread: 0,
  size: 0,
  position: 'outside',
  source: 'edge',
  blend: 'normal',
}

/** Photoshop's own starting points: a shadow cast down and right, a pale glow, a thin stroke. */
const DEFAULTS: Record<LayerStyleKind, Partial<LayerStyle>> = {
  dropShadow: { opacity: 0.75, distance: 5, size: 5 },
  innerShadow: { opacity: 0.75, distance: 5, size: 5 },
  outerGlow: { color: 0xffffbe, opacity: 0.75, size: 5 },
  innerGlow: { color: 0xffffbe, opacity: 0.75, size: 5 },
  stroke: { size: 3 },
  colorOverlay: { color: 0xff0000 },
}

/** A style of `kind` as it is added, switched on. */
export const defaultStyle = (kind: LayerStyleKind): LayerStyle => ({
  ...NEUTRAL,
  ...DEFAULTS[kind],
})

const packed = (raw: unknown, fallback: number): number =>
  typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 0xffffff ? raw : fallback

/** A style read from anything — a file, a call laid over what it was — each field held to its range. */
function readStyle(kind: LayerStyleKind, source: Record<string, unknown>): LayerStyle {
  const base = defaultStyle(kind)
  const number = (field: StyleNumber): number =>
    bound(readNumber(source, field, base[field]), styleRange(kind, field))
  return {
    enabled: readBoolean(source, 'enabled', base.enabled),
    color: packed(source.color, base.color),
    opacity: number('opacity'),
    angle: number('angle'),
    distance: number('distance'),
    spread: number('spread'),
    size: number('size'),
    position: oneOf(STROKE_POSITIONS, source.position, base.position),
    source: oneOf(GLOW_SOURCES, source.source, base.source),
    blend: oneOf(BLEND_MODES, source.blend, base.blend),
  }
}

/** A layer's styles as a `.ora` keeps them, or none when it kept none worth reading. */
export function readStyles(raw: unknown): LayerStyles | undefined {
  if (!isRecord(raw)) return undefined
  const styles: LayerStyles = {}
  for (const kind of STYLE_KINDS) {
    const one = raw[kind]
    if (isRecord(one)) styles[kind] = readStyle(kind, one)
  }
  return Object.keys(styles).length > 0 ? styles : undefined
}

/** `kind` on `styles` with `given` laid over it — over its defaults when it has none yet. */
export function styleWith(
  styles: LayerStyles | undefined,
  kind: LayerStyleKind,
  given: Partial<LayerStyle>,
): LayerStyles {
  return {
    ...styles,
    [kind]: readStyle(kind, { ...(styles?.[kind] ?? defaultStyle(kind)), ...given }),
  }
}

/** `styles` without `kind`, or nothing once none is left. */
export function stylesWithout(
  styles: LayerStyles | undefined,
  kind: LayerStyleKind,
): LayerStyles | undefined {
  const kept = Object.fromEntries(heldStyles(styles).filter(([one]) => one !== kind))
  return Object.keys(kept).length > 0 ? kept : undefined
}

/** A kind and the style a layer holds of it. */
type Held = [LayerStyleKind, LayerStyle]

/** The styles a layer holds, in the panel's order. */
export const heldStyles = (styles: LayerStyles | undefined): Held[] =>
  STYLE_KINDS.flatMap(kind => {
    const style = styles?.[kind]
    return style ? [[kind, style] satisfies Held] : []
  })

/** The styles drawn — held and switched on — bottom first, the order the composite lays them in. */
export const drawOrder = (styles: LayerStyles | undefined): Held[] =>
  heldStyles(styles)
    .filter(([, style]) => style.enabled)
    .reverse()

/**
 * The styles a layer draws, bottom first: none on one with no pixels of its own (a group, an
 * adjustment), whatever a file gave it.
 */
export const drawnStyles = (layer: Layer): Held[] =>
  holdsPixels(layer) ? drawOrder(layer.styles) : []

/** Whether a layer draws any style: one with pixels of its own, one style switched on at least. */
export const hasStyles = (layer: Layer): boolean => drawnStyles(layer).length > 0

/**
 * `styles` at `factor` times their size — the picture resampled: how far a shadow falls and
 * spreads, a glow's reach, a stroke's width follow its pixels, each held to its range.
 */
export function scaledStyles(styles: LayerStyles, factor: number): LayerStyles {
  return Object.fromEntries(
    heldStyles(styles).map(([kind, style]) => [
      kind,
      {
        ...style,
        size: bound(style.size * factor, styleRange(kind, 'size')),
        distance: bound(style.distance * factor, STYLE_RANGE.distance),
      },
    ]),
  )
}

/**
 * Where a shadow falls, in picture pixels, for light coming from `angle` degrees — Photoshop's
 * convention: 0 lights from the right, 90 from above, the shadow cast the other way, y down.
 */
export function shadowOffset(angle: number, distance: number): { x: number; y: number } {
  const radians = (angle * Math.PI) / 180
  return { x: -Math.cos(radians) * distance, y: Math.sin(radians) * distance }
}

/**
 * A shadow's or a glow's matte: the layer's edge grown by `dilate` pixels, hard, then blurred by a
 * Gaussian of deviation `sigma` — Photoshop's spread is the share of the size grown, the rest
 * blurred, and its size is the reach of a CSS blur of that radius (its own « Copy CSS »), half of
 * which is the deviation.
 */
export function matteOf(style: Pick<LayerStyle, 'size' | 'spread'>): {
  dilate: number
  sigma: number
} {
  return { dilate: style.size * style.spread, sigma: (style.size * (1 - style.spread)) / 2 }
}

/** The deviation a blur keeps at the scale it runs at, in that scale's pixels: two to four. */
const LEVEL_SIGMA = 2

/** The smallest scale a matte is blurred at: 1/64, which a 250-pixel shadow does not reach. */
const MAX_LEVEL = 6

/**
 * Where a blur of `sigma` picture pixels runs, so its taps stay a pixel apart whatever its size:
 * on the matte halved `level` times, with `sigma` left to blur there. A wide blur on the full
 * picture would need hundreds of taps or taps spread apart, which combs; halving it first costs a
 * quarter each time. What halving and growing back already blur — the 2×2 boxes, (4^L − 1) / 12,
 * and the bilinear tent of 2^L, (2^L)² / 6 — is taken off, so the whole spreads as asked.
 */
export function blurPlan(sigma: number): { level: number; sigma: number } {
  if (sigma <= 0) return { level: 0, sigma: 0 }
  const level = clamp(Math.floor(Math.log2(sigma / LEVEL_SIGMA)), 0, MAX_LEVEL)
  const scale = 2 ** level
  const already = level === 0 ? 0 : (4 ** level - 1) / 12 + (scale * scale) / 6
  return { level, sigma: Math.sqrt(Math.max(sigma * sigma - already, 0)) / scale }
}

/** How many taps a blur of `sigma` takes on each side: three deviations hold all but a hundredth. */
export const blurRadius = (sigma: number): number => Math.ceil(3 * sigma)

/**
 * How far from the layer's pixels its effects can reach — a shadow cast, a glow blurred, a stroke
 * drawn out: the room the styles' source is drawn with past the picture, and what a `.psd` record
 * of the look covers past the layer.
 */
export function styleReach(styles: LayerStyles | undefined): number {
  return drawOrder(styles).reduce((far, [kind, style]) => {
    if (kind === 'colorOverlay') return far
    if (kind === 'stroke') return Math.max(far, style.size + 2)
    const { dilate, sigma } = matteOf(style)
    const cast = kind === 'dropShadow' || kind === 'innerShadow' ? style.distance : 0
    return Math.max(far, cast + dilate + 3 * sigma + 2)
  }, 0)
}

/** The room drawn around the picture, rounded up so a slider dragged does not reallocate it. */
const MARGIN_STEP = 16

/** Past this, what lies outside the frame casts nothing into it: a layer rarely sits that far out. */
const MAX_MARGIN = 512

export const styleMargin = (styles: LayerStyles | undefined): number =>
  Math.min(MAX_MARGIN, Math.ceil(styleReach(styles) / MARGIN_STEP) * MARGIN_STEP)

/**
 * How far from the layer's edge a style needs to know the distance to it: a stroke's width (half
 * of it each side, centred), a matte's growth. Zero when none does, and the distances are skipped.
 */
export function distanceReach(styles: LayerStyles | undefined): number {
  return drawOrder(styles).reduce((far, [kind, style]) => {
    if (kind === 'colorOverlay') return far
    if (kind === 'stroke')
      return Math.max(far, Math.ceil(style.position === 'center' ? style.size / 2 : style.size) + 2)
    const { dilate } = matteOf(style)
    return dilate > 0 ? Math.max(far, Math.ceil(dilate) + 2) : far
  }, 0)
}

/**
 * The jumps of a jump flood that finds every edge within `reach` pixels: halving from the power of
 * two past it down to one, then one more single step, which mends the few the long jumps missed.
 */
export function jumpSteps(reach: number): number[] {
  if (reach <= 0) return []
  const steps: number[] = []
  for (let step = 2 ** Math.ceil(Math.log2(reach + 1)) / 2; step >= 1; step /= 2) steps.push(step)
  return [...steps, 1]
}

/** How far a stroke reaches past the edge and within it, in picture pixels. */
export function strokeBand(style: Pick<LayerStyle, 'size' | 'position'>): {
  outside: number
  inside: number
} {
  if (style.position === 'outside') return { outside: style.size, inside: 0 }
  if (style.position === 'inside') return { outside: 0, inside: style.size }
  return { outside: style.size / 2, inside: style.size / 2 }
}

/** A layer's styles as an agent reads them: each kind with its switch and the settings it reads. */
export function stylesReport(styles: LayerStyles | undefined): Record<string, unknown> {
  return Object.fromEntries(
    heldStyles(styles).map(([kind, style]) => {
      const fields = STYLE_FIELDS[kind].map(field => [
        field,
        field === 'color' ? colourOf(style.color) : style[field],
      ])
      return [kind, { enabled: style.enabled, ...Object.fromEntries(fields) }]
    }),
  )
}
