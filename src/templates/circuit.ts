import type { Actor, JsonValue, MaterialDesc, Vec3 } from '@/model/level'
import {
  aimed,
  box,
  degrees,
  group,
  LYING_FLAT,
  mesh,
  radians,
  surface,
  wrapDegrees,
} from './build'
import { closedCurve, offsetRun, pieces, sampled, turnRadiusAt, type Point } from './curve'
import { CLIMB, GRASS, GROUND, MARK, OBSTACLE } from './playground'

/**
 * ADS's `circuitLevel` and `carNodes`: a closed track written by its centre line, and the car
 * standing on its grid. ADS sweeps each band as one mitred ribbon; the editor has no such shape,
 * so a band is a row of boxes along the very same run (see `pieces`).
 */

const TRACK_WIDTH = 12
const TARMAC_DEPTH = 0.2
const TARMAC_PROUD = 0.03
const LINE_DEPTH = 0.04
const KERB_HEIGHT = 0.07
const KERB_THICKNESS = 2
const KERB_BITE = 0.75
const KERB_INNER = TRACK_WIDTH / 2 - KERB_BITE
const BARRIER_HEIGHT = 0.9
const BARRIER_THICKNESS = 0.6
const BARRIER_CLEARANCE = 3
const MARKS = 24
const BASE_RADIUS = 95
const OVAL_PULL = 0.2
const SYMMETRY_BREAK = 0.08
/** ADS's ribbon sections: fifteen per mark. */
const CURVE_SEGMENTS = MARKS * 15
/** Boxes per band: one every five of ADS's sections, a little over 8 m on a 600 m lap. */
const BOXES = CURVE_SEGMENTS / 5
const LINE_AHEAD = 6
const CAR_BEHIND = 3

/** ADS's `circuitLine`: polar, so the loop cannot cross itself. */
function circuitLine(atHeight: number): Point[] {
  return Array.from({ length: MARKS }, (_, index) => {
    const angle = (index / MARKS) * Math.PI * 2
    const radius =
      BASE_RADIUS * (1 + OVAL_PULL * Math.cos(2 * angle) + SYMMETRY_BREAK * Math.sin(3 * angle))
    return { x: Math.sin(angle) * radius, y: atHeight, z: Math.cos(angle) * radius }
  })
}

const CENTRE = closedCurve(circuitLine(0))
const CENTRE_RUN = sampled(CENTRE, CURVE_SEGMENTS)

/** The straightest stretch over a car's length either side: where ADS lays the grid. */
function straightest(): number {
  const reach = Math.max(2, Math.round((CENTRE_RUN.length * 8) / CENTRE.length))
  const radii = CENTRE_RUN.map((_, at) => turnRadiusAt(CENTRE_RUN, at, reach))
  return radii.indexOf(Math.max(...radii))
}

const GRID_U = straightest() / CENTRE_RUN.length

/** A point `ahead` metres along the track from the grid, and the heading there (radians). */
function alongCurve(ahead: number): { at: Point; yaw: number } {
  const step = ahead / CENTRE.length
  const at = CENTRE.at(GRID_U + step)
  const next = CENTRE.at(GRID_U + step + 1 / CENTRE.length)
  return { at: { x: at.x, y: 0, z: at.z }, yaw: Math.atan2(next.x - at.x, next.z - at.z) }
}

const START = alongCurve(CAR_BEHIND)

/** A band of the track, as boxes standing on `bottom`, under a group of the band's name. */
function band(
  run: readonly Point[],
  spec: {
    width: number
    height: number
    bottom: number
    color: string
    name: string
    felt: boolean
  },
  parentId: string,
): Actor[] {
  const holder = group(spec.name, { parentId })
  const coarse = run.filter((_, at) => at % (run.length / BOXES) === 0)
  return [
    holder,
    ...pieces(coarse, spec.width).map((piece, at) =>
      box(`${spec.name} ${at + 1}`, [spec.width, spec.height, piece.length], {
        position: [piece.centre.x, spec.bottom + spec.height / 2, piece.centre.z],
        rotation: [0, degrees(piece.yaw), 0],
        material: surface(spec.color),
        parentId: holder.id,
        physics: spec.felt ? 'static' : 'none',
        // Flat and 250 m across: one shadow texel covers metres there (ADS turns it off too).
        castShadow: spec.felt,
      }),
    ),
  ]
}

