import type { MaterialProperties } from '@/model/materialAsset'
import { graphKit, type Template } from './graphKit'
import { pearlescent } from './paints'
import { coated, metal, physicalSurface, seeThrough, waxy } from './surfaces'

/** A pane with no thickness: what is behind seen through `transmittance`, without refraction. */
const THIN_PANE: Partial<MaterialProperties> = {
  blendMode: 'translucent',
  shadingModel: 'thinTranslucent',
}

const windowGlass: Template = table => {
  const g = graphKit(table, 'surface', {
    surface: physicalSurface('#ffffff', 0.02),
    properties: THIN_PANE,
  })
  g.out('roughness', g.scalar('Roughness', 0.02))
  g.out('transmittanceColor', g.color('Tint', '#eaf4f0'))
  g.out('surfaceCoverage', g.constant(1))
  g.out('opacity', g.constant(0))
  return g.finish()
}

/** Panes of a grid in colours of their own, lead between them opaque. */
const stainedGlass: Template = table => {
  const g = graphKit(table, 'surface', {
    surface: physicalSurface('#6f8fc9', 0.1),
    properties: THIN_PANE,
  })
  const at = g.mul(g.uv(), g.scalar('Panes', 6))
  const lead = g.oneMinus(
    g.ramp(g.min(g.joint(g.mask(at, 'r')), g.joint(g.mask(at, 'g'))), 0.03, 0.02),
  )
  const tone = g.palette(g.hash(g.floor(at)))
  g.out('baseColor', g.rgb('#1b1b1e'))
  g.out('roughness', g.lerp(0.1, 0.6, lead))
  g.out('metallic', lead)
  g.out('transmittanceColor', g.add(g.mul(tone, 0.85), 0.1))
  g.out('surfaceCoverage', g.constant(1))
  g.out('opacity', lead)
  return g.finish()
}

/**
 * Rain on a pane fogged by its roughness: the drops are clear, and their lean bends what is seen
 * through them, as the screen's rain does.
 */
const rainyWindow: Template = table => {
  const g = graphKit(table, 'surface', {
    surface: physicalSurface('#ffffff', 0.18, { transmission: 1, ior: 1.5, thickness: 0.02 }),
    properties: { blendMode: 'translucent' },
  })
  // A primitive's second coordinate grows upward: the drops fall against it.
  const fall = g.mul(g.scalar('Speed', 0.35), -1)
  const { slope, mask } = g.rain(g.uv(), g.scalar('Density', 0.34), fall)
  g.out('baseColor', g.color('Tint', '#ffffff'))
  g.out('roughness', g.lerp(g.scalar('Fog', 0.18), 0.02, g.saturate(mask)))
  g.out('normal', g.normalize(g.append(g.mul(slope, g.scalar('Bend', 30)), 1)))
  return g.finish()
}

export const GLASSES = {
  clearGlass: seeThrough('#ffffff', 0, 1.52, { thickness: 0.02 }),
  frostedGlass: seeThrough('#f2f6f7', 0.55, 1.5),
  tintedGlass: seeThrough('#59605f', 0.03, 1.5, { thickness: 0.02 }),
  bottleGreen: seeThrough('#2f6b3a', 0.04, 1.5, { thickness: 0.3 }),
  amberGlass: seeThrough('#a35c12', 0.04, 1.5, { thickness: 0.3 }),
  blueGlass: seeThrough('#2a5fb5', 0.03, 1.5, { thickness: 0.15 }),
  crystal: seeThrough('#ffffff', 0, 2, { thickness: 0.3 }),
  acrylic: seeThrough('#fafcff', 0.08, 1.49, { thickness: 0.05 }),
  windowGlass,
  stainedGlass,
  rainyWindow,
} satisfies Record<string, Template>

/** Index and tone of a stone; the low facets of its mesh show flat. */
const gem = (color: string, ior: number): Template =>
  seeThrough(color, 0.01, ior, { thickness: 0.4, flatShading: true })

/** Milky body whose grazing angles run through the colours, by noise. */
const opal: Template = table => {
  const g = graphKit(table, 'surface', {
    surface: physicalSurface('#e8ecef', 0.2),
    properties: { shadingModel: 'clearCoat' },
  })
  const edge = g.node('fresnel', {}, { constExponent: 1.5, constBaseReflectFraction: 0.1 })
  const patches = g.noise(g.mul(g.solid(), g.scalar('Scale', 9)), { levels: 3 })
  const fire = g.palette(g.add(g.mul(patches, 2.5), g.mul(edge, 1.5)))
  g.out('baseColor', g.lerp(g.color('Body', '#e8ecef'), fire, g.mul(edge, g.scalar('Fire', 0.9))))
  g.out('roughness', g.constant(0.2))
  g.out('clearCoat', g.constant(1))
  g.out('clearCoatRoughness', g.constant(0.05))
  return g.finish()
}

