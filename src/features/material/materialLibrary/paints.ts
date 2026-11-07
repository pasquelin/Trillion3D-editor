import { graphKit, type Template } from './graphKit'
import { corroded } from './metals'
import { coated, lit, physical, physicalSurface, litSurface, waxy } from './surfaces'

/** Diagonal bands of two colours, by the first coordinate: floors, barriers, machine edges. */
const hazard: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#f2c200', 0.5) })
  const across = g.mul(g.uv(), g.scalar('Stripes', 6))
  const diagonal = g.frac(g.add(g.mask(across, 'r'), g.mask(across, 'g')))
  const band = g.ramp(g.abs(g.sub(diagonal, 0.5)), 0.245, 0.01)
  g.out('baseColor', g.lerp(g.color('ColorA', '#f2c200'), g.color('ColorB', '#141414'), band))
  g.out('roughness', g.scalar('Roughness', 0.5))
  return g.finish()
}

export const PAINTS = {
  mattePaint: lit('#d8d4cc', 0.9),
  satinPaint: lit('#c9c5bc', 0.45),
  glossyPaint: physical('#b9302a', 0.15, { clearcoat: 0.6, clearcoatRoughness: 0.05 }),
  primerGrey: lit('#7d8083', 0.75),
  enamel: coated('#f2efe6', 0.12),
  lacquerBlack: coated('#0b0b0c', 0.2, { clearcoatRoughness: 0.02 }),
  lacquerRed: coated('#8f0f12', 0.2, { clearcoatRoughness: 0.02 }),
  militaryOlive: lit('#4b5320', 0.7),
  safetyYellow: lit('#f2c200', 0.45),
  hazardStripes: hazard,
  peelingPaint: corroded({
    metal: '#6f6a63',
    metalRoughness: 0.65,
    crustA: '#d2d6cf',
    crustB: '#a8ada7',
    crustRoughness: 0.7,
    scale: 3.5,
    amount: 0.7,
  }),
} satisfies Record<string, Template>

/** Woven carbon under a varnish: two waves of threads, crossing. */
const carbonFiber: Template = table => {
  const g = graphKit(table, 'surface', {
    surface: physicalSurface('#16161a', 0.35),
    properties: { shadingModel: 'clearCoat' },
  })
  const at = g.mul(g.uv(), g.scalar('Threads', 40))
  const weave = g.mul(g.sine(g.mask(at, 'r')), g.sine(g.mask(at, 'g')))
  const tone = g.ramp(weave, -0.2, 0.4)
  g.out('baseColor', g.lerp(g.color('Dark', '#08080a'), g.color('Light', '#2f2f35'), tone))
  g.out('roughness', g.lerp(0.5, 0.3, tone))
  g.out('clearCoat', g.constant(1))
  g.out('clearCoatRoughness', g.constant(0.04))
  return g.finish()
}

export const PLASTICS = {
  plasticWhite: lit('#e8e8e4', 0.35),
  plasticBlack: lit('#141414', 0.4),
  plasticRed: lit('#b3201c', 0.3),
  toyPlastic: physical('#f2b705', 0.2, { clearcoat: 0.4, clearcoatRoughness: 0.08 }),
  rubber: lit('#1c1c1c', 0.85),
  tireRubber: lit('#101010', 0.93),
  silicone: waxy('#d9d4cf', 0.55, '#f0c9b8'),
  vinyl: physical('#202020', 0.25, { clearcoat: 0.3, clearcoatRoughness: 0.15 }),
  carbonFiber,
  ceramic: coated('#e6e0d4', 0.25, { clearcoat: 0.7, clearcoatRoughness: 0.05 }),
  porcelain: coated('#f6f4ef', 0.1, {
    shadingModel: 'subsurface',
    subsurfaceColor: '#ffe9d6',
  }),
} satisfies Record<string, Template>

const carPaint = (color: string, metalness: number): Template =>
  coated(color, 0.32, { metalness, clearcoatRoughness: 0.02 })

/** Metal flakes under the varnish: each cell of a fine Voronoi field catches the light apart. */
const metallicFlake: Template = table => {
  const color = '#2d5fb0'
  const g = graphKit(table, 'surface', {
    surface: physicalSurface(color, 0.35, { metalness: 0.9 }),
    properties: { shadingModel: 'clearCoat' },
  })
  const at = g.solid()
  const flakes = g.noise(at, { scale: 220, fn: 'voronoi', levels: 1 })
  g.out('baseColor', g.mul(g.color('BaseColor', color), g.lerp(0.65, 1.3, flakes)))
  g.out('metallic', g.scalar('Metallic', 0.9))
  g.out('roughness', g.lerp(0.25, 0.5, flakes))
  g.out('clearCoat', g.constant(1))
  g.out('clearCoatRoughness', g.constant(0.03))
  g.out('clearCoatBottomNormal', g.grain(at, 180, g.scalar('Sparkle', 0.25), 1))
  return g.finish()
}

/** A colour that shifts toward a second one at grazing angles, under the varnish. */
export const pearlescent =
  (facing: string, grazing: string, roughness: number, metallic: number): Template =>
  table => {
    const g = graphKit(table, 'surface', {
      surface: physicalSurface(facing, roughness, { metalness: metallic }),
      properties: { shadingModel: 'clearCoat' },
    })
    const edge = g.node('fresnel', {}, { constExponent: 2.5, constBaseReflectFraction: 0 })
    g.out('baseColor', g.lerp(g.color('Facing', facing), g.color('Grazing', grazing), edge))
    g.out('metallic', g.scalar('Metallic', metallic))
    g.out('roughness', g.scalar('Roughness', roughness))
    g.out('clearCoat', g.constant(1))
    g.out('clearCoatRoughness', g.constant(0.04))
    return g.finish()
  }

export const CAR_PAINTS = {
  carPaintRed: carPaint('#a00d12', 0.2),
  carPaintBlue: carPaint('#0f3d8f', 0.6),
  carPaintBlack: carPaint('#08090b', 0.3),
  carPaintWhite: carPaint('#e9e9e6', 0.05),
  carPaintSilver: carPaint('#b8bbbf', 0.9),
  carPaintGreen: carPaint('#0f4f33', 0.6),
  carPaintYellow: carPaint('#e5ad08', 0.1),
  carPaintOrange: carPaint('#d9500d', 0.3),
  metallicFlake,
  pearlescent: pearlescent('#e6dfd8', '#7f88c9', 0.3, 0.3),
  mattWrap: physical('#2b2f33', 0.55, { metalness: 0.2 }),
} satisfies Record<string, Template>
