import type { GestureChord, NavigationScheme } from '@shared/domain/navigationPreset'
import type { MotionId } from '@shared/domain/shortcut'
import type { ViewSide } from '@shared/domain/command'
import { clamp } from '@shared/numeric'
import {
  add,
  cross,
  distance,
  dot,
  fromAxisAngle,
  length,
  multiply,
  normalize,
  rotate,
  scale,
  sub,
  type Quat,
  type V3,
} from '@shared/vec3'

/**
 * The arithmetic of viewport navigation, ported from AI Desktop Studio's `engines/viewport`
 * (`gestures`, `orbit`, `pan`, `dolly`, `lookAround`, `orbitPivot`, `flySpeed`). On plain
 * numbers rather than on the engine's classes, so it is the same on screen and under test.
 */

const v3 = (x: number, y: number, z: number): V3 => ({ x, y, z })

/**
 * How far along a ray the ground (y = 0) lies, ahead of its origin, as ADS's
 * `ray.intersectPlane(GROUND)` finds it; null for a ray along the ground or leaving it.
 */
export function groundDistance(ray: { origin: V3; direction: V3 }): number | null {
  if (Math.abs(ray.direction.y) < 1e-6) return null
  const t = -ray.origin.y / ray.direction.y
  return t > 0 ? t : null
}

const WORLD_UP = v3(0, 1, 0)

/** Where a camera looks: down its own `-z`. */
export const gazeOf = (q: Quat): V3 => rotate(v3(0, 0, -1), q)
export const rightOf = (q: Quat): V3 => rotate(v3(1, 0, 0), q)
export const upOf = (q: Quat): V3 => rotate(v3(0, 1, 0), q)

/**
 * The orientation of a camera looking along `forward`, world up kept. Straight up or down the up
 * vector is undefined, and the screen's top then points to −Z, as a top view is read.
 */
export function lookRotation(forward: V3): Quat {
  const z = normalize(scale(forward, -1))
  let x = cross(WORLD_UP, z)
  if (length(x) < 1e-9) x = cross(v3(0, 0, z.y > 0 ? 1 : -1), z)
  x = normalize(x)
  const y = cross(z, x)
  // Rotation matrix columns x, y, z → quaternion (three.js `setFromRotationMatrix`).
  const [m11, m12, m13, m21, m22, m23, m31, m32, m33] = [
    x.x,
    y.x,
    z.x,
    x.y,
    y.y,
    z.y,
    x.z,
    y.z,
    z.z,
  ]
  const trace = m11 + m22 + m33
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1)
    return { w: 0.25 / s, x: (m32 - m23) * s, y: (m13 - m31) * s, z: (m21 - m12) * s }
  }
  if (m11 > m22 && m11 > m33) {
    const s = 2 * Math.sqrt(1 + m11 - m22 - m33)
    return { w: (m32 - m23) / s, x: 0.25 * s, y: (m12 + m21) / s, z: (m13 + m31) / s }
  }
  if (m22 > m33) {
    const s = 2 * Math.sqrt(1 + m22 - m11 - m33)
    return { w: (m13 - m31) / s, x: (m12 + m21) / s, y: 0.25 * s, z: (m23 + m32) / s }
  }
  const s = 2 * Math.sqrt(1 + m33 - m11 - m22)
  return { w: (m21 - m12) / s, x: (m13 + m31) / s, y: (m23 + m32) / s, z: 0.25 * s }
}

// —— Gestures ————————————————————————————————————————————————————————————————————————————

/** A drag of the camera a button starts, under the scheme in force. */
export type Gesture = 'orbit' | 'pan' | 'dolly' | 'walk'

/** What a press starts: a drag of the camera, the rectangle selection, or nothing (`null`). */
export type Press = Gesture | 'marquee'

/** The parts of a `PointerEvent` a chord is read from, so a test never builds a real one. */
export type GestureButton = {
  button: number
  altKey: boolean
  shiftKey: boolean
  ctrlKey?: boolean
  /** The bitmask of what is DOWN: the only reading a two-button chord can be read from. */
  buttons?: number
}

const MASK_OF: Readonly<Record<number, number>> = { 0: 1, 1: 4, 2: 2 }

/** The bit `buttons` sets for a button `button` numbers: middle is 4 there, right is 2. */
export function maskOf(button: number): number {
  return MASK_OF[button] ?? 0
}