/** ADS's `fieldNode`: a plane on the ground that neither throws nor catches a shadow. */
export function field(
  name: string,
  at: Vec3,
  width: number,
  depth: number,
  material: MaterialDesc,
  parentId: string,
): Actor {
  return mesh(
    'plane',
    name,
    { width, height: depth },
    {
      position: at,
      rotation: LYING_FLAT,
      material,
      castShadow: false,
      parentId,
    },
  )
}

/** None of it is felt: a car that clips the scenery is not where a lap is decided. */
function surroundings(): Actor[] {
  const grounds = group('Grounds')
  const posts = Array.from({ length: 10 }, (_, index) => {
    const angle = (index / 10) * Math.PI * 2
    return mesh(
      'cylinder',
      `Post ${index + 1}`,
      { radiusTop: 0.2, radiusBottom: 0.2, height: 4 },
      {
        position: [Math.sin(angle) * 162, 2, Math.cos(angle) * 162],
        material: surface(MARK),
        parentId: grounds.id,
      },
    )
  })
  return [
    grounds,
    field('Grass', [0, 0.02, 0], 340, 340, surface(GRASS), grounds.id),
    box('Paddock', [46, 7, 18], {
      position: [0, 3.5, BASE_RADIUS * (1 + OVAL_PULL) + 58],
      material: surface(OBSTACLE),
      parentId: grounds.id,
    }),
    ...posts,
  ]
}

function sides(
  parentId: string,
  spec: { offset: number; width: number; height: number; color: string; name: string },
): Actor[] {
  return [-1, 1].flatMap(side =>
    band(
      sampled(closedCurve(offsetRun(circuitLine(0), side * spec.offset)), CURVE_SEGMENTS),
      { ...spec, bottom: 0, felt: true, name: `${spec.name} ${side < 0 ? 'Left' : 'Right'}` },
      parentId,
    ),
  )
}

export function circuit(): Actor[] {
  const holder = group('Circuit')
  const line = alongCurve(CAR_BEHIND + LINE_AHEAD)
  return [
    holder,
    ...surroundings(),
    ...band(
      CENTRE_RUN,
      {
        width: TRACK_WIDTH,
        height: TARMAC_DEPTH,
        bottom: TARMAC_PROUD - TARMAC_DEPTH,
        color: GROUND,
        name: 'Tarmac',
        felt: false,
      },
      holder.id,
    ),
    ...sides(holder.id, {
      offset: KERB_INNER + KERB_THICKNESS / 2,
      width: KERB_THICKNESS,
      height: KERB_HEIGHT,
      color: CLIMB,
      name: 'Kerb',
    }),
    ...sides(holder.id, {
      offset: KERB_INNER + KERB_THICKNESS + BARRIER_CLEARANCE + BARRIER_THICKNESS / 2,
      width: BARRIER_THICKNESS,
      height: BARRIER_HEIGHT,
      color: OBSTACLE,
      name: 'Barrier',
    }),
    box('Start Line', [KERB_INNER * 2, LINE_DEPTH, 1.5], {
      position: [line.at.x, TARMAC_PROUD + LINE_DEPTH / 2, line.at.z],
      rotation: [0, degrees(line.yaw), 0],
      material: surface(MARK),
      parentId: holder.id,
    }),
  ]
}

/** The car: ADS's `carNodes`, and the wheels' sizes of the `Vehicle` component it is drawn with. */
export const CAR_NAME = 'Car'
const WHEEL = { radius: 0.35, width: 0.25 }

