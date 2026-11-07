import type { Geometry, Mesh, Object3D } from 'trillion3d'
import { isMesh } from '@/runtime/actors'
import type { Engine } from './loadEngine'
import { asMarker, lit, shadowless, solid } from './markerPaint'

// AI Desktop Studio's `engines/scene/lightBodies.ts`, on the engine's meshes rather than three's,
// with a body for the editor's one lamp ADS lacks: the rectangle (`rectArea`), a softbox.

type Point = { x: number; y: number; z: number }

/**
 * What a body reads of a lamp — ADS's `LightDescriptor`, for the editor's kinds. The two that aim
 * in ADS aim at a world point, `target`; the editor aims a lamp by turning it, so the point is
 * where its `−Z` lands, one metre ahead. `angle` is the half-opening in radians, as ADS keeps it.
 */
export type LightDescriptor =
  | { kind: 'ambient'; color: string }
  | { kind: 'directional'; color: string; target: Point }
  | { kind: 'hemisphere'; skyColor: string; groundColor: string }
  | { kind: 'point'; color: string }
  | { kind: 'spot'; color: string; angle: number; target: Point }
  | { kind: 'rectArea'; color: string; target: Point }

/**
 * What each kind of lamp is DRAWN as. The ones that aim are built facing +Z, which is what
 * `aimLightMarker` turns onto their target. Only the emitting part takes the lamp's colour; the
 * frame stays neutral.
 */
export function lightBody(
  engine: Engine,
  light: LightDescriptor,
  fill: string,
  edge: string,
): Object3D {
  const parts = partsOf(engine, fill, edge)
  switch (light.kind) {
    case 'ambient':
      return shadowless(diffuseSphere(parts, light.color))
    case 'directional':
      return shadowless(sun(parts, light.color))
    case 'hemisphere':
      return shadowless(skyGlobe(parts, light.skyColor, light.groundColor))
    case 'point':
      return shadowless(bulb(parts, light.color))
    case 'spot':
      return shadowless(spotlight(parts, light.color, light.angle))
    case 'rectArea':
      return shadowless(softbox(parts, light.color))
  }
}

/**
 * What a lamp's own values are WRITTEN into, once the body exists. A slider emits a value per
 * frame, and rebuilding a spot on each one costs 0,56 ms of the 16,6 a frame has — for the same
 * fifteen geometries. Only a change of `kind` is a different body.
 */
export function applyLightBody(engine: Engine, body: Object3D, light: LightDescriptor): void {
  body.traverse(part => {
    if (part.name === BARN_DOOR && light.kind === 'spot') {
      part.rotation.x = doorAngle(light.angle)
      return
    }
    if (!isMesh(part) || Array.isArray(part.material)) return

    if (part.name === GLOW) part.material.color.copy(lit(engine, colourOf(light)))
    if (part.name === SKY && light.kind === 'hemisphere')
      part.material.color.copy(lit(engine, light.skyColor))
    if (part.name === GROUND && light.kind === 'hemisphere') {
      part.material.color.copy(lit(engine, light.groundColor))
    }
  })
}

/** The one colour a lamp glows. A hemisphere has two, and neither of them is this one. */
function colourOf(light: LightDescriptor): string {
  return light.kind === 'hemisphere' ? light.skyColor : light.color
}

const GLOW = 'glow'
const SKY = 'sky'
const GROUND = 'ground'

/** What a spot's four flaps answer to — the hinge, not the plate hanging off it. */
export const BARN_DOOR = 'barn-door'

/** The factories every body is built with, bound to the engine and the frame's two tokens. */
type Parts = ReturnType<typeof partsOf>

