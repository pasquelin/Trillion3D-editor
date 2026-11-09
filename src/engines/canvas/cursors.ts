import { TO_DEGREES } from '@shared/vec3'
import { handleDirection, type CornerId, type Corners, type HandleId } from './handles'
import type { PenMark } from './penEdits'

/**
 * What the pointer becomes over a transform box.
 *
 * Both read the grip's **nominal** direction — where it pulls on an untouched box — then mirror
 * it and turn it as the layer is. Taking the angle from the middle of the box instead would
 * answer a different question: on a 1024×256 layer the north-east corner sits fourteen degrees
 * off the horizontal, and the arrow would promise a one-axis pull on a grip that resizes both.
 *
 * Only the *sign* of each scale is read, never its size — that is exactly the difference between
 * mirroring the direction and letting the box's proportions bend it.
 */
export type Facing = { rotation: number; scaleX: number; scaleY: number }

/** A frame that was never touched — what the crop frame, which cannot turn, is shown with. */
export const UPRIGHT: Facing = { rotation: 0, scaleX: 1, scaleY: 1 }

/**
 * How a box stands on screen, read off its corners: the way its top edge runs, and whether it is
 * mirrored — a turn of half a circle with one axis flipped says the same of every grip as a
 * mirrored scale. Read off what is drawn rather than off the layer's own transform, which leaves
 * out the groups that turn or mirror it.
 */
export function facingOf(corners: Corners): Facing {
  const along = { x: corners.ne.x - corners.nw.x, y: corners.ne.y - corners.nw.y }
  const down = { x: corners.sw.x - corners.nw.x, y: corners.sw.y - corners.nw.y }
  const turn = along.x * down.y - along.y * down.x
  return { rotation: Math.atan2(along.y, along.x), scaleX: 1, scaleY: Math.sign(turn) || 1 }
}

/** Degrees of a grip's direction once the layer's mirroring and rotation are applied, in [0, 360). */
function facing(handle: HandleId, of: Facing): number {
  const direction = handleDirection(handle)
  const x = direction.x * Math.sign(of.scaleX || 1)
  const y = direction.y * Math.sign(of.scaleY || 1)
  const degrees = (Math.atan2(y, x) + of.rotation) * TO_DEGREES
  return ((degrees % 360) + 360) % 360
}

/**
 * The native resize cursor closest to the direction the grip pulls in. Four keywords rather than
 * eight cases: pulling north-east and south-west are the same gesture, so the table has period
 * 180 and saying so keeps its two halves from drifting apart.
 */
export function resizeCursor(handle: HandleId, of: Facing): string {
  const angle = facing(handle, of) % 180

  if (angle < 22.5 || angle >= 157.5) return 'ew-resize'
  if (angle < 67.5) return 'nwse-resize'
  if (angle < 112.5) return 'ns-resize'
  return 'nesw-resize'
}

/**
 * No platform ships a rotation cursor, so it is drawn: a curved arrow, turned to the tangent of
 * the circle the grip would sweep. Quantised to fifteen degrees — the eye cannot tell a finer
 * step apart, and it bounds the cache to twenty-four entries for a session.
 */
const ROTATE_STEP = 15

const drawn = new Map<number, string>()

export function rotateCursor(corner: CornerId, of: Facing): string {
  // The arrow shows where the hand would travel, which is across the radius, not along it.
  const tangent = facing(corner, of) + 90
  // Folded back into a turn, so a tangent past 360° shares the image its angle already has.
  const step = (Math.round(tangent / ROTATE_STEP) * ROTATE_STEP) % 360

  const cached = drawn.get(step)
  if (cached !== undefined) return cached

  const built = rotateSvg(step)
  drawn.set(step, built)
  return built
}

/**
 * White on a dark outline, so it stays visible on either — the same reasoning as the drawn tool
 * cursors in `imageTools`. `pointer` is the fallback for a platform that refuses an image cursor
 * rather than leaving none at all.
 */
function rotateSvg(degrees: number): string {
  const arrow =
    `<g transform="rotate(${degrees} 12 12)">` +
    `<path d="M5 12a7 7 0 0 1 14 0" fill="none" stroke="#000" stroke-width="4"/>` +
    `<path d="M15 12h8l-4 5.5z" fill="#000" stroke="#000" stroke-width="2.5" stroke-linejoin="round"/>` +
    `<path d="M5 12a7 7 0 0 1 14 0" fill="none" stroke="#fff" stroke-width="2"/>` +
    `<path d="M15 12h8l-4 5.5z" fill="#fff"/>` +
    `</g>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${arrow}</svg>`

  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") 12 12, pointer`
}

/** What the pen's cursor says a press would do, beside its nib — Photoshop's pen cursors. */
type PenCursorMark = Exclude<PenMark, 'direct'>

/** Each mark, drawn in the corner below the nib's right — a plus, a minus, a ring, a slash. */
const PEN_MARKS: Record<Exclude<PenCursorMark, null>, string> = {
  start: 'M15 19.5h6M18 16.5v6M15.9 17.4l4.2 4.2M20.1 17.4l-4.2 4.2',
  add: 'M15 19.5h6M18 16.5v6',
  remove: 'M15 19.5h6',
  close: 'M20.5 19.5a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0',
  resume: 'M15.5 22l5-5',
  convert: 'M15 21.5l3-4l3 4',
}

const pens = new Map<PenCursorMark, string>()

/**
 * The pen: a nib, its tip the hotspot, white on a dark outline as the rotation cursor is, and the
 * mark of what a press would do there. Drawn once per mark.
 */
export function penCursor(mark: PenCursorMark): string {
  const cached = pens.get(mark)
  if (cached !== undefined) return cached
  const stroked = (d: string, ink: string, width: number): string =>
    `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${width}" stroke-linejoin="round"/>`
  const sign = mark ? PEN_MARKS[mark] : null
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">` +
    stroked(PEN_NIB, '#000', 2.5) +
    (sign ? stroked(sign, '#000', 3.5) : '') +
    `<path d="${PEN_NIB}" fill="#fff"/>` +
    stroked(PEN_SLIT, '#000', 1) +
    (sign ? stroked(sign, '#fff', 1.5) : '') +
    `</svg>`
  const cursor = `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") 2 22, crosshair`
  pens.set(mark, cursor)
  return cursor
}

/** The nib, its tip at the hotspot in the bottom left corner, and the slit up its middle. */
const PEN_NIB = 'M2 22l3-9l7-7l6 6l-7 7z'
const PEN_SLIT = 'M2 22l6.5-6.5'