export const GEMS = {
  diamond: gem('#ffffff', 2.417),
  ruby: gem('#b00f26', 1.77),
  emerald: gem('#0f8a4f', 1.58),
  sapphire: gem('#123fa8', 1.77),
  amethyst: gem('#7a3fb5', 1.55),
  topaz: gem('#e0a040', 1.62),
  quartz: gem('#f1eef0', 1.54),
  amber: seeThrough('#d9861a', 0.12, 1.55, { thickness: 0.5 }),
  jade: waxy('#4f9a6f', 0.25, '#a7e0b8'),
  pearl: pearlescent('#f4eee6', '#e3c7d6', 0.22, 0),
  opal,
} satisfies Record<string, Template>

type Waters = {
  /** What a centimetre of it takes of each channel, red first, as the engine's law reads it. */
  absorption: number[]
  scattering: number[]
  roughness: number
  murk: number
  /** Metres between waves, and how fast and high they run. */
  waveScale: number
  speed: number
  height: number
}

/**
 * The engine's single-layer water: the volume's own law for what lies under it, its opacity the
 * base material's share (none here), its normal two noises flowing, its vertices lifted by a wave.
 */
const waterBody =
  ({ absorption, scattering, roughness, murk, waveScale, speed, height }: Waters): Template =>
  table => {
    const g = graphKit(table, 'surface', {
      surface: physicalSurface('#1b4f63', roughness, { ior: 1.33 }),
      properties: { shadingModel: 'singleLayerWater' },
    })
    const world = g.node('worldPosition')
    const clock = g.mul(g.time(), g.scalar('Speed', speed))
    const flowing = g.add(world, g.mul(g.constant([1, 0, 0.6]), clock))
    const density = g.scalar('Murk', murk)
    const swell = g.sine(g.add(g.mul(g.mask(world, 'r'), 0.3), clock))
    g.out('roughness', g.scalar('Roughness', roughness))
    g.out('opacity', g.constant(0))
    g.out('normal', g.grain(flowing, waveScale, g.scalar('Choppiness', 0.12), 3))
    g.out('absorptionCoefficients', g.mul(g.constant(absorption), density))
    g.out('scatteringCoefficients', g.mul(g.constant(scattering), density))
    g.out(
      'worldPositionOffset',
      g.mul(g.constant([0, 1, 0]), g.mul(swell, g.scalar('Height', height))),
    )
    return g.finish()
  }

export const LIQUIDS = {
  water: seeThrough('#e8f4f8', 0.02, 1.33, { thickness: 0.5 }),
  ocean: waterBody({
    absorption: [0.0045, 0.0009, 0.0005],
    scattering: [0.0002, 0.0004, 0.0005],
    roughness: 0.06,
    murk: 1,
    waveScale: 0.7,
    speed: 0.35,
    height: 0.12,
  }),
  pool: waterBody({
    absorption: [0.0035, 0.0004, 0.0002],
    scattering: [0.00005, 0.0001, 0.00012],
    roughness: 0.03,
    murk: 1,
    waveScale: 1.6,
    speed: 0.12,
    height: 0,
  }),
  swampWater: waterBody({
    absorption: [0.012, 0.011, 0.024],
    scattering: [0.003, 0.004, 0.001],
    roughness: 0.12,
    murk: 1,
    waveScale: 0.5,
    speed: 0.04,
    height: 0,
  }),
  oil: coated('#0d0b08', 0.08, { clearcoatRoughness: 0.03 }),
  milk: waxy('#f7f5ee', 0.25, '#fff1dc'),
  honey: seeThrough('#d98a12', 0.1, 1.49, { thickness: 0.6 }),
  wine: seeThrough('#5c0a1d', 0.03, 1.36, { thickness: 0.3 }),
  coffee: seeThrough('#2a160a', 0.05, 1.34, { thickness: 0.4 }),
  blood: coated('#4a0508', 0.2, { clearcoat: 0.8 }),
  slime: seeThrough('#7fd13b', 0.2, 1.38, {
    thickness: 0.5,
    emissive: '#3f8f12',
    emissiveIntensity: 0.4,
  }),
  mercury: metal('#e5e4e4', 0.04),
} satisfies Record<string, Template>
