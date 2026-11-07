import type { MaterialProperties } from '@/model/materialAsset'
import type { MaterialNodeTable } from '@/model/materialNodeTable'
import { graphKit, type GraphKit, type Template } from './graphKit'
import { glowing, litSurface, physicalSurface } from './surfaces'

export const GLOWING = {
  neonRed: glowing('#ff1f2d', 8),
  neonPink: glowing('#ff2fa0', 8),
  neonPurple: glowing('#a03cff', 8),
  neonBlue: glowing('#2a5cff', 9),
  neonCyan: glowing('#1fe0ff', 7),
  neonGreen: glowing('#2bff5a', 7),
  neonYellow: glowing('#ffdf2a', 6),
  neonWhite: glowing('#f4f7ff', 6),
  ledCold: glowing('#d9e8ff', 14),
  ledWarm: glowing('#ffd2a0', 12),
  filament: glowing('#ff9a3c', 22),
  blacklight: glowing('#5a1cff', 5),
} satisfies Record<string, Template>

type Properties = Partial<MaterialProperties>

/** Its own light and nothing else: the basic kind reads the emission as its colour. */
const unlitKit = (table: MaterialNodeTable, color: string, properties: Properties = {}) =>
  graphKit(table, 'surface', {
    surface: litSurface(color, 1, { kind: 'basic' }),
    properties,
  })

/** Light added to what is behind, on both faces: nothing dark to see, no depth to sort. */
const ADDED: Properties = { blendMode: 'additive', twoSided: true }

/** How far a surface turns from the camera: 1 at its edge. */
const edgeOf = (g: GraphKit, exponent: number, base: number) =>
  g.node('fresnel', {}, { constExponent: exponent, constBaseReflectFraction: base })

/** Cracks of fire in a dark crust, slowly flowing: turbulence comes near zero along them. */
const lava: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#1a1210', 0.9) })
  const at = g.mul(g.solid(), g.scalar('Scale', 1.6))
  const flow = g.mul(g.constant([0.3, 0, 0.2]), g.mul(g.time(), g.scalar('Speed', 0.25)))
  const cracks = g.noise(g.add(at, flow), { levels: 4, turbulence: true })
  const heat = g.oneMinus(g.ramp(cracks, 0.02, 0.2))
  const fire = g.lerp(g.color('Hot', '#ff3a00'), g.color('White', '#ffc24a'), g.mul(heat, heat))
  const crust = g.lerp(g.rgb('#2a1c17'), g.rgb('#0f0b0a'), g.noise(at, { scale: 6, levels: 3 }))
  g.out('baseColor', crust)
  g.out('roughness', g.lerp(0.95, 0.55, heat))
  g.out('emissive', g.mul(g.mul(fire, heat), g.scalar('Intensity', 8)))
  g.out('normal', g.grain(at, 5, g.mul(g.oneMinus(heat), 0.5)))
  return g.finish()
}

const hologram: Template = table => {
  const g = unlitKit(table, '#3fd8ff', ADDED)
  const height = g.mask(g.node('worldPosition'), 'g')
  const clock = g.mul(g.time(), g.scalar('Speed', 0.5))
  const lines = g.pulse(g.sub(g.mul(height, g.scalar('Lines', 40)), clock))
  const flicker = g.noise(g.append(g.mul(g.time(), 9), g.constant([0.5, 0.5])), { levels: 1 })
  const shape = g.add(edgeOf(g, 2, 0.12), g.mul(lines, 0.25))
  const light = g.mul(g.color('Tint', '#3fd8ff'), g.mul(shape, g.scalar('Intensity', 2.5)))
  g.out('emissive', g.mul(light, g.lerp(0.75, 1, flicker)))
  return g.finish()
}

const forceField: Template = table => {
  const g = unlitKit(table, '#58a8ff', ADDED)
  const drift = g.mul(g.constant([0, 1, 0]), g.mul(g.time(), g.scalar('Speed', 0.2)))
  const at = g.add(g.mul(g.node('worldPosition'), g.scalar('Scale', 5)), drift)
  const cells = g.noise(at, { fn: 'voronoi', levels: 1 })
  const web = g.ramp(cells, 0.5, 0.15)
  const shape = g.add(g.mul(edgeOf(g, 2.5, 0.02), 1.4), g.mul(web, 0.22))
  g.out('emissive', g.mul(g.color('Tint', '#58a8ff'), g.mul(shape, g.scalar('Intensity', 2))))
  return g.finish()
}