function partsOf(engine: Engine, fill: string, edge: string) {
  const geometry = engine.geometry
  return {
    geometry,
    marker: (): Object3D => asMarker(engine.object.group()),
    group: () => engine.object.group(),
    /** A part that GLOWS: the lamp's own colour, lit by nothing, like every piece of a marker. */
    glowing(shape: Geometry, colour: string, name = GLOW): Mesh {
      const material = engine.material.meshBasic({ color: lit(engine, colour) })
      const part = engine.object.mesh(shape, material)
      part.name = name
      return part
    },
    /** A part of the frame, flat: no relief to shade, and no outline worth a draw call. */
    flat: (shape: Geometry, colour = fill): Mesh =>
      engine.object.mesh(shape, engine.material.meshBasic({ color: colour })),
    solid: (shape: Geometry): Mesh => solid(engine, shape, fill, edge),
    edge,
  }
}

/** A hoop 6 mm thick: past this, the extra segments cost triangles nobody can see. */
const RING_TUBE = 0.006
const RING_SEGMENTS = 14

const SUN_RAYS = 8

/** A sun: a globe in a crown of rays, and a shaft running to the point it lights. */
function sun(parts: Parts, colour: string): Object3D {
  const { geometry: g } = parts
  const body = parts.marker()
  body.add(parts.glowing(g.sphere(0.085, 12, 8), colour))

  // Across the beam rather than around it: the crown is read from where the light lands.
  for (let index = 0; index < SUN_RAYS; index += 1) {
    const ray = parts.glowing(g.box(0.022, 0.07, 0.022), colour)
    const around = (index / SUN_RAYS) * Math.PI * 2
    ray.position.set(Math.cos(around) * 0.135, Math.sin(around) * 0.135, 0)
    ray.rotation.z = around - Math.PI / 2
    body.add(ray)
  }

  body.add(...beamArrow(parts, 0.15))
  return body
}

/** The shaft and tip a sun points with, starting `from` along +Z. */
function beamArrow(parts: Parts, from: number): Mesh[] {
  const { geometry: g } = parts
  const shaft = parts.solid(g.cylinder(0.012, 0.012, 0.14, 8))
  shaft.rotation.x = Math.PI / 2
  shaft.position.z = from

  const tip = parts.solid(g.cylinder(0, 0.04, 0.07, 12))
  tip.rotation.x = Math.PI / 2
  tip.position.z = from + 0.105
  return [shaft, tip]
}

const SPOT_NOSE = 0.1
const SPOT_LENGTH = 0.2
const SPOT_DOORS = 4

/** A studio spotlight: a flared housing, a coloured lens, four barn doors, a yoke and a foot. */
function spotlight(parts: Parts, colour: string, angle: number): Object3D {
  const { geometry: g } = parts
  const body = parts.marker()

  const housing = parts.solid(g.cylinder(SPOT_NOSE, 0.07, SPOT_LENGTH, 16))
  housing.rotation.x = Math.PI / 2

  const lens = parts.glowing(g.circle(SPOT_NOSE * 0.85, 16), colour)
  lens.position.z = SPOT_LENGTH / 2 + 0.001

  // Flat rather than shaded: a hoop that thin has no relief to show.
  const yoke = parts.flat(g.torus(0.125, 0.011, 4, RING_SEGMENTS, Math.PI))
  yoke.rotation.set(Math.PI / 2, 0, 0)

  const foot = parts.solid(g.cylinder(0.045, 0.055, 0.03, 10))
  foot.position.y = -0.14

  body.add(housing, lens, yoke, foot)
  for (let index = 0; index < SPOT_DOORS; index += 1) body.add(barnDoor(parts, index, angle))
  return body
}

/** A quarter turn is shut — the flap lies along the beam; half the cone off it is where it sits. */
function doorAngle(angle: number): number {
  return Math.PI / 2 - angle / 2
}

/**
 * A flap hinged on the RIM, opened to half the cone. Two objects rather than one: the spin puts
 * the hinge at its quarter of the rim, and the tilt then turns about that hinge's own axis —
 * written as one Euler, the tilt turned about the body's axis and two flaps never opened at all.
 */
function barnDoor(parts: Parts, index: number, angle: number): Object3D {
  const spin = parts.group()
  spin.position.z = SPOT_LENGTH / 2
  spin.rotation.z = (index / SPOT_DOORS) * Math.PI * 2

  const hinge = parts.group()
  hinge.name = BARN_DOOR
  hinge.position.y = SPOT_NOSE
  hinge.rotation.x = doorAngle(angle)

  const flap = parts.flat(parts.geometry.box(0.13, 0.1, 0.005))
  flap.position.y = 0.05
  hinge.add(flap)
  spin.add(hinge)
  return spin
}

