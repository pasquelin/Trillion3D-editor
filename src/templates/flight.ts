import type { Actor, Component, Vec3 } from '@/model/level'
import { box, degrees, group, mesh, surface } from './build'
import { field, MACHINE_DAMPING } from './circuit'
import { CLIMB, GRASS, GROUND, MARK, OBSTACLE } from './playground'

/** ADS's `airfieldLevel`, `mountainLevel` and `planeNodes`: the aircraft template's map. */

const RUNWAY = { width: 30, height: 0.4, depth: 600 }
const HANGAR = { width: 24, height: 8, depth: 40 }
const HANGAR_X = 60
const HANGAR_Z = [-180, 0, 180]
const STRIP_PROUD = 0.12

/** Decor: the plane meets the level's five-metre ground, not the 0.4 m strip. */
export function airfield(): Actor[] {
  const holder = group('Airfield')
  return [
    holder,
    box('Runway', [RUNWAY.width, RUNWAY.height, RUNWAY.depth], {
      position: [0, STRIP_PROUD - RUNWAY.height / 2, 0],
      material: surface(GROUND),
      parentId: holder.id,
    }),
    ...[-1, 1].flatMap(side =>
      HANGAR_Z.map(z =>
        box(
          `Hangar ${side < 0 ? 'West' : 'East'} ${z}`,
          [HANGAR.width, HANGAR.height, HANGAR.depth],
          {
            position: [side * HANGAR_X, HANGAR.height / 2, z],
            material: surface(OBSTACLE),
            parentId: holder.id,
          },
        ),
      ),
    ),
  ]
}

/** How far the world reaches, edge to edge: −1000 to +1000. */
export const MOUNTAIN_WORLD = 2000
const LOW = 60
const HIGH = 240
const CLOUD_FLOOR = 260
const CLOUD_RISE = 90

function country(): Actor[] {
  const land = group('Country')
  const strips: Actor[] = [land]
  for (let index = 0; index < 6; index++)
    for (const [side, name] of [
      [-1, `Field West ${index + 1}`],
      [1, `Field East ${index + 1}`],
    ] satisfies [number, string][])
      strips.push(
        field(
          name,
          [side * 300, 0.05, -650 + index * 260],
          500,
          250,
          surface(index % 2 === 0 ? GRASS : CLIMB),
          land.id,
        ),
      )
  for (const line of [
    { x: -620, width: 80, color: MARK, name: 'River' },
    { x: 640, width: 36, color: GROUND, name: 'Road' },
  ])
    strips.push(field(line.name, [line.x, 0.06, 0], line.width, 1400, surface(line.color), land.id))
  return strips
}

/** Weather, drawn and never felt. */
function clouds(): Actor[] {
  const sky = group('Clouds')
  const spots = [
    { x: -420, z: -300, size: 260 },
    { x: 380, z: -700, size: 300 },
    { x: -660, z: -480, size: 220 },
    { x: 600, z: 200, size: 280 },
    { x: -150, z: 620, size: 320 },
    { x: 700, z: -160, size: 240 },
    { x: -540, z: 620, size: 200 },
  ]
  return [
    sky,
    ...spots.map((spot, index) =>
      box(`Cloud ${index + 1}`, [spot.size, CLOUD_RISE, spot.size * 0.7], {
        position: [spot.x, CLOUD_FLOOR + (index % 3) * 70, spot.z],
        material: surface('#f2f5f8'),
        castShadow: false,
        parentId: sky.id,
      }),
    ),
  ]
}

type Peak = { x: number; z: number; radius: number; height: number }

function peaks(): Peak[] {
  const ridge = (side: number): Peak[] =>
    Array.from({ length: 5 }, (_, index) => ({
      x: side * (300 + (index % 2) * 110),
      z: -160 - index * 150,
      radius: 90 + (index % 3) * 40,
      height: LOW + ((index * 47) % (HIGH - LOW)),
    }))
  return [
    ...ridge(-1),
    ...ridge(1),
    { x: 0, z: -780, radius: 190, height: HIGH },
    { x: -500, z: -560, radius: 150, height: 190 },
    { x: 500, z: -570, radius: 140, height: 175 },
    { x: -600, z: 420, radius: 160, height: 165 },
    { x: 620, z: 520, radius: 130, height: 140 },
    { x: 80, z: 760, radius: 150, height: 130 },
  ]
}

export function mountains(): Actor[] {
  const massif = group('Massif')
  return [
    ...country(),
    ...clouds(),
    massif,
    // A cylinder with no top is ADS's cone; fixed, or the massif falls through the world.
    ...peaks().map((peak, index) =>
      mesh(
        'cylinder',
        `Peak ${index + 1}`,
        { radiusTop: 0, radiusBottom: peak.radius, height: peak.height },
        {
          position: [peak.x, peak.height / 2, peak.z],
          rotation: [0, degrees(index * 0.7), 0],
          material: surface(OBSTACLE),
          parentId: massif.id,
          physics: 'static',
        },
      ),
    ),
  ]
}

export const PLANE_NAME = 'Aeroplane'
/** ADS's `Aircraft` as the template tunes it: a light single. */
const AIRCRAFT = {
  maxThrust: 16_000,
  wingArea: 20,
  stallAngle: 16,
  agility: 1.2,
  drag: 0.04,
}

const FUSELAGE: Vec3 = [1.3, 1.3, 9]
const WING: Vec3 = [12, 0.24, 1.7]
const TAILPLANE: Vec3 = [4.2, 0.2, 1.1]
const FIN: Vec3 = [0.2, 1.7, 1.2]
const TAIL_Z = 3.8

/** The fuselage is the body the physics feels; the surfaces hang off it, felt by nothing. */
export function plane(at: Vec3, pilot: Component[]): Actor[] {
  const fuselage = box(PLANE_NAME, FUSELAGE, {
    position: at,
    material: surface('#e2e6ec'),
    physics: 'dynamic',
    mass: 900,
    aircraft: AIRCRAFT,
    engine: { physics: { damping: MACHINE_DAMPING } },
    components: pilot,
  })
  const part = (size: Vec3, position: Vec3, name: string, color: string) =>
    box(name, size, { position, material: surface(color), parentId: fuselage.id })
  return [
    fuselage,
    part(WING, [0, -0.2, -0.3], 'Wing', '#c8ced8'),
    part(TAILPLANE, [0, 0.3, TAIL_Z], 'Tailplane', '#c8ced8'),
    part(FIN, [0, 1.1, TAIL_Z], 'Fin', '#c9453d'),
    part([0.3, 1.9, 0.12], [0, 0, -FUSELAGE[2] / 2 - 0.1], 'Propeller', '#26282e'),
  ]
}
