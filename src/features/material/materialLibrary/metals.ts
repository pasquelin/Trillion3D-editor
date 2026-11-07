import { graphKit, type Template } from './graphKit'
import { litSurface, metal, physicalSurface } from './surfaces'

/** Bare metals: base colours from measured reflectance, sRGB. */
export const METALS = {
  gold: metal('#ffe39d', 0.2),
  roseGold: metal('#fcddc8', 0.22),
  silver: metal('#fcfaf5', 0.15),
  platinum: metal('#d6d1c9', 0.2),
  copper: metal('#fad1c2', 0.25),
  bronze: metal('#dcaf76', 0.35),
  brass: metal('#f5e4ae', 0.28),
  iron: metal('#c5c7c8', 0.5),
  castIron: metal('#959597', 0.72),
  steel: metal('#d0cecb', 0.35),
  stainlessSteel: metal('#d6d3ce', 0.18),
  gunmetal: metal('#6f7379', 0.32),
  aluminium: metal('#f5f6f6', 0.3),
  chrome: metal('#c4c5c4', 0.04),
  mirror: metal('#f9f9f9', 0),
  titanium: metal('#c2bbb3', 0.32),
  nickel: metal('#d4cdc0', 0.25),
  zinc: metal('#d5eaed', 0.45),
  tungsten: metal('#bcbbb8', 0.3),
  lead: metal('#d0cfd1', 0.55),
} satisfies Record<string, Template>

/** Long streaks along the first coordinate, and the highlight stretched across them. */
const brushed =
  (color: string, roughness: number): Template =>
  table => {
    const g = graphKit(table, 'surface', {
      surface: physicalSurface(color, roughness, { metalness: 1 }),
    })
    const lines = g.noise(g.append(g.mul(g.uv(), g.constant([2, 240])), 0), { levels: 2 })
    g.out('baseColor', g.mul(g.color('BaseColor', color), g.lerp(0.88, 1, lines)))
    g.out('metallic', g.constant(1))
    g.out('roughness', g.add(g.scalar('Roughness', roughness), g.mul(lines, 0.12)))
    g.out('anisotropy', g.scalar('Anisotropy', 0.8))
    return g.finish()
  }

type Corrosion = {
  metal: string
  metalRoughness: number
  crustA: string
  crustB: string
  crustRoughness?: number
  scale: number
  amount: number
}

/**
 * A bare metal under patches of a matte crust, which noise lays out: rust, verdigris, or a coat of
 * paint worn away. `Amount` is how much of it the crust covers.
 */
export const corroded =
  ({
    metal: bare,
    metalRoughness,
    crustA,
    crustB,
    crustRoughness = 0.92,
    scale,
    amount,
  }: Corrosion): Template =>
  table => {
    const g = graphKit(table, 'surface', {
      surface: litSurface(bare, metalRoughness, { metalness: 1 }),
    })
    const at = g.mul(g.solid(), g.scalar('Scale', scale))
    const cover = g.ramp(g.noise(at, { levels: 5 }), g.oneMinus(g.scalar('Amount', amount)), 0.14)
    const crust = g.lerp(
      g.color('CrustA', crustA),
      g.color('CrustB', crustB),
      g.noise(at, { scale: 7, levels: 3 }),
    )
    g.out('baseColor', g.lerp(g.color('Metal', bare), crust, cover))
    g.out('metallic', g.oneMinus(cover))
    g.out('roughness', g.lerp(g.scalar('Roughness', metalRoughness), crustRoughness, cover))
    g.out('normal', g.grain(at, 9, g.mul(cover, 0.4)))
    return g.finish()
  }

/** Spangles of zinc, each a facet of its own roughness. */
const galvanized: Template = table => {
  const color = '#c9ccce'
  const g = graphKit(table, 'surface', { surface: litSurface(color, 0.35, { metalness: 1 }) })
  const cells = g.noise(g.mul(g.solid(), g.scalar('Scale', 14)), { fn: 'voronoi', levels: 1 })
  g.out('baseColor', g.mul(g.color('BaseColor', color), g.lerp(0.74, 1, cells)))
  g.out('metallic', g.constant(1))
  g.out('roughness', g.lerp(0.24, 0.52, cells))
  return g.finish()
}

/** The round dents of a hammer: the lean of a Voronoi field read as the normal. */
const hammered =
  (color: string, roughness: number): Template =>
  table => {
    const g = graphKit(table, 'surface', {
      surface: litSurface(color, roughness, { metalness: 1 }),
    })
    const at = g.mul(g.solid(), g.scalar('Scale', 9))
    const { slope } = g.drops(at, 1, 1)
    g.out('baseColor', g.color('BaseColor', color))
    g.out('metallic', g.constant(1))
    g.out('roughness', g.scalar('Roughness', roughness))
    g.out('normal', g.normalize(g.append(g.mul(slope, g.scalar('Depth', 22)), 1)))
    return g.finish()
  }

