import type { Vec3 } from './level'

/** What a Fog Sphere of the scene may set: every field absent keeps the engine's own value. */
export type FogSphereSettings = {
  radialDensity: number
  heightDensity: number
  heightFalloff: number
  heightOffset: number
  scatteringDistribution: number
  albedo: string
  emissive: string
  emissiveIntensity: number
  startDistance: number
  sortPriority: number
}

/** The engine's own values (`SceneFogSphere`), which its schema does not publish:
 *  `fogSpheres.engine.test.ts` holds them to what the engine resolves. Its emissive light
 *  is a colour here, times a strength. */
export const FOG_SPHERE_DEFAULTS: FogSphereSettings = {
  radialDensity: 1,
  heightDensity: 1,
  heightFalloff: 1000,
  heightOffset: 0,
  scatteringDistribution: 0.2,
  albedo: '#ffffff',
  emissive: '#000000',
  emissiveIntensity: 1,
  startDistance: 0,
  sortPriority: 0,
}

/** The ranges the engine holds the fields to. */
export const FOG_SPHERE_RANGES = {
  heightFalloff: { min: 1 },
  scatteringDistribution: { min: 0, max: 0.999 },
  sortPriority: { min: -127, max: 127 },
}

/** Metres: the radius of a fog sphere at a scale of 1. */
export const FOG_SPHERE_RADIUS = 5

/** The scale a sphere's drawing takes under a node whose axes are `lengths` long in the world, so
 *  that it stays round and as large as the fog: the engine scales it by the longest axis alone. */
export function roundScale(lengths: Vec3): Vec3 {
  const longest = Math.max(...lengths)
  const of = (length: number) => (length > 0 ? longest / length : 1)
  return [of(lengths[0]), of(lengths[1]), of(lengths[2])]
}