const BULB_RAYS = 6

/** A bulb: glass in the lamp's colour, a screw cap, and short rays saying it lights every way. */
function bulb(parts: Parts, colour: string): Object3D {
  const { geometry: g } = parts
  const body = parts.marker()

  const glass = parts.glowing(g.sphere(0.09, 12, 8), colour)
  glass.position.y = 0.05
  body.add(glass)

  for (let index = 0; index < BULB_RAYS; index += 1) {
    const ray = parts.glowing(g.box(0.055, 0.016, 0.016), colour)
    const around = (index / BULB_RAYS) * Math.PI * 2
    ray.position.set(Math.cos(around) * 0.14, 0.05, Math.sin(around) * 0.14)
    ray.rotation.y = -around
    body.add(ray)
  }

  const cap = parts.solid(g.cylinder(0.045, 0.055, 0.08, 12))
  cap.position.y = -0.08
  body.add(cap)
  return body
}

const GLOBE_RADIUS = 0.105

/** A quarter of a circle from `from` to `to` (radians off +Y), as a lathe profile turns it. */
function arc(from: number, to: number): [number, number][] {
  const steps = 6
  return Array.from({ length: steps + 1 }, (_, at) => {
    const polar = from + ((to - from) * at) / steps
    return [Math.max(Math.sin(polar) * GLOBE_RADIUS, 1e-4), Math.cos(polar) * GLOBE_RADIUS]
  })
}

/**
 * A globe halved: sky above, ground below, an equator between them. The only marker that shows
 * two colours, because a hemisphere lamp is the only one that HAS two. The engine's sphere has no
 * opening, so each half is a lathe of a quarter circle.
 */
function skyGlobe(parts: Parts, skyColour: string, groundColour: string): Object3D {
  const { geometry: g } = parts
  const body = parts.marker()

  const sky = parts.glowing(g.lathe(arc(0, Math.PI / 2), 16), skyColour, SKY)
  const ground = parts.glowing(g.lathe(arc(Math.PI / 2, Math.PI), 16), groundColour, GROUND)
  // Both faces: which way a lathe winds is the profile's to decide, and a half seen from inside
  // would vanish.
  for (const half of [sky, ground]) if (!Array.isArray(half.material)) half.material.side = 'double'

  const equator = parts.flat(g.torus(GLOBE_RADIUS + 0.004, RING_TUBE, 4, RING_SEGMENTS), parts.edge)
  equator.rotation.x = Math.PI / 2

  body.add(sky, ground, equator)
  return body
}

/**
 * A core in three rings, deliberately without a front or a back: an ambient light has neither a
 * direction nor a position that means anything, and the shape has to say so.
 */
function diffuseSphere(parts: Parts, colour: string): Object3D {
  const { geometry: g } = parts
  const body = parts.marker()
  body.add(parts.glowing(g.sphere(0.062, 12, 8), colour))

  const ring = (x: number, y: number): Mesh => {
    const hoop = parts.flat(g.torus(0.125, RING_TUBE, 4, RING_SEGMENTS), parts.edge)
    hoop.rotation.set(x, y, 0)
    return hoop
  }

  body.add(ring(0, 0), ring(Math.PI / 2, 0), ring(0, Math.PI / 2))
  return body
}

/**
 * The editor's own: a rectangle lamp has no ADS body, so it gets a softbox — a lit panel facing
 * the beam in a neutral frame, and the sun's arrow saying which way the panel lights.
 */
function softbox(parts: Parts, colour: string): Object3D {
  const { geometry: g } = parts
  const body = parts.marker()

  const frame = parts.solid(g.box(0.26, 0.18, 0.04))
  const panel = parts.glowing(g.plane(0.22, 0.14), colour)
  panel.position.z = 0.021

  body.add(frame, panel, ...beamArrow(parts, 0.1))
  return body
}
