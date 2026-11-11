import { dialSetting, readParams, type AdjustmentParams } from './adjustmentParams'
import { BLEND_MODES } from '@shared/domain/canvasBlend'
import { readFontRef } from '@shared/domain/font'
import { isRecord, oneOf } from '@shared/guards'
import { clamp } from '@shared/numeric'
import type { Point, Size } from '../core/geometry'
import {
  adjustmentKeys,
  ADJUSTMENT_KINDS,
  DEFAULT_CANVAS,
  DEFAULT_LINE_HEIGHT,
  DEFAULT_SHAPE_SIDES,
  DEFAULT_TEXT_SIZE,
  GUIDE_AXES,
  IDENTITY,
  INTENSITY_RANGE,
  isDialKind,
  LAYER_SHAPES,
  TEXT_ALIGNS,
  TEXT_SIDES,
  UNLOCKED,
  type AdjustmentKind,
  type CanvasState,
  type CarriedAdjustments,
  type Guide,
  type GroupIsolation,
  type GroupLayer,
  type Layer,
  type LayerAdjustment,
  type LayerBase,
  type LayerLocks,
  type PathAnchor,
  type PixelLayer,
  type ShapeLayer,
  type ShapeStroke,
  type Slice,
  type Subpath,
  type TextAlong,
  type TextLayer,
  type Transform,
  type VectorPath,
} from './canvasState'
import { allLayers, clampOpacity, isGroup } from './canvasStateTree'
import { readStyles } from './layerStyles'
import { sideCount } from './shapeGeometry'

const GROUP_ISOLATIONS: readonly GroupIsolation[] = ['pass-through', 'isolate']
function reviveGroup(
  source: Record<string, unknown>,
  base: LayerBase,
  seen: Set<string>,
): GroupLayer {
  return {
    ...base,
    kind: 'group',
    children: Array.isArray(source.children) ? reviveLayers(source.children, seen) : [],
    collapsed: source.collapsed === true,
    isolation: oneOf(GROUP_ISOLATIONS, source.isolation, 'pass-through'),
  }
}

function reviveText(source: Record<string, unknown>, base: LayerBase): TextLayer {
  return {
    ...base,
    kind: 'text',
    text: typeof source.text === 'string' ? source.text : '',
    font: readFontRef(source.font),
    size: typeof source.size === 'number' ? source.size : DEFAULT_TEXT_SIZE,
    color: typeof source.color === 'number' ? source.color : 0x000000,
    box: reviveBox(source.box),
    align: oneOf(TEXT_ALIGNS, source.align, 'left'),
    lineHeight: typeof source.lineHeight === 'number' ? source.lineHeight : DEFAULT_LINE_HEIGHT,
    tracking: typeof source.tracking === 'number' ? source.tracking : 0,
    ...reviveIntensity(source.intensity),
    ...reviveAlong(source.along),
  }
}

/** A caption's or a shape's intensity, kept in its range; none, as 0 is, when it is not a number. */
function reviveIntensity(raw: unknown): { intensity?: number } {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw === 0) return {}
  return { intensity: clamp(raw, INTENSITY_RANGE.min, INTENSITY_RANGE.max) }
}

/** A caption's path, kept only when it still has a segment to run along. */
function reviveAlong(raw: unknown): { along?: TextAlong } {
  if (!isRecord(raw)) return {}
  const [subpath] = reviveSubpaths([raw.subpath])
  if (!subpath || subpath.anchors.length < 2) return {}
  return {
    along: {
      subpath,
      offset: typeof raw.offset === 'number' ? raw.offset : 0,
      side: oneOf(TEXT_SIDES, raw.side, 'above'),
    },
  }
}

