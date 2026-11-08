import { clamp } from '@shared/numeric'
import {
  holdsPixels,
  isGroup,
  isRedrawn,
  sided,
  type CanvasState,
  type Layer,
  type Rect,
  type Transform,
} from './canvasState'
import { maskKey } from './compositor'
import {
  anchoredAt,
  applyTo,
  compose,
  invert,
  isShift,
  layerMatrix,
  mapRect,
  NO_MAP,
  shiftBy,
  transformOf,
  type Affine,
} from './layerSpace'
import type { Point, Size } from '../core/geometry'
import { coveredBy } from './tiles'

/**
 * Where each surface's old texels land in its new texture, by surface key — a layer's id, or its
 * mask's: what the engine recuts every surface by when the frame changes (`resurface`).
 */
export type Carries = ReadonlyMap<string, Affine>

/** The document moved onto a new frame: each layer's new place, and how its pixels follow. */
type Reframed = { layers: Layer[]; carries: Carries }

/** What a float drifts by through a few compositions: far below a pixel, far above noise. */
const DRIFT = 1e-6

const CORNER: Point = { x: 0, y: 0 }

/**
 * The frame moved onto `frame` — a rectangle of the old document, which a crop keeps and a canvas
 * resized grows or shrinks from its top-left corner — with everything seen inside it staying
 * exactly where it is seen.
 *
 * A surface is document-sized, so each one is recut to the new size. WHERE it is recut is chosen
 * per surface rather than at the frame's corner: a layer that was moved, or that hangs in a moved,
 * turned or scaled group, shows another part of its own pixels inside the frame, and cutting at
 * the corner lost what it showed. The first of three answers that keeps all of it wins:
 *
 * 1. Where its level's space goes (`kept`): the layer keeps every field, the pivot's place aside.
 * 2. Another whole-pixel offset: its pixels copied exactly, its place solved to land them back.
 * 3. Drawn as seen, in the frame's own axes: a layer turned or shrunk inside the frame shows more
 *    of its pixels than a frame-sized surface holds any other way. Resampled once, the way the
 *    screen samples it already.
 *
 * A group holds no pixels and keeps its place — unless a mask that stays where it was painted
 * (unlinked) hangs in it: that mask has no transform to follow with, so its group's space has to.
 *
 * Each layer's new own map is `kept⁻¹ ∘ own ∘ pull` — `kept` takes its level's new space back to
 * the old one, `pull` its new texels back to the old ones — so every texel lands in the new
 * document where the old one showed it, less the frame's corner.
 */
export function reframed(state: CanvasState, frame: Rect): Reframed {
  const before: Size = { width: state.width, height: state.height }
  const after: Size = { width: sided(frame.width), height: sided(frame.height) }
  const shown: Rect = { x: frame.x, y: frame.y, ...after }
  /** Old document to new: the frame's corner becomes the origin. */
  const into = shiftBy(-frame.x, -frame.y)
  const carries = new Map<string, Affine>()

  /** The old texels a surface drawn by `drawn` shows inside the frame, whole; null for none. */
  const seenOf = (drawn: Affine): Rect | null => {
    const back = invert(drawn)
    if (!back) return null
    // Whole texels, as a sampler reads them: one straddling the edge is one the frame shows.
    const seen = coveredBy(mapRect(back, shown), before, DRIFT)
    return seen.width > 0 && seen.height > 0 ? seen : null
  }

  /** Whether `pull` copies whole texels and its new surface holds every one of `seen`. */
  const keepsAll = (pull: Affine, seen: Rect): boolean =>
    isShift(pull) &&
    Number.isInteger(pull.tx) &&
    Number.isInteger(pull.ty) &&
    seen.x >= pull.tx &&
    seen.y >= pull.ty &&
    seen.x + seen.width <= pull.tx + after.width &&
    seen.y + seen.height <= pull.ty + after.height

  /** The whole-pixel offset nearest `near` whose surface holds `seen`; null when none can. */
  const offsetFor = (seen: Rect, near: Point): Affine | null => {
    const axis = (from: number, span: number, side: number, wanted: number): number | null =>
      span > side ? null : clamp(Math.round(wanted), from + span - side, from)
    const x = axis(seen.x, seen.width, after.width, near.x)
    const y = axis(seen.y, seen.height, after.height, near.y)
    return x === null || y === null ? null : shiftBy(x, y)
  }

  /** How a surface drawn by `drawn` is recut, `kept` first: the three answers above. */
  const pullFor = (drawn: Affine, kept: Affine): Affine => {
    const seen = seenOf(drawn)
    if (!seen || keepsAll(kept, seen)) return kept
    return offsetFor(seen, applyTo(kept, CORNER)) ?? invert(compose(into, drawn)) ?? kept
  }

  const pullOf = (layer: Layer, drawn: Affine, kept: Affine): Affine => {
    if (isGroup(layer)) return layer.children.some(staysPainted) ? pullFor(drawn, kept) : kept
    if (!holdsPixels(layer)) return kept
    // A caption or a shape is drawn again from its state, at its own place: nothing is carried.
    return isRedrawn(layer) ? NO_MAP : pullFor(drawn, kept)
  }

  const walk = (layers: readonly Layer[], level: Affine, kept: Affine): Layer[] => {
    const back = invert(kept)
    return layers.map(layer => {
      const own = layerMatrix(layer.transform, before)
      const drawn = compose(level, own)
      const pull = pullOf(layer, drawn, kept)
      if (holdsPixels(layer)) {
        carries.set(layer.id, invert(pull) ?? NO_MAP)
        // A linked mask is placed by the layer's own transform, so it is recut as the pixels are;
        // an unlinked one by its level's alone.
        if (layer.mask)
          carries.set(maskKey(layer.id), invert(layer.mask.linked ? pull : kept) ?? NO_MAP)
      }
      const transform = back
        ? settled(layer.transform, compose(back, compose(own, pull)), after)
        : layer.transform
      const placed = { ...layer, transform }
      return isGroup(placed) ? { ...placed, children: walk(placed.children, drawn, pull) } : placed
    })
  }

  return { layers: walk(state.layers, NO_MAP, shiftBy(frame.x, frame.y)), carries }
}

/** A mask that stays where it was painted: its group's space is the only place it has. */
const staysPainted = (layer: Layer): boolean =>
  holdsPixels(layer) && layer.mask !== undefined && !layer.mask.linked

/**
 * The transform that draws `matrix` against `box`. Only `x`/`y` move while the turn, the scales
 * and the skews are what they were — the usual case, which keeps every field the panel shows.
 */
function settled(transform: Transform, matrix: Affine, box: Size): Transform {
  const own = layerMatrix(transform, box)
  const same =
    Math.abs(own.a - matrix.a) < DRIFT &&
    Math.abs(own.b - matrix.b) < DRIFT &&
    Math.abs(own.c - matrix.c) < DRIFT &&
    Math.abs(own.d - matrix.d) < DRIFT
  return same
    ? anchoredAt(transform, box, CORNER, applyTo(matrix, CORNER))
    : transformOf(matrix, transform, box)
}
