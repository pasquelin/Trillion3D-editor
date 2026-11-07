import type { World } from 'trillion3d'
import type { AttenuationSettings } from '@/model/sound'
import { turned, type Pose, type Vec3 } from '@/runtime/audio/attenuation'
import { DEG, type V3 } from '@shared/vec3'
import { arcSegments, boxEdges, createGuideSet } from './viewAids'

/**
 * The attenuation visualizer: the selected sound's shape at full volume in the inner colour, and
 * where its falloff ends in the outer one — a sphere, a box, an upright capsule or a cone toward
 * the actor's -Z. Engine guides, hidden behind what stands in front of them; never lit, picked nor
 * captured.
 */

/** Orange (255, 153, 0) for the falloff's end, a darker orange (216, 130, 0) for full volume. */
export const OUTER_COLOUR = '#ff9900'
export const INNER_COLOUR = '#d88200'

const AROUND = 48

type Segments = number[]

/** A circle of `radius` in the plane of the axes `u` and `v`, round `centre`, as segments. */
const circle = (centre: V3, u: V3, v: V3, radius: number, from?: number, to?: number) =>
  arcSegments(centre, u, v, radius, AROUND, from, to)

const X: V3 = { x: 1, y: 0, z: 0 }
const Y: V3 = { x: 0, y: 1, z: 0 }
const Z: V3 = { x: 0, y: 0, z: 1 }

function sphere(radius: number): Segments {
  const origin: V3 = { x: 0, y: 0, z: 0 }
  return [
    ...circle(origin, X, Y, radius),
    ...circle(origin, Y, Z, radius),
    ...circle(origin, Z, X, radius),
  ]
}

const box = ([x, y, z]: Vec3): Segments => boxEdges({ x: -x, y: -y, z: -z }, { x, y, z })

/** A wire capsule, standing on the actor's up: two rings, four sides, four arcs. */
function capsule(radius: number, halfHeight: number): Segments {
  const reach = Math.max(0, halfHeight - radius)
  const top: V3 = { x: 0, y: reach, z: 0 }
  const bottom: V3 = { x: 0, y: -reach, z: 0 }
  const segments: Segments = [...circle(top, X, Z, radius), ...circle(bottom, X, Z, radius)]
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ])
    segments.push(dx * radius, reach, dz * radius, dx * radius, -reach, dz * radius)
  segments.push(...circle(top, X, Y, radius, 0, Math.PI), ...circle(top, Z, Y, radius, 0, Math.PI))
  segments.push(
    ...circle(bottom, X, Y, radius, Math.PI, Math.PI * 2),
    ...circle(bottom, Z, Y, radius, Math.PI, Math.PI * 2),
  )
  return segments
}

/** A wire cone capped by a sphere, toward -Z from its apex: the cap's rim, four sides, two arcs. */
function cone(length: number, angleDeg: number, apexZ: number): Segments {
  const angle = Math.min(180, angleDeg) * DEG
  const apex: V3 = { x: 0, y: 0, z: apexZ }
  const rim = length * Math.sin(angle)
  const depth = length * Math.cos(angle)
  const centre: V3 = { x: 0, y: 0, z: apexZ - depth }
  const segments: Segments = [...circle(centre, X, Y, rim)]
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ])
    segments.push(0, 0, apexZ, dx * rim, dy * rim, apexZ - depth)
  // The cap: arcs of the sphere of `length` round the apex, from one side of the cone to the other.
  const down: V3 = { x: 0, y: 0, z: -1 }
  segments.push(
    ...circle(apex, down, X, length, -angle, angle),
    ...circle(apex, down, Y, length, -angle, angle),
  )
  return segments
}

/** The inner and outer shapes in the sound's own frame. */
export function attenuationShapes(settings: AttenuationSettings): {
  inner: Segments
  outer: Segments
} {
  const falloff = settings.falloffDistance
  switch (settings.shape) {
    case 'sphere':
      return { inner: sphere(settings.radius), outer: sphere(settings.radius + falloff) }
    case 'box': {
      const [x, y, z] = settings.extent
      return { inner: box(settings.extent), outer: box([x + falloff, y + falloff, z + falloff]) }
    }
    case 'capsule':
      return {
        inner: capsule(settings.radius, settings.halfHeight),
        outer: capsule(settings.radius + falloff, settings.halfHeight + falloff),
      }
    case 'cone': {
      const apex = settings.coneOffset
      return {
        inner: cone(settings.radius + apex, settings.coneAngle, apex),
        outer: cone(
          settings.radius + falloff + apex,
          settings.coneAngle + settings.coneFalloffAngle,
          apex,
        ),
      }
    }
  }
}

/** Segments of the sound's frame placed where it stands in the world. */
export function placed(segments: Segments, pose: Pose): Segments {
  const out: Segments = []
  for (let at = 0; at < segments.length; at += 3) {
    const [x, y, z] = turned(
      [segments[at] ?? 0, segments[at + 1] ?? 0, segments[at + 2] ?? 0],
      pose.quaternion,
    )
    out.push(x + pose.position[0], y + pose.position[1], z + pose.position[2])
  }
  return out
}

/** The shapes of the selected sounds in a world, redrawn only when what they show moved. */
export function createSoundAids(world: World) {
  const guides = createGuideSet(world)
  return {
    show(sounds: readonly { settings: AttenuationSettings; pose: Pose }[]) {
      guides.draw(JSON.stringify(sounds), () =>
        sounds.flatMap(({ settings, pose }) => {
          // Nothing drawn for a sound that does not attenuate.
          if (!settings.attenuate) return []
          const { inner, outer } = attenuationShapes(settings)
          const lines = (shape: Segments, color: string) =>
            world.guides.lines({ positions: placed(shape, pose), color })
          return settings.falloffDistance > 0
            ? [lines(outer, OUTER_COLOUR), lines(inner, INNER_COLOUR)]
            : [lines(outer, OUTER_COLOUR)]
        }),
      )
    },
    setVisible: guides.setVisible,
    dispose: guides.dispose,
  }
}
