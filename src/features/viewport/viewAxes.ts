import { gazeOf, rightOf } from '@/engine/navigationMath'
import { formatDecimal } from '@/helpers/format'
import { clamp } from '@shared/numeric'
import { conjugate, rotate, TO_DEGREES, type Quat, type V3 } from '@shared/vec3'

/**
 * The arithmetic of the corner readout each view carries (`ViewportAxes`): the world's three axes
 * as its camera sees them, and where that camera stands and looks. Plain numbers, so it is the
 * same on screen and under test.
 */

export type ViewAxis = 'x' | 'y' | 'z'

export const VIEW_AXES: readonly ViewAxis[] = ['x', 'y', 'z']

const UNIT: Record<ViewAxis, V3> = {
  x: { x: 1, y: 0, z: 0 },
  y: { x: 0, y: 1, z: 0 },
  z: { x: 0, y: 0, z: 1 },
}

/**
 * One world axis as a view shows it: where its tip lands, from −1 to 1, x to the right and y DOWN
 * the screen (as SVG reads it), and how much it points at the eye (+) or away from it (−).
 */
export type SeenAxis = { axis: ViewAxis; x: number; y: number; toward: number }

/**
 * The three axes turned into the frame of a camera turned by `turn` — it looks down its own −Z —,
 * the farthest first: drawn in that order, the nearest is drawn over the others.
 */
export function axesSeenBy(turn: Quat): SeenAxis[] {
  const back = conjugate(turn)
  return VIEW_AXES.map(axis => {
    const seen = rotate(UNIT[axis], back)
    return { axis, x: seen.x, y: -seen.y, toward: seen.z }
  }).sort((a, b) => a.toward - b.toward)
}

/** How far the gaze must lean off the vertical for its own heading to be read. */
const LEVEL_EPSILON = 1e-6

/**
 * Where a camera looks, in degrees: the yaw, its turn about the world's up (0 facing −Z, positive
 * turning left, as a rotation about +Y), and the pitch, above the horizon positive. Straight up or
 * down the gaze has no heading: the camera's right side gives it.
 */
export function headingOf(turn: Quat): { yaw: number; pitch: number } {
  const gaze = gazeOf(turn)
  const pitch = Math.asin(clamp(gaze.y, -1, 1)) * TO_DEGREES
  if (Math.hypot(gaze.x, gaze.z) > LEVEL_EPSILON)
    return { yaw: Math.atan2(-gaze.x, -gaze.z) * TO_DEGREES, pitch }
  const right = rightOf(turn)
  return { yaw: Math.atan2(-right.z, right.x) * TO_DEGREES, pitch }
}

/** The camera's reading, each number already written for the reader's language. */
export type CameraReading = { x: string; y: string; z: string; yaw: string; pitch: string }

/** Rounded as shown, the sign of a zero dropped: a camera at rest never flickers « -0,00 ». */
const shown = (value: number, digits: number): number => {
  const step = 10 ** digits
  return Math.round(value * step) / step + 0
}

const metres = (value: number, language: string) =>
  formatDecimal(shown(value, 2), language, { digits: 2, least: 2 })

const degrees = (value: number, language: string) => formatDecimal(value, language, { digits: 0 })

/**
 * Where the camera stands, in metres to the centimetre, and where it looks, to the degree. A yaw
 * of −180 reads 180: the same heading, written one way.
 */
export function cameraReading(position: V3, turn: Quat, language: string): CameraReading {
  const { yaw, pitch } = headingOf(turn)
  const yawShown = shown(yaw, 0)
  return {
    x: metres(position.x, language),
    y: metres(position.y, language),
    z: metres(position.z, language),
    yaw: degrees(yawShown === -180 ? 180 : yawShown, language),
    pitch: degrees(shown(pitch, 0), language),
  }
}
