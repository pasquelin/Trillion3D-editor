import { createComponent } from '@/model/factory'
import type { Actor, ActorOf, Component, MaterialDesc, Vec3 } from '@/model/level'
import { box, degrees, group, mesh, surface, type MeshOptions } from './build'
import { scriptPath } from './scripts'

/**
 * ADS's `playgroundLevel`: the set the three character templates open on, built to be walked.
 * Every part is written by its edges, as ADS writes it, so neighbours share their constants.
 */

const HALF_X = 20
const HALF_Z = 16
const FLOOR_DEPTH = 0.5
const WALL_HEIGHT = 4
const WALL_THICKNESS = 0.5
const COURT_HALF_X = 6
const COURT_HALF_Z = 4
const COURT_FLOOR = -2.5
const TERRACE_HEIGHT = 1.5
const TERRACE_EDGE_X = -8
const TERRACE_EDGE_Z = -10
const WALKWAY_HEIGHT = 3
const START_Z = 10
const COURT_WALL = 0.4
const STEP_COUNT = 8
const STEP_RISE = -COURT_FLOOR / STEP_COUNT
const STEP_RUN = 0.6
const RAMP_RUN = 6
const RAMP_WIDTH = 3

/** ADS's `levelParts` palette, to the digit. */
export const GROUND = '#9aa4b0'
export const CLIMB = '#d08c3a'
export const OBSTACLE = '#4e5661'
export const MARK = '#3d7ab8'
export const GRASS = '#6f8257'
const WALL = '#6a737f'

type Bounds = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }

/** A box between six planes; static, as ADS's `solid` makes every part of the set. */
function slab(bounds: Bounds, name: string, material: MaterialDesc, parentId: string): Actor {
  return box(name, [bounds.x1 - bounds.x0, bounds.y1 - bounds.y0, bounds.z1 - bounds.z0], {
    position: [
      (bounds.x0 + bounds.x1) / 2,
      (bounds.y0 + bounds.y1) / 2,
      (bounds.z0 + bounds.z1) / 2,
    ],
    material,
    parentId,
    physics: 'static',
  })
}

type Extent = { x: number; z: number }

function ring(
  span: { inner: Extent; outer: Extent; y0: number; y1: number },
  name: string,
  color: string,
  parentId: string,
): Actor[] {
  const { inner, outer } = span
  const height = { y0: span.y0, y1: span.y1 }
  const sides: [Bounds, string][] = [
    [{ x0: -outer.x, x1: outer.x, z0: -outer.z, z1: -inner.z, ...height }, `${name} North`],
    [{ x0: -outer.x, x1: outer.x, z0: inner.z, z1: outer.z, ...height }, `${name} South`],
    [{ x0: -outer.x, x1: -inner.x, z0: -inner.z, z1: inner.z, ...height }, `${name} West`],
    [{ x0: inner.x, x1: outer.x, z0: -inner.z, z1: inner.z, ...height }, `${name} East`],
  ]
  return sides.map(([bounds, side]) => slab(bounds, side, surface(color), parentId))
}

function floorSlabs(parentId: string): Actor[] {
  return [
    ...ring(
      {
        inner: { x: COURT_HALF_X, z: COURT_HALF_Z },
        outer: { x: HALF_X, z: HALF_Z },
        y0: -FLOOR_DEPTH,
        y1: 0,
      },
      'Floor',
      GROUND,
      parentId,
    ),
    slab(
      {
        x0: -COURT_HALF_X,
        x1: COURT_HALF_X,
        y0: COURT_FLOOR - FLOOR_DEPTH,
        y1: COURT_FLOOR,
        z0: -COURT_HALF_Z,
        z1: COURT_HALF_Z,
      },
      'Court Floor',
      surface(GROUND),
      parentId,
    ),
    slab(
      { x0: -1.5, x1: 1.5, y0: 0, y1: 0.05, z0: START_Z - 1.5, z1: START_Z + 1.5 },
      'Start',
      surface(MARK),
      parentId,
    ),
  ]
}