/** A chord answers on the modifiers it DECLARES and ignores the rest. */
function matches(chord: GestureChord, event: GestureButton): boolean {
  if (chord.button !== event.button) return false
  if (chord.held !== undefined && ((event.buttons ?? 0) & maskOf(chord.held)) === 0) return false
  if (chord.alt !== undefined && chord.alt !== event.altKey) return false
  if (chord.shift !== undefined && chord.shift !== event.shiftKey) return false
  return chord.ctrl === undefined || chord.ctrl === (event.ctrlKey ?? false)
}

/** The rectangle's chord a press answers on: what its modifiers are spent on. */
export const marqueeChordOf = (
  event: GestureButton,
  scheme: NavigationScheme,
): GestureChord | undefined => scheme.marquee.find(chord => matches(chord, event))

/**
 * What a press starts in a view, `flat` for an orthographic one: a walk there would move nothing
 * on screen, so its chord draws the rectangle, as the professional editors' side views do.
 */
export function gestureOf(
  event: GestureButton,
  scheme: NavigationScheme,
  flat = false,
): Press | null {
  // The rectangle first: Ctrl+Alt+left adds a modifier to the orbit's Alt+left.
  if (marqueeChordOf(event, scheme)) return 'marquee'
  // Dolly next: every chord it holds ADDS a button or a modifier to one the other two answer
  // on — Blender's ⌃middle is orbit's own button.
  if (scheme.dolly.some(chord => matches(chord, event))) return 'dolly'
  if (scheme.pan.some(chord => matches(chord, event))) return 'pan'
  if (scheme.orbit.some(chord => matches(chord, event))) return 'orbit'
  if (!scheme.walk.some(chord => matches(chord, event))) return null
  return flat ? 'marquee' : 'walk'
}

// —— Orbit ——————————————————————————————————————————————————————————————————————————————

/** Just short of the pole, where the azimuth would stop meaning anything. */
export const POLE_LIMIT = Math.PI / 2 - 1e-3

export const clampElevation = (elevation: number): number =>
  clamp(elevation, -POLE_LIMIT, POLE_LIMIT)

/** A full turn per viewport height dragged, as Blender and the engine's own orbit give. */
const ORBIT_TURN_PER_HEIGHT = Math.PI * 2

export type CameraPose = { position: V3; quaternion: Quat }

/** A camera's pose copied off it: its own vectors change under a holder as it moves on. */
export const cameraPoseOf = ({ position: p, quaternion: q }: CameraPose): CameraPose => ({
  position: { x: p.x, y: p.y, z: p.z },
  quaternion: { x: q.x, y: q.y, z: q.z, w: q.w },
})

/**
 * Turntable orbit around an arbitrary pivot. The camera is rotated as a RIGID BODY about the
 * pivot — position AND orientation by the same rotation — which leaves whatever the pivot sits on
 * at the pixel it was on. Pitch about the camera's right, yaw about the world's up: no roll ever.
 */
export function orbitAround(
  { position, quaternion }: CameraPose,
  pivot: V3,
  deltaX: number,
  deltaY: number,
  height: number,
): CameraPose {
  const turn = height > 0 ? ORBIT_TURN_PER_HEIGHT / height : 0
  // The GAZE is clamped, not the offset to the pivot: the two agree only while the camera looks
  // straight at it, and zooming towards the pointer is what takes it off that line.
  const elevation = Math.asin(clamp(gazeOf(quaternion).y, -1, 1))
  const pitch = clampElevation(elevation - deltaY * turn) - elevation
  const rotation = multiply(
    fromAxisAngle(WORLD_UP, -deltaX * turn),
    fromAxisAngle(normalize(rightOf(quaternion)), pitch),
  )
  return {
    position: add(rotate(sub(position, pivot), rotation), pivot),
    quaternion: multiply(rotation, quaternion),
  }
}

// —— Pan ————————————————————————————————————————————————————————————————————————————————

/**
 * Sliding the view sideways, pivot and all. The step is measured at the PIVOT'S depth, which
 * keeps a grabbed point under the pointer. `fieldOfView` in degrees, as a camera stores it.
 */
export function panBy(
  { position, quaternion }: CameraPose,
  pivot: V3,
  deltaX: number,
  deltaY: number,
  height: number,
  fieldOfView: number,
): { position: V3; pivot: V3 } {
  const framed = 2 * distance(position, pivot) * Math.tan((fieldOfView * Math.PI) / 360)
  const perPixel = height > 0 ? framed / height : 0
  const step = add(
    scale(rightOf(quaternion), -deltaX * perPixel),
    scale(upOf(quaternion), deltaY * perPixel),
  )
  return { position: add(position, step), pivot: add(pivot, step) }
}

// —— Dolly ——————————————————————————————————————————————————————————————————————————————