const HALF_WIDTH = 0.9
const HALF_HEIGHT = 0.3
const HALF_LENGTH = 2
const AXLE_Z = 1.35
const AXLE_Y = -0.35
const RIDE_HEIGHT = WHEEL.radius - AXLE_Y

const WHEELS = [
  { corner: 'Wheel Front Left', x: -HALF_WIDTH, z: -AXLE_Z },
  { corner: 'Wheel Front Right', x: HALF_WIDTH, z: -AXLE_Z },
  { corner: 'Wheel Rear Left', x: -HALF_WIDTH, z: AXLE_Z },
  { corner: 'Wheel Rear Right', x: HALF_WIDTH, z: AXLE_Z },
]

export const WHEEL_NAMES = WHEELS.map(wheel => `${CAR_NAME} ${wheel.corner}`)

/**
 * The engine's car (`engine.schema` objects=vehicle) as the circuit drives it: ADS's `Vehicle`
 * component — all four wheels driven, a 30° lock, 40 cm of travel, 500 N·m — on Jolt's five gears.
 */
export const VEHICLE: Record<string, JsonValue> = {
  kind: 'car',
  wheels: WHEEL_NAMES,
  wheelRadius: WHEEL.radius,
  wheelWidth: WHEEL.width,
  suspensionTravel: 0.4,
  maxSteerAngle: radians(30),
  maxTorque: 500,
  drive: 'all',
  gears: [2.66, 1.78, 1.3, 1, 0.74],
}

/** Jolt's own damping, which a driven or flown body keeps. */
export const MACHINE_DAMPING = { linear: 0.05, angular: 0.05 }

/** The car on its grid, its nose down the track; its camera rig and camera seated behind it. */
export function car(carScript: Actor['components']): Actor[] {
  const turn = START.yaw + Math.PI
  const position: Vec3 = [START.at.x, START.at.y + RIDE_HEIGHT, START.at.z]
  const body = box(CAR_NAME, [HALF_WIDTH * 2, HALF_HEIGHT * 2, HALF_LENGTH * 2], {
    position,
    rotation: [0, wrapDegrees(degrees(turn)), 0],
    material: surface('#c9453d'),
    physics: 'dynamic',
    mass: 1500,
    engine: { vehicle: VEHICLE, physics: { damping: MACHINE_DAMPING } },
    components: carScript,
  })
  return [
    body,
    box('Cabin', [1.5, 0.6, 2], {
      position: [0, HALF_HEIGHT + 0.3, 0.2],
      material: surface('#2d3038'),
      parentId: body.id,
    }),
    ...WHEELS.map((wheel, at) =>
      mesh(
        'cylinder',
        WHEEL_NAMES[at] ?? wheel.corner,
        {
          radiusTop: WHEEL.radius,
          radiusBottom: WHEEL.radius,
          height: WHEEL.width,
        },
        {
          position: [wheel.x, AXLE_Y, wheel.z],
          rotation: [0, 0, 90],
          material: surface('#26282e'),
          parentId: body.id,
        },
      ),
    ),
  ]
}

/** ADS's car `SpringArm`: eight metres behind, 2.4 above the body, kept behind its nose. */
export const CAR_ARM = { distance: 8, height: 2.4 }

/** Where that arm seats its camera at rest, and the camera's turn (ADS's `armRest`). */
export function carCamera(): { position: Vec3; rotation: Vec3; target: Vec3 } {
  const turn = START.yaw + Math.PI
  const pivot: Vec3 = [START.at.x, RIDE_HEIGHT + CAR_ARM.height, START.at.z]
  const position: Vec3 = [
    pivot[0] + Math.sin(turn) * CAR_ARM.distance,
    pivot[1],
    pivot[2] + Math.cos(turn) * CAR_ARM.distance,
  ]
  return { position, rotation: aimed(position, pivot), target: pivot }
}
