import { graphKit, type Template } from './graphKit'
import { coated, lit, litSurface } from './surfaces'

type Mottled = {
  a: string
  b: string
  roughness: number
  scale: number
  levels?: number
  bump?: number
  turbulence?: boolean
  /** The roughness one colour of the mottling adds over the other. */
  spread?: number
}

/** Two colours mixed by noise, in metres, with a grain of its own: stone, ground, plaster. */
export const mottled =
  ({ a, b, roughness, scale, levels = 4, bump, turbulence, spread = 0.08 }: Mottled): Template =>
  table => {
    const g = graphKit(table, 'surface', { surface: litSurface(a, roughness) })
    const at = g.mul(g.solid(), g.scalar('Scale', scale))
    const n = g.noise(at, { levels, turbulence })
    g.out('baseColor', g.lerp(g.color('ColorA', a), g.color('ColorB', b), n))
    g.out('roughness', g.add(g.scalar('Roughness', roughness), g.mul(n, spread)))
    if (bump) g.out('normal', g.grain(at, 4, g.scalar('Bump', bump)))
    return g.finish()
  }

type Speckled = {
  base: string
  light: string
  dark: string
  scale: number
  roughness: number
  bump?: number
}

/** Grains of two colours in a third, each a Voronoi field: granite, asphalt, terrazzo. */
const speckled =
  ({ base, light, dark, scale, roughness, bump }: Speckled): Template =>
  table => {
    const g = graphKit(table, 'surface', { surface: litSurface(base, roughness) })
    const at = g.mul(g.solid(), g.scalar('Scale', scale))
    const grains = (seed: number[], width: number) =>
      g.oneMinus(
        g.ramp(g.noise(g.add(at, g.constant(seed)), { fn: 'voronoi', levels: 1 }), width, 0.12),
      )
    const body = g.lerp(g.color('Base', base), g.color('Light', light), grains([0, 0, 0], 0.22))
    g.out('baseColor', g.lerp(body, g.color('Dark', dark), grains([31, 17, 5], 0.2)))
    g.out('roughness', g.scalar('Roughness', roughness))
    if (bump) g.out('normal', g.grain(at, 0.5, g.scalar('Bump', bump)))
    return g.finish()
  }

type Veined = { base: string; vein: string; roughness: number; scale: number }

/** Thin veins where a warped wave crosses zero, on a polished stone. */
const veined =
  ({ base, vein, roughness, scale }: Veined): Template =>
  table => {
    const g = graphKit(table, 'surface', { surface: litSurface(base, roughness) })
    const at = g.mul(g.solid(), g.scalar('Scale', scale))
    const diagonal = g.dot(at, g.constant([0.8, 0.5, 0.3]))
    const warp = g.mul(g.noise(at, { levels: 5, min: -1, max: 1 }), g.scalar('Warp', 2.2))
    const wave = g.abs(g.sine(g.add(diagonal, warp)))
    const lines = g.pow(g.oneMinus(wave), g.scalar('Sharpness', 7))
    const cloud = g.noise(at, { scale: 0.7, levels: 3 })
    const body = g.mul(g.color('Base', base), g.lerp(0.9, 1, cloud))
    g.out('baseColor', g.lerp(body, g.color('Vein', vein), lines))
    g.out('roughness', g.scalar('Roughness', roughness))
    return g.finish()
  }

type Layered = { a: string; b: string; bands: number; roughness: number; bump?: number }

/** Beds of sediment along the height, warped by noise. */
const layered =
  ({ a, b, bands, roughness, bump }: Layered): Template =>
  table => {
    const g = graphKit(table, 'surface', { surface: litSurface(a, roughness) })
    const at = g.solid()
    const warp = g.mul(g.noise(at, { scale: 1.5, levels: 4, min: -1, max: 1 }), 0.7)
    const beds = g.pulse(g.add(g.mul(g.mask(at, 'g'), g.scalar('Bands', bands)), warp))
    const fine = g.noise(at, { scale: 30, levels: 2 })
    const tone = g.lerp(g.color('ColorA', a), g.color('ColorB', b), beds)
    g.out('baseColor', g.mul(tone, g.lerp(0.88, 1, fine)))
    g.out('roughness', g.add(g.scalar('Roughness', roughness), g.mul(fine, 0.08)))
    if (bump) g.out('normal', g.grain(g.mul(at, g.constant([3, 18, 3])), 1, g.scalar('Bump', bump)))
    return g.finish()
  }

type Tiled = {
  a: string
  b: string
  joint: string
  columns: number
  rows: number
  /** Every other row moved half a tile: bricks; no shift: tiles. */
  shifted: boolean
  jointWidth: number
  roughness: number
  jointRoughness: number
}