/** Fraction of the distance to what is aimed at, spent per notch. */
export const DOLLY_RATE = 0.12

/** Metres. The smallest step a notch may take: what keeps approaching from stalling. */
export const DOLLY_FLOOR = 0.05

const MAX_NOTCHES = 5

/** Pixels of drag that spend one notch: a hand travels further than a detent. */
const DRAG_PIXELS = 60

/** DOM wheel units normalised to the pixels Chromium reports for wheels and trackpads. */
function wheelPixels(delta: number, mode: number): number {
  if (mode === 1) return delta * 16
  if (mode === 2) return delta * 800
  return delta
}

/** Notches from a wheel event: a detent reports about 100 pixels, a trackpad many small ones. */
export function notchesOf(deltaY: number, deltaMode = 0): number {
  return clamp(-wheelPixels(deltaY, deltaMode) / 100, -MAX_NOTCHES, MAX_NOTCHES)
}

/** Notches a DRAG spends. Right and up close in; a diagonal spends both. */
export function dragNotchesOf(deltaX: number, deltaY: number): number {
  return clamp((deltaX - deltaY) / DRAG_PIXELS, -MAX_NOTCHES, MAX_NOTCHES)
}

export type DollyMove = {
  position: V3
  /** The point met, or `null` once the camera crossed it: the caller keeps the pivot it had. */
  pivot: V3 | null
  crossed: boolean
}

/**
 * A notch's worth of travel along `aim`, towards `aimed`. Unlike a radius multiplied per notch,
 * the step keeps a floor in metres, so closing in never stalls short of the target.
 */
export function dollyTo(position: V3, aim: V3, aimed: V3, notches: number): DollyMove {
  const step = Math.max(distance(position, aimed) * DOLLY_RATE, DOLLY_FLOOR) * notches
  const moved = add(position, scale(aim, step))
  const crossed = dot(sub(aimed, moved), aim) <= DOLLY_FLOOR
  return { position: moved, pivot: crossed ? null : aimed, crossed }
}

// —— Looking around ——————————————————————————————————————————————————————————————————————

/** Azimuth 0 aims at +Z and grows towards +X; elevation 0 at the horizon. */
export type SphericalAngles = { elevation: number; azimuth: number }

/** Radians turned per pixel: a full turn takes roughly a screen width. */
const LOOK_SENSITIVITY = 0.005

const TWO_PI = Math.PI * 2

function normalizeAzimuth(azimuth: number): number {
  const wrapped = azimuth % TWO_PI
  return wrapped < 0 ? wrapped + TWO_PI : wrapped
}

export function directionFromAngles({ elevation, azimuth }: SphericalAngles): V3 {
  const horizontal = Math.cos(elevation)
  return v3(horizontal * Math.sin(azimuth), Math.sin(elevation), horizontal * Math.cos(azimuth))
}

export function anglesFromDirection(direction: V3, fallback: SphericalAngles): SphericalAngles {
  const l = length(direction)
  if (l === 0) return fallback
  return {
    elevation: Math.asin(clamp(direction.y / l, -1, 1)),
    azimuth: normalizeAzimuth(Math.atan2(direction.x, direction.z)),
  }
}

/** Where a drag of the head leaves the view. Called with the deltas negated: the mouse IS the head. */
export function turnBy(angles: SphericalAngles, deltaX: number, deltaY: number): SphericalAngles {
  return {
    azimuth: normalizeAzimuth(angles.azimuth + deltaX * LOOK_SENSITIVITY),
    elevation: clampElevation(angles.elevation + deltaY * LOOK_SENSITIVITY),
  }
}

// —— Walk ———————————————————————————————————————————————————————————————————————————————

/** Seconds of flight a dragged pixel walks: a hundred pixels go as far as a second of flight, so
 *  the speed menu sets the walk as it sets the flight. */
const WALK_SECONDS_PER_PIXEL = 0.01

/** The way along the ground a camera faces: its gaze flattened, its up when it looks straight down. */
function groundAheadOf(quaternion: Quat): V3 {
  const gaze = gazeOf(quaternion)
  const flat = v3(gaze.x, 0, gaze.z)
  if (length(flat) > 1e-6) return normalize(flat)
  const up = upOf(quaternion)
  return normalize(v3(up.x, 0, up.z))
}

/**
 * The left drag of a perspective view, as the professional editors walk it: the horizontal motion
 * turns the head about the world's up, the vertical one goes forward and back along the ground —
 * never up nor down, whatever the pitch — at the flight's `speed` (metres a second). The pivot is
 * carried along, ahead of the eye.
 */
