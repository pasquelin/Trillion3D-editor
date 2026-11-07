import { graphKit, type Template } from './graphKit'
import { mottled } from './minerals'
import { coated, foliage, lit, litSurface, seeThrough, waxy } from './surfaces'

const skin = (color: string, under: string, opacity: number): Template =>
  lit(color, 0.48, {
    shadingModel: 'preintegratedSkin',
    subsurfaceColor: under,
    subsurfaceOpacity: opacity,
  })

/** Grey-green skin in blotches, the blood under it gone dark. */
const zombieSkin: Template = table => {
  const a = '#8a9077'
  const g = graphKit(table, 'surface', {
    surface: litSurface(a, 0.62),
    properties: { shadingModel: 'preintegratedSkin' },
  })
  const at = g.mul(g.solid(), g.scalar('Scale', 7))
  g.out(
    'baseColor',
    g.lerp(g.color('ColorA', a), g.color('ColorB', '#4f4a3a'), g.noise(at, { levels: 4 })),
  )
  g.out('roughness', g.scalar('Roughness', 0.62))
  g.out('subsurfaceColor', g.color('Under', '#5a2f26'))
  g.out('normal', g.grain(at, 3, 0.18))
  return g.finish()
}

/** Pores and folds of a hide: Voronoi cells read for their lean. */
const grainedLeather =
  (color: string, roughness: number): Template =>
  table => {
    const g = graphKit(table, 'surface', { surface: litSurface(color, roughness) })
    const at = g.mul(g.solid(), g.scalar('Scale', 70))
    const { slope, distance } = g.drops(at, 1, 1)
    const worn = g.noise(g.solid(), { scale: 3, levels: 3 })
    const tone = g.mul(g.color('BaseColor', color), g.lerp(0.75, 1.15, worn))
    g.out('baseColor', g.mul(tone, g.lerp(1, 0.7, g.ramp(distance, 0.35, 0.3))))
    g.out('roughness', g.add(g.scalar('Roughness', roughness), g.mul(worn, 0.12)))
    g.out('normal', g.normalize(g.append(g.mul(slope, 14), 1)))
    return g.finish()
  }

/** Plates laid over a body: dark between them, each one bowed, with a coat of glaze. */
const scales: Template = table => {
  const a = '#3f6b3a'
  const g = graphKit(table, 'surface', { surface: litSurface(a, 0.4) })
  const at = g.mul(g.solid(), g.scalar('Scale', 16))
  const { slope, distance } = g.drops(at, 1, 1)
  const plate = g.oneMinus(g.ramp(distance, 0.28, 0.3))
  const body = g.lerp(
    g.color('ColorA', a),
    g.color('ColorB', '#a39a3a'),
    g.noise(at, { scale: 0.3 }),
  )
  g.out('baseColor', g.mul(body, g.lerp(0.25, 1, plate)))
  g.out('roughness', g.lerp(0.8, g.scalar('Roughness', 0.35), plate))
  g.out('normal', g.normalize(g.append(g.mul(slope, 24), 1)))
  return g.finish()
}

/**
 * An eye on a sphere's coordinates, seen where they cross at (0.5, 0.5): white, iris and pupil by
 * the distance to that point, for the engine's eye model.
 */
const eyeball: Template = table => {
  const g = graphKit(table, 'surface', {
    surface: litSurface('#f2ebe3', 0.12, {
      shadingModel: 'eye',
      irisMask: 0.5,
      irisDistance: 0.4,
    }),
    properties: { shadingModel: 'eye' },
  })
  const from = g.sub(g.uv(), 0.5)
  const distance = g.length(g.mul(from, g.constant([2, 1])))
  const iris = g.oneMinus(g.ramp(distance, g.scalar('IrisSize', 0.14), 0.012))
  const pupil = g.oneMinus(g.ramp(distance, g.scalar('PupilSize', 0.055), 0.008))
  const fibres = g.noise(g.append(g.mul(from, 90), 0.5), { levels: 2 })
  const colored = g.mul(g.color('IrisColor', '#3f6f9c'), g.lerp(0.6, 1.2, fibres))
  const eye = g.lerp(colored, g.rgb('#020202'), pupil)
  g.out('baseColor', g.lerp(g.color('Sclera', '#f2ebe3'), eye, iris))
  g.out('roughness', g.constant(0.12))
  g.out('clearCoat', iris)
  g.out('clearCoatRoughness', g.scalar('IrisDistance', 0.4))
  g.out('tangent', g.node('pixelNormal'))
  return g.finish()
}

/** Strands along the second coordinate, for hair cards: the engine's hair model. */
const hair: Template = table => {
  const color = '#3a2415'
  const g = graphKit(table, 'surface', {
    surface: litSurface(color, 0.42),
    properties: { shadingModel: 'hair', twoSided: true },
  })
  const strands = g.noise(g.append(g.mul(g.uv(), g.constant([120, 3])), 0), { levels: 2 })
  g.out('baseColor', g.mul(g.color('BaseColor', color), g.lerp(0.65, 1.2, strands)))
  g.out('roughness', g.scalar('Roughness', 0.42))
  g.out('metallic', g.scalar('Scatter', 0.4))
  g.out('normal', g.constant([0, 1, 0]))
  return g.finish()
}