/** A grid by the first coordinate: each cell its own tone, joints between, in shadow. */
const tiled =
  ({
    a,
    b,
    joint,
    columns,
    rows,
    shifted,
    jointWidth,
    roughness,
    jointRoughness,
  }: Tiled): Template =>
  table => {
    const g = graphKit(table, 'surface', { surface: litSurface(a, roughness) })
    const uv = g.uv()
    const [across, down] = [g.scalar('Columns', columns), g.scalar('Rows', rows)]
    const v = g.mul(g.mask(uv, 'g'), down)
    const row = g.floor(v)
    const shift = shifted ? g.frac(g.mul(row, 0.5)) : 0
    const u = g.add(g.mul(g.mask(uv, 'r'), across), shift)
    // Measured in the coordinates, not in cells: a joint keeps its width along both ways.
    const fromJoint = g.min(g.div(g.joint(u), across), g.div(g.joint(v), down))
    const face = g.ramp(fromJoint, g.scalar('Joint', jointWidth), 0.002)
    const tone = g.hash(g.floor(g.append(u, row)))
    const body = g.lerp(g.color('ColorA', a), g.color('ColorB', b), tone)
    g.out('baseColor', g.lerp(g.color('JointColor', joint), body, face))
    g.out('roughness', g.lerp(jointRoughness, g.scalar('Roughness', roughness), face))
    g.out('ambientOcclusion', g.lerp(0.45, 1, face))
    return g.finish()
  }

/** Dark wet road: puddles of low roughness where a slow noise rises past `Wetness`. */
const wetAsphalt: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#232221', 0.5) })
  const at = g.solid()
  const wet = g.ramp(
    g.noise(at, { scale: 0.6, levels: 3 }),
    g.oneMinus(g.scalar('Wetness', 0.55)),
    0.12,
  )
  const stones = g.noise(at, { scale: 45, fn: 'voronoi', levels: 1 })
  const dry = g.lerp(g.color('Light', '#3f3d3b'), g.color('Dark', '#1b1a1a'), stones)
  g.out('baseColor', g.mul(dry, g.lerp(1, 0.55, wet)))
  g.out('roughness', g.lerp(0.88, 0.04, wet))
  g.out('normal', g.grain(at, 40, g.mul(g.oneMinus(wet), 0.3)))
  return g.finish()
}

/** Loose stones: Voronoi cells, each rounded by the lean of its field. */
const gravel: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#7f7a72', 0.9) })
  const at = g.mul(g.solid(), g.scalar('Scale', 14))
  const { slope, distance } = g.drops(at, 1, 1)
  const tone = g.noise(at, { scale: 1.3, levels: 2 })
  const stone = g.lerp(g.color('ColorA', '#8f8a80'), g.color('ColorB', '#5a554e'), tone)
  g.out('baseColor', g.mul(stone, g.lerp(1, 0.45, g.ramp(distance, 0.3, 0.4))))
  g.out('roughness', g.scalar('Roughness', 0.9))
  g.out('normal', g.normalize(g.append(g.mul(slope, 30), 1)))
  return g.finish()
}

export const MINERALS = {
  concrete: mottled({
    a: '#8f8d87',
    b: '#6d6b66',
    roughness: 0.85,
    scale: 2.5,
    levels: 5,
    bump: 0.12,
  }),
  polishedConcrete: mottled({ a: '#9a9894', b: '#84827d', roughness: 0.22, scale: 1.5 }),
  asphalt: speckled({
    base: '#2f2e2d',
    light: '#55524f',
    dark: '#191818',
    scale: 45,
    roughness: 0.92,
    bump: 0.3,
  }),
  wetAsphalt,
  plaster: mottled({
    a: '#e4dfd4',
    b: '#d6d0c3',
    roughness: 0.82,
    scale: 5,
    levels: 3,
    bump: 0.05,
  }),
  marble: veined({ base: '#ece8e0', vein: '#6e6b68', roughness: 0.18, scale: 1.8 }),
  blackMarble: veined({ base: '#121214', vein: '#c9b98f', roughness: 0.14, scale: 1.6 }),
  granite: speckled({
    base: '#8c8782',
    light: '#d1cbc2',
    dark: '#26252a',
    scale: 55,
    roughness: 0.3,
  }),
  sandstone: layered({ a: '#c9a877', b: '#a98654', bands: 7, roughness: 0.82 }),
  limestone: mottled({ a: '#d6cfbd', b: '#bfb69f', roughness: 0.78, scale: 3, bump: 0.15 }),
  slate: layered({ a: '#3e4449', b: '#2c3135', bands: 18, roughness: 0.55, bump: 0.3 }),
  basalt: mottled({ a: '#34353a', b: '#1e1f21', roughness: 0.78, scale: 7, bump: 0.25 }),
  obsidian: coated('#0a0a0d', 0.06, { clearcoatRoughness: 0.02 }),
  clay: lit('#a8694a', 0.82),
  terracotta: lit('#c0683f', 0.75),
  brick: lit('#8c3f2b', 0.85),
  brickWall: tiled({
    a: '#94452c',
    b: '#6e2f1d',
    joint: '#a9a397',
    columns: 4,
    rows: 12,
    shifted: true,
    jointWidth: 0.004,
    roughness: 0.85,
    jointRoughness: 0.95,
  }),
  floorTiles: tiled({
    a: '#e4e2dc',
    b: '#d4d1c9',
    joint: '#5f5d58',
    columns: 6,
    rows: 6,
    shifted: false,
    jointWidth: 0.0025,
    roughness: 0.14,
    jointRoughness: 0.85,
  }),
  chalk: lit('#ece9e0', 0.96),
  rock: mottled({
    a: '#77736b',
    b: '#4d4a45',
    roughness: 0.88,
    scale: 1.4,
    levels: 6,
    bump: 0.5,
    turbulence: true,
  }),
  gravel,
} satisfies Record<string, Template>
