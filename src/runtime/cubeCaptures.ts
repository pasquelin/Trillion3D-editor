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
 * Has the engine capture `object`'s cube again, the old one shown until the new one is whole. A
 * `World` publishes no such order (`docs/fr/ecarts-moteur.md`): the engine captures again one whose
 * point moved, so the point moves by a millionth of a metre, a new one each time.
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
  const [ox, oy, oz] = settings.captureOffset ?? CUBE_CAPTURE_DEFAULTS.captureOffset
  /** One of the node's axes: what undoes its scale, and how far along it the offset goes. */
  const axis = (at: 0 | 4 | 8): [undo: number, along: number] => {
    const [x, y, z] = [m[at], m[at + 1] ?? 0, m[at + 2] ?? 0]
    const squared = x * x + y * y + z * z
    return squared > 0 ? [1 / Math.sqrt(squared), (x * ox + y * oy + z * oz) / squared] : [1, 0]
  }
  const [ux, ax] = axis(0)
  const [uy, ay] = axis(4)
  const [uz, az] = axis(8)
  held.point.scale.set(ux, uy, uz)
  held.point.position.set(ax, ay, az)
  if (settings.shape === 'box') return
  const radius = settings.influenceRadius ?? CUBE_CAPTURE_DEFAULTS.influenceRadius
  held.volume.scale.set(ux * radius, uy * radius, uz * radius)
}

/** Lays the marks of a view's cube captures before each of its frames. */
export const createCaptureMarks = (
  objectOf: (actorId: string) => Object3D | null,
  carried?: () => Iterable<Object3D>,
) => placedEachFrame('cubeCapture', placeMarks, objectOf, carried)
