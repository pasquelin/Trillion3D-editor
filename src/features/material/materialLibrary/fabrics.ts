import type { GraphPin } from '@/model/materialAsset'
import type { MaterialNodeTable } from '@/model/materialNodeTable'
import { graphKit, type GraphKit, type Template } from './graphKit'
import { physical, physicalSurface } from './surfaces'

/** Cloth without a graph: the physical kind's sheen, the fuzz seen at grazing angles. */
const fabric = (color: string, fuzz: string, sheen: number, roughness: number): Template =>
  physical(color, roughness, { sheen, sheenColor: fuzz, sheenRoughness: 0.5 })

/** A graph on the cloth model: the fuzz is its `subsurfaceColor` output, the amount its `cloth`. */
const clothKit = (table: MaterialNodeTable, color: string, roughness: number) =>
  graphKit(table, 'surface', {
    surface: physicalSurface(color, roughness),
    properties: { shadingModel: 'cloth', twoSided: true },
  })

const clothOutputs = (g: GraphKit, base: GraphPin, fuzz: string, roughness: number) => {
  g.out('baseColor', base)
  g.out('roughness', g.scalar('Roughness', roughness))
  g.out('subsurfaceColor', g.color('Fuzz', fuzz))
  g.out('cloth', g.scalar('Cloth', 0.8))
}

type Weave = {
  warp: string
  weft: string
  threads: number
  fuzz: string
  roughness: number
  /** The threads run on a diagonal, as denim's; square, as canvas's, otherwise. */
  twill?: boolean
  /** How much slubs, the thick and thin of a rough yarn, darken it. */
  slub?: number
}

/** Threads by the first coordinate: a wave across each way, or one along their diagonal. */
const woven =
  ({ warp, weft, threads, fuzz, roughness, twill, slub = 0.1 }: Weave): Template =>
  table => {
    const g = clothKit(table, warp, roughness)
    const at = g.mul(g.uv(), g.scalar('Threads', threads))
    const [u, v] = [g.mask(at, 'r'), g.mask(at, 'g')]
    const weave = twill ? g.pulse(g.add(u, v)) : g.pulse(g.mul(g.sine(u), g.sine(v)))
    const yarn = g.lerp(g.color('Warp', warp), g.color('Weft', weft), weave)
    const slubs = g.noise(g.append(g.mul(at, 0.08), 0.5), { levels: 3 })
    clothOutputs(g, g.mul(yarn, g.lerp(1 - slub, 1, slubs)), fuzz, roughness)
    return g.finish()
  }

/** Coloured bands crossing: each adds its tint where it runs, so their crossings read darker. */
const plaid: Template = table => {
  const base = '#8c1c1f'
  const g = clothKit(table, base, 0.8)
  const at = g.mul(g.uv(), g.scalar('Checks', 6))
  const band = (x: GraphPin) => g.ramp(g.sine(x), 0.3, 0.1)
  const [u, v] = [g.mask(at, 'r'), g.mask(at, 'g')]
  const line = (x: GraphPin) => g.ramp(g.sine(g.mul(x, 4)), 0.92, 0.03)
  const dark = g.saturate(g.add(band(u), band(v)))
  const body = g.lerp(g.color('Base', base), g.color('Bands', '#17243d'), g.mul(dark, 0.75))
  const lines = g.saturate(g.add(line(u), line(v)))
  clothOutputs(g, g.lerp(body, g.color('Line', '#e0c35f'), lines), '#c9a8a8', 0.8)
  return g.finish()
}

/**
 * A flag on a plane held by its first edge: a wave runs along the first coordinate, its height
 * growing away from the pole, pushing the vertices along their normal.
 */
const flag: Template = table => {
  const base = '#b5202a'
  const g = clothKit(table, base, 0.7)
  const along = g.mask(g.uv(), 'r')
  const running = g.sub(g.mul(along, g.scalar('Waves', 2.5)), g.mul(g.time(), g.scalar('Speed', 1)))
  const lift = g.mul(g.mul(g.sine(running), along), g.scalar('Amplitude', 0.18))
  clothOutputs(g, g.color('BaseColor', base), '#e8b4b4', 0.7)
  g.out('worldPositionOffset', g.mul(g.node('vertexNormal'), lift))
  return g.finish()
}

export const FABRICS = {
  cotton: fabric('#e6e2d8', '#ffffff', 0.5, 0.88),
  linen: fabric('#cdbf9f', '#efe6d0', 0.45, 0.85),
  velvet: fabric('#5a0a1c', '#d65a7a', 1, 0.75),
  denim: woven({
    warp: '#2a3f66',
    weft: '#7f8ba0',
    threads: 180,
    fuzz: '#a9b6cc',
    roughness: 0.82,
    twill: true,
  }),
  silk: fabric('#c9405a', '#ffd4dc', 0.7, 0.32),
  satin: fabric('#e9e0d0', '#fff8ee', 0.6, 0.22),
  wool: fabric('#8a7f70', '#d6cdbf', 1, 0.95),
  felt: fabric('#2f6b4f', '#7fbf9f', 0.9, 0.97),
  canvas: woven({
    warp: '#c9bb96',
    weft: '#aea07a',
    threads: 120,
    fuzz: '#e4dac0',
    roughness: 0.88,
  }),
  burlap: woven({
    warp: '#9c7f55',
    weft: '#6f5736',
    threads: 60,
    fuzz: '#c9b08a',
    roughness: 0.95,
    slub: 0.35,
  }),
  suede: fabric('#8f6443', '#c9a282', 1, 0.9),
  carpet: fabric('#6b2f35', '#b56a72', 1, 0.98),
  flag,
  plaid,
} satisfies Record<string, Template>
