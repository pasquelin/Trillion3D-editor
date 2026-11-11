import type { CanvasSelection } from './canvasSelection'
import type { Guide, Rect } from './canvasState'
import type { Corners, HandleId } from './handles'
import type { ShapeGeometry } from './shapeGeometry'
import type { Point, Size } from '../core/geometry'
import type { Viewport } from './viewport'
import type { Contour } from './vectorPath'

export const RULER_SIZE = 20

export type OverlayContext = Pick<
  CanvasRenderingContext2D,
  | 'arc'
  | 'beginPath'
  | 'clearRect'
  | 'fill'
  | 'fillRect'
  | 'fillText'
  | 'font'
  | 'lineDashOffset'
  | 'lineTo'
  | 'lineWidth'
  | 'measureText'
  | 'moveTo'
  | 'restore'
  | 'save'
  | 'setLineDash'
  | 'setTransform'
  | 'stroke'
  | 'strokeRect'
  | 'strokeStyle'
  | 'fillStyle'
  | 'textAlign'
  | 'textBaseline'
>

export type OverlayColors = {
  frame: string
  guide: string
  rulerBackground: string
  rulerText: string
  rulerTick: string
  accent: string
  marqueeLight: string
  marqueeDark: string
  gridCell: string
  scrim: string
}

export type BrushMark = { radius: number }

/** One anchor of a path on screen, with its handles, in document units. */
/** An anchor as the overlay draws it: where it is, its handles, and whether it is selected. */
export type AnchorChrome = { at: Point; in: Point | null; out: Point | null; picked: boolean }

/**
 * A vector path as the overlay draws it, in document units: its curves, then — for the one the pen
 * edits — its anchors and handles, the one under the hand lit, and the segment the next press would
 * lay while a subpath is under way.
 */
export type PathChrome = {
  contours: readonly Contour[]
  anchors: readonly AnchorChrome[]
  /** The anchor under the hand, as its place in `anchors`, and the handle when it is one. */
  lit: { anchor: number; end: 'in' | 'out' | null } | null
  next: { from: Point; to: Point } | null
}

/** A slice as the overlay draws it: its box, its name, and whether it is the one being set. */
export type SliceChrome = { rect: Rect; name: string; active: boolean }
export type PendingShape = {
  shape: ShapeGeometry
  fill: string | null
  stroke: { color: string; width: number } | null
}
export type ToolChrome = {
  crop: Rect | null
  textBox: Rect | null
  overflowing: boolean
  handles: Corners | null
  lit: HandleId | null
  pending: PendingShape | null
  selection: CanvasSelection
  /** The region a drag in add, subtract or intersect is carving, ants beside the selection's. */
  marquee: CanvasSelection
  brushMark: BrushMark | null
  /** The line a gradient drag runs along, in document units, until the hand comes up. */
  gradient: { from: Point; to: Point } | null
  /**
   * Where the clone stamp or the healing brush reads, in document units — crosshaired; null with
   * another tool.
   */
  source: Point | null
  /** The vector paths the pen or the text on path tool shows; none with another tool. */
  paths: readonly PathChrome[]
  /** The slices, while the slice tool is armed. */
  slices: readonly SliceChrome[]
}
export type OverlayScene = {
  viewport: Viewport
  host: Size
  document: Size
  showRulers: boolean
  showGuides: boolean
  showGrid: boolean
  resolution: number
  guides: readonly Guide[]
  activeGuideId: string | null
  pointer: Point | null
  colors: OverlayColors
  rulerFont: string
  language: string | undefined
  marching: boolean
  tools: ToolChrome
}

export function line(
  context: OverlayContext,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  context.beginPath()
  context.moveTo(x1, y1)
  context.lineTo(x2, y2)
  context.stroke()
}

/**
 * A line that reads over any picture: a wide light one under a thin dark one. Drawn at the same
 * width, the dark covered the light whole, and a brush ring vanished over dark pixels.
 */
export function twoTone(context: OverlayContext, trace: () => void, colors: OverlayColors): void {
  const width = context.lineWidth
  context.lineWidth = width * 3
  context.strokeStyle = colors.marqueeLight
  trace()
  context.stroke()
  context.lineWidth = width
  context.strokeStyle = colors.marqueeDark
  trace()
  context.stroke()
}

export function ants(
  context: OverlayContext,
  trace: () => void,
  phase: number,
  colors: OverlayColors,
): void {
  context.setLineDash([])
  context.strokeStyle = colors.marqueeLight
  trace()
  context.stroke()
  context.setLineDash([5, 4])
  context.lineDashOffset = -phase
  context.strokeStyle = colors.marqueeDark
  trace()
  context.stroke()
  context.setLineDash([])
  context.lineDashOffset = 0
}

export function antPhase(time: number): number {
  return ((time % 500) / 500) * 9
}
