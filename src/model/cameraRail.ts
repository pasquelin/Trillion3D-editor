import {
  curveDerivative,
  curvePoint,
  lengthTable,
  parameterAt,
  resolveSegments,
} from '#engine/packages/sdk-core/src/world/spline/curve.ts'
import type { ActorOf, Transform, Vec3 } from './level'
import { eulerOf, tidy } from './transforms'

/**
 * A camera rail's curve, the reference editor's Camera Rig Rail, by the engine's own spline maths:
 * the cubic segments its spline meshes are laid along, through every point with Catmull-Rom's
 * tangents, each measured so a share of the rail is a share of its length. The engine publishes
 * no curve read by length: these are read from its checkout, as `outputWait.ts` reads its graph's
 * outputs (docs/fr/ecarts-moteur.md « Une courbe lue à la longueur »).
 */

export type RailCurve = {
  readonly segments: readonly Float64Array[]
  /** Each segment's length from its start at evenly spread parameters (`lengthTable`). */
  readonly tables: readonly Float64Array[]
  /** The length run at the end of each segment: the last is the rail's whole length. */
  readonly ends: Float64Array
}

/** Each list of points measured once: a document's lists are never changed in place. */
const curves = new WeakMap<readonly Vec3[], RailCurve>()

/** The rail through `points`, at least two. */
export function railCurve(points: readonly Vec3[]): RailCurve {
  const known = curves.get(points)
  if (known) return known
  const segments = resolveSegments(points.map(position => ({ position })))
  const tables = segments.map(lengthTable)
  const ends = new Float64Array(segments.length)
  let run = 0
  tables.forEach((table, at) => {
    run += table[table.length - 1]
    ends[at] = run
  })
  const curve = { segments, tables, ends }
  curves.set(points, curve)
  return curve
}

/** The rail's length, metres; none without a segment. */
export const railLength = ({ ends }: RailCurve): number => (ends.length ? ends[ends.length - 1] : 0)

/** Where the curve runs at the mount, read into it: no list made per frame. */
const way = new Float64Array(3)

/**
 * The mount at `share` of the rail's length (0 its first point, 1 its last), into `out`: where it
 * stands, x y z, then its turn as a quaternion x y z w — facing the way the rail runs (`lock`),
 * else none. Writes into `out` alone, every frame a sequence moves it.
 */
export function railPose(
  curve: RailCurve,
  share: number,
  lock: boolean,
  out: Float64Array,
): Float64Array {
  const { segments, tables, ends } = curve
  if (segments.length === 0) return out.fill(0, 0, 6).fill(1, 6, 7)
  const run = Math.min(Math.max(share, 0), 1) * railLength(curve)
  let at = 0
  while (at < ends.length - 1 && ends[at] < run) at += 1
  const from = at === 0 ? 0 : ends[at - 1]
  const span = ends[at] - from
  const t = parameterAt(tables[at], span > 0 ? (run - from) / span : 0)
  curvePoint(segments[at], t, out, 0)
  if (!lock) return out.fill(0, 3, 6).fill(1, 6, 7)
  curveDerivative(segments[at], t, way, 0)
  return facing(way, out)
}

/**
 * The turn that points −Z, where a camera looks, along `direction`, kept upright, into `out` after
 * the place: turned about Y to its heading, then tilted about X to its slope — no roll. None for a
 * direction of no length; a heading of none for a rail running straight up or down.
 */
function facing(direction: Float64Array, out: Float64Array): Float64Array {
  const x = direction[0]
  const y = direction[1]
  const z = direction[2]
  const flat = Math.hypot(x, z)
  if (flat + Math.abs(y) < 1e-12) return out.fill(0, 3, 6).fill(1, 6, 7)
  // Half the angles: a quaternion turns by twice its own.
  const yaw = (flat < 1e-12 ? 0 : Math.atan2(-x, -z)) / 2
  const pitch = Math.atan2(y, flat) / 2
  out[3] = Math.cos(yaw) * Math.sin(pitch)
  out[4] = Math.sin(yaw) * Math.cos(pitch)
  out[5] = -Math.sin(yaw) * Math.sin(pitch)
  out[6] = Math.cos(yaw) * Math.cos(pitch)
  return out
}

/** Where a camera rail's mount stands in its frame, as its document says: what its children hang
 *  at (`mountOf`). */
export function railMount(rail: ActorOf<'cameraRail'>): Transform {
  const lock = rail.lockOrientation === true
  const [x = 0, y = 0, z = 0, qx = 0, qy = 0, qz = 0, qw = 1] = railPose(
    railCurve(rail.points),
    rail.mountPosition,
    lock,
    new Float64Array(7),
  )
  return {
    position: [tidy(x), tidy(y), tidy(z)],
    rotation: lock ? eulerOf([qx, qy, qz, qw]) : [0, 0, 0],
    scale: [1, 1, 1],
  }
}