/**
 * Burned away from `Amount`: a noise of the first coordinate alone, since the rasters that cut the
 * mask have no world position, and a glowing rim where it just passes.
 */
const dissolve: Template = table => {
  const color = '#7f8590'
  const g = graphKit(table, 'surface', {
    surface: litSurface(color, 0.5),
    properties: { blendMode: 'masked', opacityMaskClipValue: 0.5 },
  })
  const n = g.noise(g.append(g.mul(g.uv(), g.scalar('Scale', 5)), 0.5), { levels: 4 })
  const amount = g.scalar('Amount', 0.4)
  const rim = g.oneMinus(g.ramp(n, amount, 0.06))
  g.out('baseColor', g.color('BaseColor', color))
  g.out('roughness', g.scalar('Roughness', 0.5))
  g.out('opacityMask', g.add(g.sub(n, amount), 0.5))
  g.out('emissive', g.mul(g.color('EdgeColor', '#ff7a1a'), g.mul(rim, g.scalar('Intensity', 6))))
  return g.finish()
}

const energyFlow: Template = table => {
  const g = unlitKit(table, '#4affc9', ADDED)
  const clock = g.mul(g.time(), g.scalar('Speed', 0.4))
  const flowing = g.node(
    'panner',
    { coordinate: g.mul(g.uv(), g.constant([3, 1])), time: clock },
    { speedY: 1 },
  )
  const n = g.noise(g.append(flowing, 0.3), { levels: 3, turbulence: true })
  const streaks = g.pow(g.oneMinus(g.saturate(g.mul(n, 2.5))), 3)
  g.out('emissive', g.mul(g.color('Tint', '#4affc9'), g.mul(streaks, g.scalar('Intensity', 5))))
  return g.finish()
}

/** A disc on the first coordinate turning into itself: wear it on a plane or a flat cylinder. */
const portal: Template = table => {
  const g = unlitKit(table, '#7a3cff', ADDED)
  const from = g.sub(g.uv(), 0.5)
  const radius = g.length(from)
  const turn = g.mul(g.node('arctangent2', { y: g.mask(from, 'g'), x: g.mask(from, 'r') }), 0.159)
  const spiral = g.add(g.mul(turn, g.scalar('Arms', 4)), g.mul(radius, g.scalar('Twist', 6)))
  const arms = g.pulse(g.sub(spiral, g.mul(g.time(), g.scalar('Speed', 0.5))))
  const disc = g.oneMinus(g.ramp(radius, 0.4, 0.09))
  const tone = g.lerp(g.color('ColorA', '#2a1cff'), g.color('ColorB', '#e05cff'), arms)
  g.out('emissive', g.mul(tone, g.mul(disc, g.scalar('Intensity', 4))))
  return g.finish()
}

const plasma: Template = table => {
  const g = unlitKit(table, '#c83cff')
  const at = g.mul(g.uv(), g.scalar('Scale', 3))
  const clock = g.mul(g.time(), g.scalar('Speed', 0.15))
  const [u, v] = [g.mask(at, 'r'), g.mask(at, 'g')]
  const swirl = g.add(
    g.add(g.sine(g.add(u, clock)), g.sine(g.sub(g.mul(v, 1.6), clock))),
    g.sine(g.add(g.mul(g.add(u, v), 0.8), clock)),
  )
  g.out('emissive', g.mul(g.palette(g.mul(swirl, 0.5)), g.scalar('Intensity', 1.5)))
  return g.finish()
}

const ghost: Template = table => {
  const g = unlitKit(table, '#bfe8ff', { blendMode: 'translucent', twoSided: true })
  const edge = edgeOf(g, 2, 0.08)
  g.out('emissive', g.mul(g.color('Tint', '#bfe8ff'), g.scalar('Intensity', 1.5)))
  g.out('opacity', g.mul(edge, g.scalar('Opacity', 0.9)))
  return g.finish()
}

/** A lamp breathing: its emission a slow wave between `Low` and its full `Intensity`. */
const pulseGlow: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#101014', 0.4) })
  const breath = g.pulse(g.mul(g.time(), g.scalar('Speed', 0.5)))
  const level = g.lerp(g.scalar('Low', 0.1), 1, breath)
  g.out('baseColor', g.rgb('#101014'))
  g.out('roughness', g.constant(0.4))
  g.out('emissive', g.mul(g.color('Color', '#3f8cff'), g.mul(level, g.scalar('Intensity', 6))))
  return g.finish()
}