function reviveShape(source: Record<string, unknown>, base: LayerBase): ShapeLayer {
  const shape = oneOf(LAYER_SHAPES, source.shape, 'rectangle')
  return {
    ...base,
    kind: 'shape',
    shape,
    from: revivePoint(source.from),
    to: revivePoint(source.to),
    // A count out of range, written by hand, becomes the one the ring is drawn with (`sideCount`):
    // the field that edits it then reads what the picture shows.
    sides: typeof source.sides === 'number' ? sideCount(source.sides) : DEFAULT_SHAPE_SIDES,
    fill: typeof source.fill === 'number' ? source.fill : null,
    stroke: reviveStroke(source.stroke),
    ...reviveIntensity(source.intensity),
    ...(shape === 'path' ? { subpaths: reviveSubpaths(source.subpaths) } : {}),
  }
}

/** A handle, or none: anything that is not a point is no handle. */
function reviveHandle(raw: unknown): { x: number; y: number } | null {
  if (!isRecord(raw) || typeof raw.x !== 'number' || typeof raw.y !== 'number') return null
  return { x: raw.x, y: raw.y }
}

function reviveAnchor(raw: unknown): PathAnchor[] {
  if (!isRecord(raw) || typeof raw.x !== 'number' || typeof raw.y !== 'number') return []
  return [
    {
      x: raw.x,
      y: raw.y,
      in: reviveHandle(raw.in),
      out: reviveHandle(raw.out),
      smooth: raw.smooth === true,
    },
  ]
}

/** A path's runs of anchors; one with none is no run, and one closed needs two to join. */
function reviveSubpaths(raw: unknown): Subpath[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap(entry => {
    if (!isRecord(entry) || !Array.isArray(entry.anchors)) return []
    const anchors = entry.anchors.flatMap(reviveAnchor)
    return anchors.length > 0
      ? [{ anchors, closed: entry.closed === true && anchors.length > 1 }]
      : []
  })
}

/** Ids unique across the list, as the layers' are: two paths sharing one would edit together. */
function reviveNamed<T extends { id: string }>(
  raw: unknown,
  revive: (source: Record<string, unknown>, id: string, name: string) => T | null,
): T[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  return raw.flatMap(entry => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || seen.has(entry.id)) return []
    const name = typeof entry.name === 'string' ? entry.name : entry.id
    const revived = revive(entry, entry.id, name)
    if (!revived) return []
    seen.add(entry.id)
    return [revived]
  })
}

const revivePaths = (raw: unknown): VectorPath[] =>
  reviveNamed(raw, (source, id, name) => ({ id, name, subpaths: reviveSubpaths(source.subpaths) }))

/** A slice keeps a size: one of nothing is no picture to cut. */
const reviveSlices = (raw: unknown): Slice[] =>
  reviveNamed(raw, (source, id, name) => {
    const { x, y, width, height } = source
    if (typeof x !== 'number' || typeof y !== 'number') return null
    if (typeof width !== 'number' || typeof height !== 'number') return null
    return width > 0 && height > 0 ? { id, name, x, y, width, height } : null
  })

function reviveBase(source: Record<string, unknown>): LayerBase | null {
  if (typeof source.id !== 'string') return null
  const styles = readStyles(source.styles)
  return {
    id: source.id,
    name: typeof source.name === 'string' ? source.name : source.id,
    visible: source.visible !== false,
    locked: reviveLocks(source.locked),
    opacity: typeof source.opacity === 'number' ? clampOpacity(source.opacity) : 1,
    fillOpacity: typeof source.fillOpacity === 'number' ? clampOpacity(source.fillOpacity) : 1,
    blend: oneOf(BLEND_MODES, source.blend, 'normal'),
    clipped: source.clipped === true,
    transform: reviveTransform(source.transform),
    mask: reviveMask(source.mask),
    ...reviveAdjustments(source, styles !== undefined && source.kind !== 'group'),
    styles,
  }
}

/**
 * A layer's adjustments and their fold, read back: a kind this build does not know dropped, an id
 * met twice kept once — the passes are keyed by it. None on an adjustment layer, a grading itself.
 * `styled`: it wears styles, rows the fold folds too.
 */