export const ORGANICS = {
  skinLight: skin('#e3b8a0', '#b5412d', 0.6),
  skinTan: skin('#b98762', '#8f3522', 0.65),
  skinDark: skin('#5f3b28', '#5c1f12', 0.72),
  zombieSkin,
  wax: waxy('#efe0bd', 0.35, '#ffb86b'),
  bone: waxy('#d9cfb8', 0.6, '#e8c9a0'),
  leather: grainedLeather('#6e4426', 0.52),
  darkLeather: grainedLeather('#1e1612', 0.42),
  chitin: coated('#1a1410', 0.3),
  scales,
  eyeball,
  hair,
} satisfies Record<string, Template>

/** Ridges along the height, deep and dark between them. */
const bark: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#4f3d2c', 0.9) })
  const at = g.mul(g.solid(), g.constant([9, 1.2, 9]))
  const ridges = g.noise(at, { levels: 5, turbulence: true })
  g.out(
    'baseColor',
    g.lerp(g.color('Crack', '#1d140d'), g.color('Bark', '#5f4a36'), g.ramp(ridges, 0.05, 0.5)),
  )
  g.out('roughness', g.scalar('Roughness', 0.9))
  g.out('ambientOcclusion', g.lerp(0.35, 1, g.ramp(ridges, 0, 0.4)))
  g.out('normal', g.grain(at, 1, g.scalar('Bump', 0.8)))
  return g.finish()
}

/** Leaves lit through, whose vertices sway with a wave running across the world. */
const windyLeaves: Template = table => {
  const color = '#3f6b2a'
  const g = graphKit(table, 'surface', {
    surface: litSurface(color, 0.55),
    properties: { shadingModel: 'twoSidedFoliage', twoSided: true },
  })
  const world = g.node('worldPosition')
  const phase = g.add(g.mul(g.time(), g.scalar('Speed', 0.6)), g.mul(g.mask(world, 'r'), 0.3))
  const gust = g.mul(g.sine(phase), g.scalar('Amplitude', 0.05))
  const flutter = g.mul(g.sine(g.add(g.mul(phase, 5), g.mul(g.mask(world, 'b'), 2))), 0.2)
  g.out('baseColor', g.color('BaseColor', color))
  g.out('roughness', g.scalar('Roughness', 0.55))
  g.out('subsurfaceColor', g.color('Through', '#9bc53d'))
  g.out('worldPositionOffset', g.mul(g.constant([1, 0.2, 0.6]), g.mul(gust, g.add(flutter, 1))))
  return g.finish()
}

/** Soil holding water: patches of shine where noise rises, flat there and grainy elsewhere. */
const mud: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#40301f', 0.6) })
  const at = g.solid()
  const wet = g.ramp(
    g.noise(at, { scale: 1.3, levels: 4 }),
    g.oneMinus(g.scalar('Wetness', 0.5)),
    0.14,
  )
  const dry = g.lerp(g.rgb('#594430'), g.rgb('#40301f'), g.noise(at, { scale: 9, levels: 3 }))
  g.out('baseColor', g.lerp(dry, g.color('WetColor', '#241a10'), wet))
  g.out('roughness', g.lerp(0.92, 0.12, wet))
  g.out('normal', g.grain(at, 14, g.mul(g.oneMinus(wet), 0.45)))
  return g.finish()
}

/** Dunes: ripples the wind drew, grains over them. */
const sand: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#d6bd8c', 0.92) })
  const at = g.solid()
  const warp = g.mul(g.noise(at, { scale: 0.6, levels: 2, min: -1, max: 1 }), 1.5)
  const across = g.mul(g.mask(at, 'r'), g.scalar('Ripples', 6))
  const lean = g.mul(g.cosine(g.add(across, warp)), g.scalar('Depth', 0.22))
  const specks = g.noise(at, { scale: 140, levels: 1 })
  g.out('baseColor', g.mul(g.color('BaseColor', '#d6bd8c'), g.lerp(0.86, 1.04, specks)))
  g.out('roughness', g.scalar('Roughness', 0.92))
  g.out('normal', g.normalize(g.append(g.append(lean, 0), 1)))
  return g.finish()
}

/** Snow: white with light under it, the small sparks of its crystals in its normal. */
const snow: Template = table => {
  const color = '#f2f6fb'
  const g = graphKit(table, 'surface', {
    surface: litSurface(color, 0.7),
    properties: { shadingModel: 'subsurface' },
  })
  const at = g.solid()
  g.out('baseColor', g.color('BaseColor', color))
  g.out('roughness', g.scalar('Roughness', 0.7))
  g.out('subsurfaceColor', g.color('Under', '#b6d2f5'))
  g.out('normal', g.grain(at, 90, g.scalar('Sparkle', 0.2), 1))
  return g.finish()
}

export const NATURE = {
  bark,
  leaf: foliage('#3f6b2a', 0.55, '#9bc53d'),
  autumnLeaf: foliage('#b5561d', 0.6, '#f2a33a'),
  windyLeaves,
  grass: mottled({ a: '#4f7a2c', b: '#2f5a1f', roughness: 0.8, scale: 6, levels: 4, bump: 0.3 }),
  dryGrass: mottled({ a: '#b09a57', b: '#7f6f3a', roughness: 0.85, scale: 7, bump: 0.3 }),
  moss: mottled({
    a: '#55762a',
    b: '#2e4a19',
    roughness: 0.92,
    scale: 18,
    levels: 5,
    bump: 0.7,
    turbulence: true,
  }),
  mud,
  soil: mottled({ a: '#4a3524', b: '#2c1f15', roughness: 0.9, scale: 8, levels: 5, bump: 0.5 }),
  sand,
  snow,
  ice: seeThrough('#cfe6f5', 0.12, 1.31, { thickness: 0.5 }),
} satisfies Record<string, Template>