/** Bolts where a turbulence comes near zero, shifting at once by its own clock. */
const lightning: Template = table => {
  const g = unlitKit(table, '#b8d4ff', ADDED)
  const at = g.append(g.mul(g.uv(), g.constant([3, 1])), g.mul(g.time(), g.scalar('Speed', 1.5)))
  const n = g.noise(at, { levels: 3, turbulence: true })
  const bolts = g.pow(g.oneMinus(g.saturate(g.mul(n, 7))), 4)
  g.out('emissive', g.mul(g.color('Tint', '#b8d4ff'), g.mul(bolts, g.scalar('Intensity', 12))))
  return g.finish()
}

const rainbow: Template = table => {
  const g = unlitKit(table, '#ff5f9f')
  const along = g.mul(g.mask(g.uv(), 'r'), g.scalar('Bands', 1))
  const moved = g.add(along, g.mul(g.time(), g.scalar('Speed', 0.1)))
  g.out('emissive', g.mul(g.palette(moved), g.scalar('Intensity', 1)))
  return g.finish()
}

/** Snow of a tuned-out set: a hash of the place on a grid of `Grain` cells, drawn again in time. */
const tvStatic: Template = table => {
  const g = unlitKit(table, '#8c8c8c')
  const cell = g.floor(g.mul(g.uv(), g.scalar('Grain', 180)))
  const seed = g.mul(g.frac(g.mul(g.time(), 7.3)), 91)
  const snow = g.hash(g.add(cell, seed))
  g.out('emissive', g.mul(snow, g.scalar('Intensity', 1)))
  return g.finish()
}

const sunSurface: Template = table => {
  const g = unlitKit(table, '#ffa22a')
  const at = g.mul(g.node('worldPosition'), g.scalar('Scale', 1.5))
  const drift = g.mul(g.constant([0.1, 0.2, 0]), g.mul(g.time(), g.scalar('Speed', 0.2)))
  const n = g.noise(g.add(at, drift), { levels: 5, turbulence: true })
  const fire = g.lerp(
    g.color('Hot', '#fff0a8'),
    g.color('Cool', '#ff4a0a'),
    g.saturate(g.mul(n, 1.6)),
  )
  g.out('emissive', g.mul(fire, g.scalar('Intensity', 6)))
  return g.finish()
}

/**
 * Stars by the direction from the camera, so they stay at infinity on a dome around the scene: a
 * small dot for each cell of a Voronoi field, twinkling.
 */
const starfield: Template = table => {
  const g = unlitKit(table, '#000000', { twoSided: true })
  const direction = g.node('cameraVector')
  const cells = g.noise(g.mul(direction, g.scalar('Density', 60)), { fn: 'voronoi', levels: 1 })
  const stars = g.pow(g.oneMinus(g.saturate(g.mul(cells, 3))), 14)
  const twinkle = g.noise(g.add(g.mul(direction, 40), g.mul(g.time(), 0.6)), { levels: 1 })
  g.out(
    'emissive',
    g.mul(g.color('Tint', '#dfe9ff'), g.mul(stars, g.mul(twinkle, g.scalar('Intensity', 40)))),
  )
  return g.finish()
}

/** A light inside the body: strongest where the surface faces the camera, dying at its edge. */
const crystalGlow: Template = table => {
  const g = graphKit(table, 'surface', {
    surface: physicalSurface('#2a4f6b', 0.08, { metalness: 0.2 }),
  })
  const core = g.oneMinus(edgeOf(g, 1.8, 0))
  g.out('baseColor', g.rgb('#2a4f6b'))
  g.out('roughness', g.constant(0.08))
  g.out('metallic', g.constant(0.2))
  g.out('emissive', g.mul(g.color('Glow', '#5fd8ff'), g.mul(core, g.scalar('Intensity', 3))))
  return g.finish()
}

/** A film on metal: a rainbow by the angle of the view, as soap and oil and beetles have. */
const iridescent: Template = table => {
  const g = graphKit(table, 'surface', {
    surface: physicalSurface('#6a7fb5', 0.22, { metalness: 1 }),
  })
  const edge = edgeOf(g, 1.2, 0)
  g.out('baseColor', g.palette(g.mul(edge, g.scalar('Bands', 1.6))))
  g.out('metallic', g.constant(1))
  g.out('roughness', g.scalar('Roughness', 0.22))
  return g.finish()
}

export const SURFACE_EFFECTS = {
  lava,
  hologram,
  forceField,
  dissolve,
  energyFlow,
  portal,
  plasma,
  ghost,
  pulseGlow,
  lightning,
  rainbow,
  tvStatic,
  sunSurface,
  starfield,
  crystalGlow,
  iridescent,
} satisfies Record<string, Template>