function reviveAdjustments(source: Record<string, unknown>, styled: boolean): CarriedAdjustments {
  if (source.kind === 'adjustment') return {}
  const seen = new Set<string>()
  const listed = Array.isArray(source.adjustments) ? source.adjustments : []
  const adjustments = listed.flatMap((raw): LayerAdjustment[] => {
    const kind = isRecord(raw) ? ADJUSTMENT_KINDS.find(one => one === raw.kind) : undefined
    if (!isRecord(raw) || !kind || typeof raw.id !== 'string' || seen.has(raw.id)) return []
    seen.add(raw.id)
    return [
      {
        id: raw.id,
        kind,
        params: readParams(raw.params),
        visible: raw.visible !== false,
        opacity: typeof raw.opacity === 'number' ? clampOpacity(raw.opacity) : 1,
      },
    ]
  })
  return adjustmentKeys(
    { adjustments, adjustmentsFolded: source.adjustmentsFolded === true },
    styled,
  )
}

function reviveLayer(raw: unknown, seen: Set<string>): Layer | null {
  if (!isRecord(raw)) return null
  const source = raw
  const base = reviveBase(source)
  if (!base) return null

  if (source.kind === 'group') return reviveGroup(source, base, seen)
  if (source.kind === 'text') return reviveText(source, base)
  if (source.kind === 'shape') return reviveShape(source, base)

  if (source.kind === 'adjustment') {
    const adjustment = reviveAdjustment(source)
    return { ...base, kind: 'adjustment', adjustment, params: reviveParams(source, adjustment) }
  }

  // No `kind` at all is the pre-groups format, where every layer was a pixel layer.
  return {
    ...base,
    kind: 'pixel',
    fill: typeof source.fill === 'number' ? source.fill : undefined,
    source: typeof source.source === 'string' ? source.source : undefined,
    ...reviveFit(source.fit),
  }
}

/** How a pixel layer's picture is laid: a word it knows, else a rectangle holding a size. */
function reviveFit(raw: unknown): Pick<PixelLayer, 'fit'> {
  if (raw === false || raw === 'fill') return { fit: raw }
  const box = reviveBox(raw)
  return isRecord(raw) && box ? { fit: { ...revivePoint(raw), ...box } } : {}
}

/**
 * `seen` spans the whole file, not one level: every lookup and every edit matches by id across
 * the tree, so two layers sharing one would be renamed, hidden and painted together — and
 * removing "it" would empty the stack the last-layer guard exists to protect.
 */
function reviveLayers(raw: readonly unknown[], seen: Set<string>): Layer[] {
  return raw.flatMap(entry => {
    const layer = reviveLayer(entry, seen)
    if (!layer || seen.has(layer.id)) return []
    seen.add(layer.id)
    return [layer]
  })
}

function reviveLocks(raw: unknown): LayerLocks {
  // One boolean was the whole padlock before: it meant "nothing about this layer moves".
  if (raw === true) return { pixels: true, position: true, alpha: true }
  if (!isRecord(raw)) return UNLOCKED
  return {
    pixels: raw.pixels === true,
    position: raw.position === true,
    alpha: raw.alpha === true,
  }
}

/**
 * What the four kinds a document may have been saved with, before the grading pass existed,
 * became. `levels` and `curves` both graded tone and `colorBalance` graded colour, so each lands on
 * the dial that does its job — a document written by an older build opens showing something, never
 * an empty row. Those layers carried no settings: one that does is today's Levels or Curves.
 */
const RETIRED_ADJUSTMENTS: Readonly<Record<string, AdjustmentKind>> = {
  levels: 'exposure',
  curves: 'contrast',
  hsl: 'saturation',
  colorBalance: 'temperature',
}

function reviveAdjustment(source: Record<string, unknown>): AdjustmentKind {
  const raw = source.adjustment
  if (typeof raw === 'string' && raw in RETIRED_ADJUSTMENTS && source.params === undefined) {
    return RETIRED_ADJUSTMENTS[raw] ?? 'exposure'
  }
  return oneOf(ADJUSTMENT_KINDS, raw, 'exposure')
}

