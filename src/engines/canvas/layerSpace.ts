import {
  IDENTITY,
  parentIdOf,
  type CanvasState,
  type Layer,
  type Rect,
  type Transform,
} from './canvasState'
import type { Point, Size } from '../core/geometry'

/**
 * A 2D affine map, as the six numbers Pixi's `Matrix` takes. Kept as plain data rather than as a
 * `Matrix`: this module is the arithmetic, and it has to be testable where there is no GPU.
 */
export type Affine = { a: number; b: number; c: number; d: number; tx: number; ty: number }

/**
 * Where a layer's own pixels land in the document — the same matrix Pixi composes for the sprite
 * `CanvasEngine.place` configures, written out here so the inverse can be taken without a GPU.
 *
 * Mirrors `Container.updateLocalTransform` of Pixi 8.19: `place` never touches `origin`, so the
 * origin terms of that formula drop out. A drift between the two shows up as a brush that paints
 * beside the cursor, so the two are asserted against each other rather than trusted.
 */
export function layerMatrix(transform: Transform, box: Size): Affine {
  const pivotX = transform.originX * box.width
  const pivotY = transform.originY * box.height

  const a = Math.cos(transform.rotation + transform.skewY) * transform.scaleX
  const b = Math.sin(transform.rotation + transform.skewY) * transform.scaleX
  const c = -Math.sin(transform.rotation - transform.skewX) * transform.scaleY
  const d = Math.cos(transform.rotation - transform.skewX) * transform.scaleY

  // `place` puts the node at `transform.x + pivot`, which is what cancels the pivot's own
  // displacement: an untouched layer sits at the origin whatever its origin fraction is.
  return {
    a,
    b,
    c,
    d,
    tx: transform.x + pivotX - (pivotX * a + pivotY * c),
    ty: transform.y + pivotY - (pivotX * b + pivotY * d),
  }
}

/**
 * Which transform a surface is placed by. Unlinked means the mask does not follow the layer: it
 * stays where it was painted. Read by the placement and by the way back into the pixels, which
 * have to agree — a brush that disagrees with the sprite paints beside the cursor.
 */
export function surfaceTransform(layer: Layer, mask: boolean): Transform {
  return mask && layer.mask?.linked !== true ? IDENTITY : layer.transform
}

/**
 * The map back into the layer's own pixels. `null` when the layer is flattened onto a line —
 * a zero scale has no inverse, and painting through a singular map would write NaN across the
 * texture rather than nothing.
 */
export function invert(matrix: Affine): Affine | null {
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c
  if (determinant === 0 || !Number.isFinite(determinant)) return null

  const a = matrix.d / determinant
  const b = -matrix.b / determinant
  const c = -matrix.c / determinant
  const d = matrix.a / determinant

  return {
    a,
    b,
    c,
    d,
    tx: -(matrix.tx * a + matrix.ty * c),
    ty: -(matrix.tx * b + matrix.ty * d),
  }
}

/**
 * `outer` after `inner` — the map that takes a point through both, in that order. What carries one
 * layer's pixels into another's: place them in the document with `inner`, then take them back into
 * the target's own pixels with `outer`.
 */
export function compose(outer: Affine, inner: Affine): Affine {
  return {
    a: outer.a * inner.a + outer.c * inner.b,
    b: outer.b * inner.a + outer.d * inner.b,
    c: outer.a * inner.c + outer.c * inner.d,
    d: outer.b * inner.c + outer.d * inner.d,
    tx: outer.a * inner.tx + outer.c * inner.ty + outer.tx,
    ty: outer.b * inner.tx + outer.d * inner.ty + outer.ty,
  }
}

export function applyTo(matrix: Affine, point: Point): Point {
  return {
    x: matrix.a * point.x + matrix.c * point.y + matrix.tx,
    y: matrix.b * point.x + matrix.d * point.y + matrix.ty,
  }
}

/** Where `matrix` sends a step rather than a point: its turn and its scales, not its offset. */
export function vectorBy(matrix: Affine, step: Point): Point {
  return { x: matrix.a * step.x + matrix.c * step.y, y: matrix.b * step.x + matrix.d * step.y }
}

/** Whether a map only moves: no turn, no scale, no skew. */
export const isShift = (matrix: Affine): boolean =>
  matrix.a === 1 && matrix.b === 0 && matrix.c === 0 && matrix.d === 1

/**
 * The same transform, moved so that `held` — a point in the layer's own pixels — lands on
 * `target` in the document. Solved rather than written: `x`/`y` are NOT where the content is
 * once a scale or a turn is on, and the pivot term `origin × box` moves with the box.
 *
 * Exact in one step: the matrix is affine in `x`/`y` with a unit coefficient, so translating the
 * transform translates the drawn point by the same amount.
 */
export function anchoredAt(transform: Transform, box: Size, held: Point, target: Point): Transform {
  const drawn = applyTo(layerMatrix(transform, box), held)

  return { ...transform, x: transform.x + target.x - drawn.x, y: transform.y + target.y - drawn.y }
}