function courtWalls(parentId: string): Actor[] {
  return ring(
    {
      inner: { x: COURT_HALF_X, z: COURT_HALF_Z },
      outer: { x: COURT_HALF_X + COURT_WALL, z: COURT_HALF_Z + COURT_WALL },
      y0: COURT_FLOOR,
      y1: -FLOOR_DEPTH,
    },
    'Court Wall',
    GROUND,
    parentId,
  )
}

function walls(parentId: string): Actor[] {
  return ring(
    {
      inner: { x: HALF_X - WALL_THICKNESS, z: HALF_Z - WALL_THICKNESS },
      outer: { x: HALF_X, z: HALF_Z },
      y0: 0,
      y1: WALL_HEIGHT,
    },
    'Wall',
    WALL,
    parentId,
  )
}

function courtStair(parentId: string): Actor[] {
  return Array.from({ length: STEP_COUNT }, (_, index) => {
    const x1 = COURT_HALF_X - (STEP_COUNT - 1 - index) * STEP_RUN
    return slab(
      {
        x0: x1 - STEP_RUN,
        x1,
        y0: COURT_FLOOR,
        y1: COURT_FLOOR + (index + 1) * STEP_RISE,
        z0: 1,
        z1: COURT_HALF_Z,
      },
      `Court Step ${index + 1}`,
      surface(CLIMB),
      parentId,
    )
  })
}

function terrace(parentId: string): Actor[] {
  return [
    slab(
      {
        x0: -HALF_X + WALL_THICKNESS,
        x1: TERRACE_EDGE_X,
        y0: 0,
        y1: TERRACE_HEIGHT,
        z0: -HALF_Z + WALL_THICKNESS,
        z1: TERRACE_EDGE_Z,
      },
      'Terrace',
      surface(GROUND),
      parentId,
    ),
    box('Ramp', [RAMP_WIDTH, 0.4, RAMP_RUN], {
      position: [-14, TERRACE_HEIGHT / 2, TERRACE_EDGE_Z + RAMP_RUN / 2],
      rotation: [degrees(Math.atan2(TERRACE_HEIGHT, RAMP_RUN)), 0, 0],
      material: surface(CLIMB),
      parentId,
      physics: 'static',
    }),
  ]
}

function walkway(parentId: string): Actor[] {
  const legs: [number, string][] = [
    [-COURT_HALF_X - 1.5, 'Walkway Leg West'],
    [COURT_HALF_X + 1.5, 'Walkway Leg East'],
  ]
  return [
    slab(
      { x0: -9, x1: 9, y0: WALKWAY_HEIGHT, y1: WALKWAY_HEIGHT + 0.3, z0: -3.2, z1: -1.6 },
      'Walkway',
      surface(CLIMB),
      parentId,
    ),
    ...legs.map(([x, name]) =>
      slab(
        { x0: x - 0.3, x1: x + 0.3, y0: 0, y1: WALKWAY_HEIGHT, z0: -3, z1: -1.8 },
        name,
        surface(OBSTACLE),
        parentId,
      ),
    ),
  ]
}

function jumps(parentId: string): Actor[] {
  const blocks: Actor[] = []
  let x = 3
  for (const [index, gap] of [1, 1.5, 2].entries()) {
    blocks.push(
      slab(
        { x0: x, x1: x + 2, y0: 0, y1: 0.6 + index * 0.15, z0: -14, z1: -12 },
        `Jump Block ${index + 1}`,
        surface(CLIMB),
        parentId,
      ),
    )
    x += 2 + gap
  }
  return blocks
}

function obstacles(parentId: string): Actor[] {
  const pillars: [number, number, string][] = [
    [-14, 6, 'Pillar West'],
    [14, 8, 'Pillar East'],
    [12, -6, 'Pillar North'],
  ]
  return [
    ...pillars.map(([x, z, name]) =>
      mesh(
        'cylinder',
        name,
        { radiusTop: 0.6, radiusBottom: 0.6, height: 3.2 },
        {
          position: [x, 1.6, z],
          material: surface(OBSTACLE),
          parentId,
          physics: 'static',
        },
      ),
    ),
    slab(
      { x0: -COURT_HALF_X, x1: COURT_HALF_X, y0: -0.15, y1: 0, z0: -0.6, z1: 0.6 },
      'Plank',
      surface(CLIMB),
      parentId,
    ),
  ]
}