/**
 * A layer's settings. A dial saved before the dials were settings kept its value in `values`,
 * ADS's grading stack, which then wins over the neutral `params` written beside it.
 */
function reviveParams(source: Record<string, unknown>, kind: AdjustmentKind): AdjustmentParams {
  const stacked = isRecord(source.values) ? source.values[kind] : undefined
  if (!isDialKind(kind) || typeof stacked !== 'number') return readParams(source.params)
  const params = isRecord(source.params) ? source.params : {}
  return readParams({ ...params, [kind]: dialSetting(kind, stacked) })
}

/** No box at all is the POINT caption, and a box read back has to hold a size on both axes. */
function reviveBox(raw: unknown): Size | null {
  if (!isRecord(raw)) return null
  const { width, height } = raw
  if (typeof width !== 'number' || typeof height !== 'number') return null

  return width > 0 && height > 0 ? { width, height } : null
}

/** A shape whose two points collapse has no size, which nothing on screen could ever hold. */
function revivePoint(raw: unknown): Point {
  if (!isRecord(raw)) return { x: 0, y: 0 }
  return {
    x: typeof raw.x === 'number' ? raw.x : 0,
    y: typeof raw.y === 'number' ? raw.y : 0,
  }
}

function reviveStroke(raw: unknown): ShapeStroke | null {
  if (!isRecord(raw)) return null
  if (typeof raw.color !== 'number' || typeof raw.width !== 'number') return null
  return { color: raw.color, width: raw.width }
}

function reviveTransform(raw: unknown): Transform {
  if (!isRecord(raw)) return IDENTITY
  const source = raw
  const number = (key: keyof Transform): number =>
    typeof source[key] === 'number' ? source[key] : IDENTITY[key]

  return {
    x: number('x'),
    y: number('y'),
    scaleX: number('scaleX'),
    scaleY: number('scaleY'),
    rotation: number('rotation'),
    skewX: number('skewX'),
    skewY: number('skewY'),
    originX: number('originX'),
    originY: number('originY'),
  }
}

function reviveMask(raw: unknown): { enabled: boolean; linked: boolean } | undefined {
  if (!isRecord(raw)) return undefined
  const source = raw
  return { enabled: source.enabled !== false, linked: source.linked !== false }
}

function reviveGuides(raw: unknown): Guide[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap(entry => {
    if (!isRecord(entry)) return []
    const source = entry
    if (typeof source.id !== 'string' || typeof source.position !== 'number') return []
    return [{ id: source.id, axis: oneOf(GUIDE_AXES, source.axis, 'x'), position: source.position }]
  })
}

/** Unreadable input yields a fresh document: a blank canvas beats an uncaught throw. */
export function deserializeCanvas(raw: string): CanvasState {
  try {
    const source: unknown = JSON.parse(raw)
    if (!isRecord(source)) return DEFAULT_CANVAS
    const layers = Array.isArray(source.layers) ? reviveLayers(source.layers, new Set()) : []
    if (layers.length === 0) return DEFAULT_CANVAS

    const active = source.activeLayerId
    // Paintable, not merely present: a group has no texture of its own, so arming one would
    // swallow every stroke silently.
    const known = allLayers(layers).some(layer => layer.id === active && !isGroup(layer))

    return {
      width: typeof source.width === 'number' ? source.width : DEFAULT_CANVAS.width,
      height: typeof source.height === 'number' ? source.height : DEFAULT_CANVAS.height,
      layers,
      // An id naming no layer would leave the document unpaintable, with no way back.
      activeLayerId:
        known && typeof active === 'string'
          ? active
          : (allLayers(layers).find(layer => !isGroup(layer))?.id ?? null),
      guides: reviveGuides(source.guides),
      paths: revivePaths(source.paths),
      slices: reviveSlices(source.slices),
    }
  } catch {
    return DEFAULT_CANVAS
  }
}