export function walkBy(
  { position, quaternion }: CameraPose,
  pivot: V3,
  deltaX: number,
  deltaY: number,
  speed: number,
): { pose: CameraPose; pivot: V3 } {
  // The mouse is the head, as `turnBy`'s: right turns right.
  const yaw = fromAxisAngle(WORLD_UP, -deltaX * LOOK_SENSITIVITY)
  const turned = multiply(yaw, quaternion)
  const step = scale(groundAheadOf(turned), -deltaY * speed * WALK_SECONDS_PER_PIXEL)
  return {
    pose: { position: add(position, step), quaternion: turned },
    pivot: add(add(position, rotate(sub(pivot, position), yaw)), step),
  }
}

// —— Pivot ——————————————————————————————————————————————————————————————————————————————

/** Metres. Where a pivot rests when NOTHING names one. */
export const PIVOT_AHEAD = 5

export type PivotMode = { aroundSelection: boolean; underCursor: boolean }

/** Blender's cascade: *Orbit Around Selection*, then *Auto Depth*, then where the view settled. */
export function pivotFor(
  sources: { selection: () => V3 | null; underCursor: () => V3 | null; settled: V3 },
  mode: PivotMode,
): V3 {
  const chosen = mode.aroundSelection ? sources.selection() : null
  if (chosen) return chosen
  return (mode.underCursor ? sources.underCursor() : null) ?? sources.settled
}

/** Whether a projected point (normalised device coordinates) is one the view may turn around. */
export function onScreen({ x, y, z }: V3): boolean {
  return Math.abs(x) <= 1 && Math.abs(y) <= 1 && z >= -1 && z <= 1
}

/**
 * The pivot brought back onto the line of sight, keeping its depth: what `cameraPose` saves and
 * `placeCamera` restores by `lookAt` — a pivot left off-axis would come back TURNED.
 */
export function gazeTargetOf(position: V3, gaze: V3, pivot: V3): V3 {
  const depth = dot(sub(pivot, position), gaze)
  return add(position, scale(gaze, depth > 0 ? depth : PIVOT_AHEAD))
}

/**
 * The side framing keeps (`pose.fromBounds`'s `direction`, the way the eye stands FROM the box),
 * so the view does not swing round; none when the eye sits on its target, which leaves the
 * engine's default diagonal rather than a direction of no length.
 */
export function framingSideOf(position: V3, target: V3): [number, number, number] | undefined {
  const side = sub(position, target)
  return length(side) > 0 ? [side.x, side.y, side.z] : undefined
}

// —— Flight —————————————————————————————————————————————————————————————————————————————

/** The step the held directions take over `seconds`, at `speed` metres per second. */
export function flightStep(
  held: ReadonlySet<MotionId>,
  quaternion: Quat,
  seconds: number,
  speed: number,
): V3 {
  const forward = gazeOf(quaternion)
  const right = normalize(cross(forward, WORLD_UP))
  let step = v3(0, 0, 0)
  if (held.has('forward')) step = add(step, forward)
  if (held.has('back')) step = sub(step, forward)
  if (held.has('right')) step = add(step, right)
  if (held.has('left')) step = sub(step, right)
  if (held.has('up')) step = add(step, WORLD_UP)
  if (held.has('down')) step = sub(step, WORLD_UP)
  if (length(step) === 0) return step
  return scale(normalize(step), speed * seconds)
}

/** Geometric per notch: a slow speed refines by a hair, a fast one leaps. */
const SPEED_PER_NOTCH = 1.15

export function speedAfterWheel(speed: number, notches: number, min: number, max: number): number {
  return clamp(speed * SPEED_PER_NOTCH ** notches, min, max)
}

// —— Sides ——————————————————————————————————————————————————————————————————————————————

/**
 * Where the camera stands, from what it looks at, for each side: the front faces +Z as the
 * level's default camera does. Top and bottom lean by a hair, so `lookAt` keeps a heading.
 */
export const SIDE_DIRECTION: Record<ViewSide, V3> = {
  front: v3(0, 0, 1),
  back: v3(0, 0, -1),
  right: v3(1, 0, 0),
  left: v3(-1, 0, 0),
  top: normalize(v3(0, 1, 1e-4)),
  bottom: normalize(v3(0, -1, 1e-4)),
}

/** Two fingers: the gap between them and the point midway. */
export function pinchReading([a, b]: readonly [
  { clientX: number; clientY: number },
  { clientX: number; clientY: number },
]): { gap: number; middleX: number; middleY: number } {
  return {
    gap: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    middleX: (a.clientX + b.clientX) / 2,
    middleY: (a.clientY + b.clientY) / 2,
  }
}