/** A behaviour ADS gives as a built-in component, here as the template script of the same name. */
export const behaviour = (name: string, props: Component['props']): Component =>
  createComponent('script', { source: scriptPath(name), ...props })

/** Who the beacon and the drone watch: the behaviour scripts read this name as the player. */
export const PLAYED = 'Player'

/** A part the game drives: kinematic, so what moves it carries what stands on it. */
const driven = (options: MeshOptions): MeshOptions => ({ ...options, physics: 'kinematic' })

function travellingMachine(
  parentId: string,
  name: string,
  z: number,
  width: number,
  waypoints: string,
  speed: number,
): Actor {
  return box(
    name,
    [width, 0.3, 2],
    driven({
      position: [-4, COURT_FLOOR + 0.15, z],
      material: surface(CLIMB),
      parentId,
      components: [
        behaviour('Path', { waypoints, speed, mode: 'pingPong', orientToTangent: false }),
      ],
    }),
  )
}

function machines(parentId: string): Actor[] {
  const post = (name: string, position: Vec3): ActorOf<'group'> =>
    group(name, { position, parentId })
  return [
    travellingMachine(parentId, 'Lift', 2, 2, `-4 ${COURT_FLOOR + 0.15} 2, -4 0.15 2`, 1.5),
    travellingMachine(
      parentId,
      'Ferry',
      -2,
      2.5,
      `-4 ${COURT_FLOOR + 0.15} -2, 4 ${COURT_FLOOR + 0.15} -2`,
      2,
    ),
    // ADS's `Spin` (y, 40°/s) is the editor's own rotator.
    box(
      'Turnstile',
      [5, 0.4, 0.4],
      driven({
        position: [0, 0.6, 6],
        material: surface(CLIMB),
        parentId,
        components: [createComponent('rotator', { speed: [0, 40, 0] })],
      }),
    ),
    post('Post West', [-16, TERRACE_HEIGHT + 0.3, -12]),
    post('Post East', [-10, TERRACE_HEIGHT + 0.3, -12]),
    box(
      'Sentry',
      [0.6, 0.6, 0.6],
      driven({
        position: [-16, TERRACE_HEIGHT + 0.3, -12],
        parentId,
        components: [
          behaviour('Patrol', {
            waypoints: 'Post West, Post East',
            speed: 1.5,
            waitSeconds: 1,
            mode: 'pingPong',
          }),
        ],
      }),
    ),
    mesh(
      'sphere',
      'Beacon',
      { radius: 0.3 },
      driven({
        position: [3, 1.8, 6],
        parentId,
        components: [
          behaviour('Orbit', { target: 'Turnstile', radius: 3, speed: 60, height: 1.2 }),
          behaviour('LookAt', { target: PLAYED, turnSpeed: 180 }),
        ],
      }),
    ),
    mesh(
      'sphere',
      'Drone',
      { radius: 0.35 },
      driven({
        position: [3.5, 3, 13],
        parentId,
        components: [
          behaviour('Follow', { target: PLAYED, speed: 2.5, stopDistance: 3, acceleration: 4 }),
          behaviour('LookAt', { target: PLAYED, turnSpeed: 120 }),
        ],
      }),
    ),
  ]
}

/** One group per family, as ADS tidies the set; every part is felt. */
export function playground(): Actor[] {
  const ground = group('Ground')
  const enclosure = group('Enclosure')
  const course = group('Course')
  const machinery = group('Machines')
  return [
    ground,
    enclosure,
    course,
    machinery,
    ...floorSlabs(ground.id),
    ...courtWalls(ground.id),
    ...walls(enclosure.id),
    ...courtStair(course.id),
    ...terrace(course.id),
    ...walkway(course.id),
    ...jumps(course.id),
    ...obstacles(course.id),
    ...machines(machinery.id),
  ]
}

/** Clear of the court, on the start pad the views open on. */
export const STAND_IN_Z = 10