/** Scratches: where two stretched noises come near zero, thin lines of rougher, lighter metal. */
const scratched: Template = table => {
  const color = '#bdbfc1'
  const g = graphKit(table, 'surface', { surface: litSurface(color, 0.3, { metalness: 1 }) })
  const at = g.solid()
  const lines = (stretch: number[]) =>
    g.pow(
      g.oneMinus(
        g.saturate(
          g.mul(g.noise(g.mul(at, g.constant(stretch)), { levels: 2, turbulence: true }), 14),
        ),
      ),
      2,
    )
  const scratch = g.saturate(
    g.mul(g.add(lines([3, 26, 3]), lines([24, 4, 20])), g.scalar('Amount', 1)),
  )
  g.out('baseColor', g.mul(g.color('BaseColor', color), g.lerp(1, 1.25, scratch)))
  g.out('metallic', g.constant(1))
  g.out('roughness', g.lerp(g.scalar('Roughness', 0.3), 0.75, scratch))
  return g.finish()
}

/** Steel sheet in ridges: the normal leans with a wave across the first coordinate. */
const corrugated: Template = table => {
  const color = '#a9acad'
  const g = graphKit(table, 'surface', { surface: litSurface(color, 0.45, { metalness: 1 }) })
  const across = g.mask(g.uv(), 'r')
  const lean = g.mul(g.cosine(g.mul(across, g.scalar('Ridges', 12))), g.scalar('Depth', 0.6))
  const cover = g.ramp(
    g.noise(g.mul(g.solid(), 2.5), { levels: 5 }),
    g.oneMinus(g.scalar('Rust', 0.35)),
    0.15,
  )
  g.out('baseColor', g.lerp(g.color('Metal', color), g.rgb('#7a4426'), cover))
  g.out('metallic', g.oneMinus(cover))
  g.out('roughness', g.lerp(0.45, 0.9, cover))
  g.out('normal', g.normalize(g.append(g.append(lean, 0), 1)))
  return g.finish()
}

/** Pattern-welded steel: folded bands, warped by noise. */
const damascus: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#9a9ca0', 0.3, { metalness: 1 }) })
  const at = g.solid()
  const warp = g.mul(g.noise(at, { scale: 3, levels: 3, min: -1, max: 1 }), 2.2)
  const bands = g.pulse(g.add(g.mul(g.mask(at, 'r'), g.scalar('Bands', 26)), warp))
  g.out('baseColor', g.lerp(g.color('Dark', '#55575c'), g.color('Light', '#d4d5d6'), bands))
  g.out('metallic', g.constant(1))
  g.out('roughness', g.lerp(0.42, 0.24, bands))
  return g.finish()
}

/** Temper colours over steel, and past them the red of `Heat`, glowing by itself. */
const heated: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#8f9193', 0.4, { metalness: 1 }) })
  const at = g.mul(g.solid(), g.scalar('Scale', 2.5))
  const n = g.noise(at, { levels: 4 })
  const temper = g.lerp(g.rgb('#c9a24b'), g.rgb('#3f3a8c'), g.ramp(n, 0.35, 0.3))
  const glow = g.ramp(n, g.oneMinus(g.scalar('Heat', 0.45)), 0.3)
  g.out('baseColor', g.lerp(temper, g.rgb('#3a3a3c'), glow))
  g.out('metallic', g.constant(1))
  g.out('roughness', g.lerp(0.38, 0.7, glow))
  g.out('emissive', g.mul(g.color('GlowColor', '#ff4a12'), g.mul(glow, 5)))
  return g.finish()
}

/** Metals with a history: their finish or their wear comes from noise, not from a texture. */
export const AGED_METALS = {
  brushedSteel: brushed('#d0cecb', 0.32),
  brushedAluminium: brushed('#f5f6f6', 0.36),
  brushedGold: brushed('#ffe39d', 0.3),
  rustedSteel: corroded({
    metal: '#c5c7c8',
    metalRoughness: 0.4,
    crustA: '#8a4a22',
    crustB: '#4f2710',
    scale: 2.5,
    amount: 0.5,
  }),
  rustyIron: corroded({
    metal: '#959597',
    metalRoughness: 0.6,
    crustA: '#7d3f1c',
    crustB: '#3f1e0c',
    scale: 3.5,
    amount: 0.85,
  }),
  tarnishedCopper: corroded({
    metal: '#fad1c2',
    metalRoughness: 0.32,
    crustA: '#4f9d87',
    crustB: '#2f6f62',
    crustRoughness: 0.85,
    scale: 3,
    amount: 0.45,
  }),
  agedBronze: corroded({
    metal: '#dcaf76',
    metalRoughness: 0.42,
    crustA: '#3f6f5d',
    crustB: '#22362b',
    crustRoughness: 0.8,
    scale: 4,
    amount: 0.6,
  }),
  tarnishedSilver: corroded({
    metal: '#fcfaf5',
    metalRoughness: 0.22,
    crustA: '#3b3631',
    crustB: '#1d1a18',
    crustRoughness: 0.55,
    scale: 5,
    amount: 0.4,
  }),
  galvanizedSteel: galvanized,
  hammeredCopper: hammered('#fad1c2', 0.28),
  corrugatedIron: corrugated,
  damascusSteel: damascus,
  scratchedMetal: scratched,
  heatedSteel: heated,
} satisfies Record<string, Template>
