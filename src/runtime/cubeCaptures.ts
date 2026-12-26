import type { Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { asMarker } from '@/engine/markerPaint'
import { CUBE_CAPTURE_DEFAULTS } from '@/model/cubeCapture'
import type { ActorOf, Vec3 } from '@/model/level'
import { lineMarker, placedEachFrame, roundCage } from './markerAids'

type CaptureActor = ActorOf<'cubeCapture'>
type CaptureNode = ReturnType<Engine['object']['cubeCapture']>

/** What a capture is seen by in the editor: its volume, and the point it is captured from. */
type Marks = { volume: Object3D; point: Object3D }
const marks = new WeakMap<Object3D, Marks>()

/** How many times each capture was asked anew (`recapture`). */
const asked = new WeakMap<Object3D, number>()

/** Metres a capture asked anew moves its point by: far under what a pixel of its cube shows. */
const NUDGE = 1e-6

/** The actor's fields as the engine takes them: one left out keeps the engine's own value. */
function settingsOf(actor: CaptureActor, askedTimes: number): CaptureNode['settings'] {
  const [x, y, z] = actor.captureOffset ?? CUBE_CAPTURE_DEFAULTS.captureOffset
  return {
    shape: actor.shape,
    influenceRadius: actor.influenceRadius,
    boxTransitionDistance: actor.boxTransitionDistance,
    brightness: actor.brightness,
    captureOffset: [x, y + askedTimes * NUDGE, z],
  }
}

/** The engine's cube capture an actor stands for, its volume and its point under it in the editor. */
export function cubeCaptureBody(engine: Engine, actor: CaptureActor, editor: boolean): Object3D {
  const node = engine.object.cubeCapture(settingsOf(actor, 0))
  if (editor) {
    const volume = actor.shape === 'box' ? boxCage(engine) : roundCage(engine, 1, CAPTURE_INK)
    const point = lineMarker(engine, POINT_LINES, CAPTURE_INK)
    marks.set(node, { volume, point })
    node.add(volume, point)
  }
  return node
}

/** Writes the actor's fields on the capture it has: one whose point moved is captured again. */
export function writeCubeCapture(object: Object3D, actor: CaptureActor): void {
  const node = object as CaptureNode // what `cubeCaptureBody` built for this actor
  node.settings = settingsOf(actor, asked.get(node) ?? 0)
}

/**
 * Has the engine capture `object`'s cube again, the old one shown until the new one is whole. The
 * engine's own order takes every capture of the world (`docs/fr/ecarts-moteur.md`). To redo this one
 * alone, its point moves by a millionth of a metre, a new one each time: the engine captures again a
 * cube whose point moved.
 */
export function recapture(object: Object3D, actor: CaptureActor): void {
  asked.set(object, (asked.get(object) ?? 0) + 1)
  writeCubeCapture(object, actor)
}

/** A warm yellow, as the light the capture gives the room. */
const CAPTURE_INK = '#ffd27a'

/** Metres: a small eight-sided shape, seen from every side, where the capture is made from. */
const R = 0.2
const TIPS: readonly Vec3[] = [
  [R, 0, 0],
  [0, 0, R],
  [-R, 0, 0],
  [0, 0, -R],
]
const POINT_LINES = TIPS.flatMap((tip, at) => {
  const next = TIPS[(at + 1) % TIPS.length] ?? tip
  return [...tip, ...next, ...tip, 0, R, 0, ...tip, 0, -R, 0]
})

/** The box a capture reaches over: from −1 to 1, which its node's scale stretches as the engine does. */
function boxCage(engine: Engine): Object3D {
  const box = engine.math.box3()
  box.min.set(-1, -1, -1)
  box.max.set(1, 1, 1)
  return asMarker(engine.helper.box(box, CAPTURE_INK))
}

/** `vector` written where it changes alone: a marker written is a scene that moved. */
function lay(vector: Object3D['position'], x: number, y: number, z: number): void {
  if (vector.x !== x || vector.y !== y || vector.z !== z) vector.set(x, y, z)
}

/**
 * `offset`, metres along the world's axes, in the space of a node whose world matrix is `m`: by the
 * inverse of its three axes, which a parent stretched unevenly leaves at no right angle.
 */
function intoNode(m: ArrayLike<number>, offset: Readonly<Vec3>): Vec3 {
  const axis = (at: number): Vec3 => [m[at] ?? 0, m[at + 1] ?? 0, m[at + 2] ?? 0]
  const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
  const dot = (a: Readonly<Vec3>, b: Readonly<Vec3>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const [x, y, z] = [axis(0), axis(4), axis(8)]
  const volume = dot(x, cross(y, z))
  // Flattened by a scale of 0, it has no inverse: the mark stays at the centre.
  if (volume === 0) return [0, 0, 0]
  return [
    dot(cross(y, z), offset) / volume,
    dot(cross(z, x), offset) / volume,
    dot(cross(x, y), offset) / volume,
  ]
}

/**
 * Lays a capture's marks as the engine reads it: its sphere's radius and its point's distance are
 * metres of the world, which its node's scale does not stretch, and the point is moved along the
 * world's axes.
 */
function placeMarks(object: Object3D): void {
  const held = marks.get(object)
  if (!held) return
  const { settings } = object as CaptureNode // `marks` holds `cubeCaptureBody`'s nodes alone
  const m = object.updateWorldMatrix(true, false).matrixWorld.elements
  const { captureOffset, influenceRadius } = CUBE_CAPTURE_DEFAULTS
  lay(held.point.position, ...intoNode(m, settings.captureOffset ?? captureOffset))
  /** What undoes the node's scale along one of its axes. */
  const undo = (at: 0 | 4 | 8) => 1 / (Math.hypot(m[at], m[at + 1] ?? 0, m[at + 2] ?? 0) || 1)
  const [x, y, z] = [undo(0), undo(4), undo(8)]
  lay(held.point.scale, x, y, z)
  if (settings.shape === 'box') return
  const radius = settings.influenceRadius ?? influenceRadius
  lay(held.volume.scale, x * radius, y * radius, z * radius)
}

/** Lays the marks of a view's cube captures before each of its frames. */
export const createCaptureMarks = (
  objectOf: (actorId: string) => Object3D | null,
  carried?: () => Iterable<Object3D>,
) => placedEachFrame('cubeCapture', placeMarks, objectOf, carried)