/**
 * The box that holds a mapped rectangle. Its four corners are mapped and re-bounded rather than
 * its origin and size scaled: under a rotation the latter is not a rectangle at all, and the
 * tiles a stroke photographs have to cover every pixel it can reach.
 */
export function mapRect(matrix: Affine, rect: Rect): Rect {
  const corners = [
    applyTo(matrix, { x: rect.x, y: rect.y }),
    applyTo(matrix, { x: rect.x + rect.width, y: rect.y }),
    applyTo(matrix, { x: rect.x, y: rect.y + rect.height }),
    applyTo(matrix, { x: rect.x + rect.width, y: rect.y + rect.height }),
  ]

  const xs = corners.map(corner => corner.x)
  const ys = corners.map(corner => corner.y)
  const left = Math.min(...xs)
  const top = Math.min(...ys)

  return { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }
}

/** The map that moves nothing: the top of the stack, and a surface carried as it lies. */
export const NO_MAP: Affine = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }

/** A plain move by `x`, `y`. */
export const shiftBy = (x: number, y: number): Affine => ({ ...NO_MAP, tx: x, ty: y })

/**
 * The transform `matrix` is drawn by, with the pivot `like` names — `layerMatrix` the other way
 * round. Any map a layer is shown by has one: the skew takes what a turn and two scales cannot.
 */
export function transformOf(matrix: Affine, like: Transform, box: Size): Transform {
  const rotation = Math.atan2(matrix.b, matrix.a)
  const pivotX = like.originX * box.width
  const pivotY = like.originY * box.height
  return {
    ...like,
    rotation,
    skewX: rotation - Math.atan2(-matrix.c, matrix.d),
    skewY: 0,
    scaleX: Math.hypot(matrix.a, matrix.b),
    scaleY: Math.hypot(matrix.c, matrix.d),
    x: matrix.tx - pivotX + (pivotX * matrix.a + pivotY * matrix.c),
    y: matrix.ty - pivotY + (pivotX * matrix.b + pivotY * matrix.d),
  }
}

/** The groups from the top of the stack down to `id`, itself included; empty when not a group. */
function groupsDownTo(layers: readonly Layer[], id: string): Layer[] {
  for (const layer of layers) {
    if (layer.id === id) return [layer]
    if (layer.kind !== 'group') continue
    const below = groupsDownTo(layer.children, id)
    if (below.length > 0) return [layer, ...below]
  }
  return []
}

/** The map the groups over a level draw it by — each one's own, from the top of the stack down. */
export function levelMatrix(layers: readonly Layer[], parentId: string | null, box: Size): Affine {
  if (parentId === null) return NO_MAP
  return groupsDownTo(layers, parentId).reduce(
    (outer, group) => compose(outer, layerMatrix(group.transform, box)),
    NO_MAP,
  )
}

type Stack = Pick<CanvasState, 'layers' | 'width' | 'height'>

/** The map the groups holding `layerId` draw it by: the space its own transform is written in. */
export function levelOf(state: Stack, layerId: string): Affine {
  return levelMatrix(state.layers, parentIdOf(state, layerId), state)
}

/**
 * Where a layer whose `x`/`y` are `at` goes once moved by `step` picture pixels, its groups drawing
 * it by `level`: in a turned group a step to the right is not one along `x`, and in a group at half
 * scale it is two. Where it is when its groups crush it onto a line, which no step moves.
 */
export function movedBy(level: Affine, at: Point, step: Point): Point {
  const back = invert(level)
  if (!back) return at
  const own = vectorBy(back, step)
  return { x: at.x + own.x, y: at.y + own.y }
}

/**
 * Where a layer's pixels — or its mask's — land in the document: its own map under every group it
 * hangs in, as the engine draws it (`syncGroup`, then `place`). What a brush, an export, a
 * caption's field and the move tool's frame all read: a layer's own transform alone misses a
 * group that was moved.
 *
 * `box` is the surface's, which is document-sized; the groups are placed against the document.
 */
export function placementOf(state: Stack, layer: Layer, mask = false, box: Size = state): Affine {
  return compose(levelOf(state, layer.id), layerMatrix(surfaceTransform(layer, mask), box))
}

/**
 * A layer's transform once it hangs under other groups, so it stays where it is seen: a layer
 * taken out of a moved group keeps the group's offset in its own. Only its place changes while
 * the two levels differ by a move alone, which is the usual case and keeps its fields as they were.
 */
export function rehung(transform: Transform, from: Affine, to: Affine, box: Size): Transform {
  const back = invert(to)
  if (!back) return transform
  const shift = compose(back, from)
  if (isShift(shift))
    return shift.tx === 0 && shift.ty === 0
      ? transform
      : { ...transform, x: transform.x + shift.tx, y: transform.y + shift.ty }
  return transformOf(compose(shift, layerMatrix(transform, box)), transform, box)
}
