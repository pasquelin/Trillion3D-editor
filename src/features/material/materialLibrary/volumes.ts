import type { MaterialDesc } from '@/model/level'
import { graphKit, type Operand, type Template } from './graphKit'
import { litSurface } from './surfaces'

const volumeSurface = (color: string): MaterialDesc => litSurface(color, 1)

type Medium = {
  albedo: string
  /** What a metre of it takes of the light. */
  density: number
  /** Where noise fills it: metres of its wisps and from which side it moves. */
  wisps?: { scale: number; drift: number[]; speed: number; threshold: number }
  /** How fast it thins with height from the object's origin, per metre. */
  falloff?: number
  glow?: { color: string; intensity: number }
}

/**
 * A medium in the box of the mesh wearing it, voxelised into the fog: its colour, its density
 * through noise where it has wisps, and its own light where it glows. A voxel has a world position
 * and the clock, no coordinates.
 */
const medium =
  ({ albedo, density, wisps, falloff, glow }: Medium): Template =>
  table => {
    const g = graphKit(table, 'volume', { surface: volumeSurface(albedo) })
    const at = wisps || falloff ? g.solid() : null
    let filled: Operand = 1
    if (wisps && at) {
      const drift = g.mul(g.constant(wisps.drift), g.mul(g.time(), g.scalar('Speed', wisps.speed)))
      const moved = g.mul(g.add(at, drift), g.scalar('Scale', wisps.scale))
      filled = g.ramp(g.noise(moved, { levels: 3 }), g.scalar('Threshold', wisps.threshold), 0.3)
    }
    if (falloff && at) {
      const height = g.max(g.mask(at, 'g'), 0)
      filled = g.mul(filled, g.exp(g.mul(height, g.mul(g.scalar('Falloff', falloff), -1))))
    }
    g.out('baseColor', g.color('Albedo', albedo))
    g.out('subsurfaceColor', g.mul(g.scalar('Density', density), filled))
    if (glow) {
      const strength = g.mul(g.scalar('Intensity', glow.intensity), filled)
      g.out('emissive', g.mul(g.color('Glow', glow.color), strength))
    }
    return g.finish()
  }

export const VOLUMES = {
  denseFog: medium({ albedo: '#c9ced3', density: 2 }),
  smokeVolume: medium({
    albedo: '#3a3a3c',
    density: 3,
    wisps: { scale: 1.6, drift: [0.1, -1, 0], speed: 0.5, threshold: 0.42 },
  }),
  poisonGas: medium({
    albedo: '#7fb53a',
    density: 1.6,
    wisps: { scale: 1.2, drift: [0.3, -0.2, 0.1], speed: 0.2, threshold: 0.35 },
    glow: { color: '#4f8f12', intensity: 0.15 },
  }),
  dustCloud: medium({
    albedo: '#b89c72',
    density: 0.8,
    wisps: { scale: 0.9, drift: [-0.8, -0.05, 0.2], speed: 0.3, threshold: 0.4 },
  }),
  groundMist: medium({
    albedo: '#d8dee4',
    density: 1.2,
    wisps: { scale: 0.5, drift: [0.4, 0, 0.2], speed: 0.08, threshold: 0.28 },
    falloff: 2.5,
  }),
  steam: medium({
    albedo: '#f2f4f6',
    density: 1.4,
    wisps: { scale: 2.5, drift: [0, -1, 0], speed: 0.9, threshold: 0.45 },
    falloff: 0.8,
  }),
  sandstorm: medium({
    albedo: '#c49a5a',
    density: 3.5,
    wisps: { scale: 0.5, drift: [-1, -0.05, 0.1], speed: 3, threshold: 0.25 },
  }),
  magicMist: medium({
    albedo: '#b48cff',
    density: 0.9,
    wisps: { scale: 1.1, drift: [0.1, -0.2, 0.2], speed: 0.25, threshold: 0.35 },
    glow: { color: '#8a3cff', intensity: 0.5 },
  }),
  underwaterMurk: medium({
    albedo: '#2f7a7f',
    density: 0.5,
    wisps: { scale: 0.4, drift: [0.1, 0, 0.1], speed: 0.05, threshold: 0.2 },
  }),
  fireGlow: medium({
    albedo: '#2a1408',
    density: 0.7,
    wisps: { scale: 2, drift: [0, -1, 0], speed: 1.2, threshold: 0.42 },
    glow: { color: '#ff6a12', intensity: 2.5 },
  }),
} satisfies Record<string, Template>
