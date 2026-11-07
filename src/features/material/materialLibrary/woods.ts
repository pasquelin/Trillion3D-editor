import type { GraphPin } from '@/model/materialAsset'
import { graphKit, type GraphKit, type Template } from './graphKit'
import { litSurface, physicalSurface } from './surfaces'

type Wood = {
  dark: string
  light: string
  rings: number
  roughness: number
  /** A varnish over it. */
  coat?: boolean
}

/**
 * The colour of a trunk at `at`: rings about its upright axis, warped, the tone within each ring
 * growing darker toward its edge, and fine fibres stretched along the height.
 */
const woodAt = (g: GraphKit, at: GraphPin, { dark, light, rings, roughness }: Wood) => {
  const warp = g.noise(g.mul(at, g.constant([0.7, 0.12, 0.7])), { levels: 3, min: -1, max: 1 })
  const radius = g.length(g.mask(at, 'rb'))
  const ring = g.frac(g.add(g.mul(radius, g.scalar('Rings', rings)), g.mul(warp, 2.5)))
  const fibre = g.noise(g.mul(at, g.constant([220, 3, 220])), { levels: 2 })
  const tone = g.lerp(g.color('Light', light), g.color('Dark', dark), g.pow(ring, 2.2))
  return {
    color: g.mul(tone, g.lerp(0.8, 1.05, fibre)),
    roughness: g.add(g.scalar('Roughness', roughness), g.mul(fibre, 0.1)),
  }
}

/** Solid wood, the object's origin the heart of the trunk: rings on top, streaks on the sides. */
const wood =
  (spec: Wood): Template =>
  table => {
    const g = graphKit(
      table,
      'surface',
      spec.coat
        ? {
            surface: physicalSurface(spec.light, spec.roughness),
            properties: { shadingModel: 'clearCoat' },
          }
        : { surface: litSurface(spec.light, spec.roughness) },
    )
    const { color, roughness } = woodAt(g, g.solid(), spec)
    g.out('baseColor', color)
    g.out('roughness', roughness)
    if (spec.coat) {
      g.out('clearCoat', g.constant(1))
      g.out('clearCoatRoughness', g.scalar('VarnishRoughness', 0.06))
    }
    return g.finish()
  }

/** Boards side by side by the first coordinate, each cut from its own place in the trunk. */
const planks: Template = table => {
  const spec: Wood = { dark: '#5a3a1e', light: '#a57a48', rings: 27, roughness: 0.5 }
  const g = graphKit(table, 'surface', { surface: litSurface(spec.light, spec.roughness) })
  const uv = g.uv()
  const across = g.mul(g.mask(uv, 'r'), g.scalar('Planks', 6))
  const board = g.floor(across)
  const seed = g.hash(g.append(board, board))
  const inBoard = g.frac(across)
  const at = g.append(
    g.append(g.add(g.mul(inBoard, 0.25), g.mul(seed, 40)), g.mask(uv, 'g')),
    g.mul(seed, 23),
  )
  const { color, roughness } = woodAt(g, g.mul(at, g.constant([1, 2.5, 1])), spec)
  const gap = g.ramp(g.joint(across), 0.01, 0.015)
  g.out('baseColor', g.mul(color, g.lerp(0.25, 1, gap)))
  g.out('roughness', roughness)
  g.out('ambientOcclusion', g.lerp(0.4, 1, gap))
  return g.finish()
}

/** Burnt wood: black cracks of charcoal over grain, and embers along them by `Ember`. */
const charred: Template = table => {
  const spec: Wood = { dark: '#050505', light: '#26211d', rings: 21, roughness: 0.85 }
  const g = graphKit(table, 'surface', { surface: litSurface(spec.light, spec.roughness) })
  const at = g.solid()
  const { color, roughness } = woodAt(g, at, spec)
  const cracks = g.noise(g.mul(at, g.constant([5, 2, 5])), { levels: 3, turbulence: true })
  const line = g.oneMinus(g.ramp(cracks, 0.02, 0.12))
  g.out('baseColor', g.mul(color, g.oneMinus(line)))
  g.out('roughness', roughness)
  g.out('emissive', g.mul(g.color('EmberColor', '#ff4a0f'), g.mul(line, g.scalar('Ember', 2))))
  g.out('normal', g.grain(at, 6, 0.35))
  return g.finish()
}

export const WOODS = {
  oak: wood({ dark: '#6a4a26', light: '#b08a5a', rings: 30, roughness: 0.55 }),
  walnut: wood({ dark: '#2c1a0e', light: '#6b4426', rings: 36, roughness: 0.48 }),
  pine: wood({ dark: '#a9743a', light: '#e2c08a', rings: 18, roughness: 0.6 }),
  mahogany: wood({ dark: '#3c130a', light: '#7c3320', rings: 42, roughness: 0.42 }),
  cherry: wood({ dark: '#6a2c17', light: '#a65a34', rings: 33, roughness: 0.45 }),
  birch: wood({ dark: '#c7a97c', light: '#ecdcbd', rings: 24, roughness: 0.55 }),
  ebony: wood({ dark: '#07060a', light: '#241d1a', rings: 48, roughness: 0.32 }),
  driftwood: wood({ dark: '#6d675c', light: '#b5ad9d', rings: 21, roughness: 0.82 }),
  varnishedWood: wood({ dark: '#4d2a12', light: '#9a5f2c', rings: 30, roughness: 0.4, coat: true }),
  woodPlanks: planks,
  charredWood: charred,
} satisfies Record<string, Template>
