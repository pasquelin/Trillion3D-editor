import type { MaterialDesc } from '@/model/level'
import { graphKit, type Template } from './graphKit'
import { lit, litSurface, plain } from './surfaces'

/**
 * Boxes `Size` metres wide, by the world, so a wall stretched keeps its scale. A surface often lies
 * exactly on a whole metre, the floor at zero first of all: the cell is read a centimetre behind
 * the surface, and the axis the surface faces draws no line.
 */
const prototypeGrid: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#8f96a0', 0.7) })
  const facing = g.node('pixelNormal')
  const at = g.div(g.sub(g.node('worldPosition'), g.mul(facing, 0.01)), g.scalar('Size', 1))
  const whole = g.floor(at)
  const sum = g.add(g.add(g.mask(whole, 'r'), g.mask(whole, 'g')), g.mask(whole, 'b'))
  const parity = g.mul(g.frac(g.mul(sum, 0.5)), 2)
  const away = g.mul(g.abs(g.sub(g.frac(at), 0.5)), g.oneMinus(g.abs(facing)))
  const farthest = g.max(g.max(g.mask(away, 'r'), g.mask(away, 'g')), g.mask(away, 'b'))
  const tiles = g.lerp(g.color('ColorA', '#8f96a0'), g.color('ColorB', '#7b828c'), parity)
  g.out('baseColor', g.lerp(tiles, g.color('Line', '#d8dde3'), g.ramp(farthest, 0.48, 0.008)))
  g.out('roughness', g.scalar('Roughness', 0.7))
  return g.finish()
}

const checker: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#e6e6e6', 0.6) })
  const whole = g.floor(g.mul(g.uv(), g.scalar('Tiles', 8)))
  const sum = g.add(g.mask(whole, 'r'), g.mask(whole, 'g'))
  const parity = g.mul(g.frac(g.mul(sum, 0.5)), 2)
  g.out('baseColor', g.lerp(g.color('ColorA', '#e6e6e6'), g.color('ColorB', '#222226'), parity))
  g.out('roughness', g.scalar('Roughness', 0.6))
  return g.finish()
}

/** Glowing lines on a dark floor, every `Size` metres of the world, breathing together. */
const neonGrid: Template = table => {
  const g = graphKit(table, 'surface', { surface: litSurface('#07070c', 0.25) })
  const at = g.div(g.mask(g.node('worldPosition'), 'rb'), g.scalar('Size', 2))
  const away = g.abs(g.sub(g.frac(at), 0.5))
  const lines = g.ramp(g.max(g.mask(away, 'r'), g.mask(away, 'g')), 0.48, 0.015)
  const breath = g.lerp(0.65, 1, g.pulse(g.mul(g.time(), g.scalar('Speed', 0.25))))
  g.out('baseColor', g.color('Floor', '#07070c'))
  g.out('roughness', g.constant(0.25))
  g.out(
    'emissive',
    g.mul(g.color('Line', '#21e6ff'), g.mul(lines, g.mul(breath, g.scalar('Intensity', 6)))),
  )
  return g.finish()
}

const unlitSurface = (color: string): MaterialDesc => litSurface(color, 1, { kind: 'basic' })

const uvDebug: Template = table => {
  const g = graphKit(table, 'surface', { surface: unlitSurface('#808000') })
  g.out('emissive', g.append(g.frac(g.uv()), 0))
  return g.finish()
}

const normalDebug: Template = table => {
  const g = graphKit(table, 'surface', { surface: unlitSurface('#8080ff') })
  g.out('emissive', g.add(g.mul(g.node('pixelNormal'), 0.5), 0.5))
  return g.finish()
}

export const STYLIZED = {
  toon: plain({ kind: 'toon', color: '#e8674a', roughness: 0.6, metalness: 0 }),
  unlit: plain(unlitSurface('#4aa3ff')),
  wireframe: plain({ ...unlitSurface('#d8e2ee'), wireframe: true }),
  neonWireframe: plain({
    ...unlitSurface('#36f9c5'),
    wireframe: true,
    emissive: '#36f9c5',
    emissiveIntensity: 4,
  }),
  shadowCatcher: plain({
    kind: 'shadow',
    color: '#000000',
    roughness: 1,
    metalness: 0,
    opacity: 0.5,
  }),
  flatFacets: lit('#9fb0c0', 0.6, { flatShading: true }),
  clayRender: plain({ kind: 'lambert', color: '#b9b4aa', roughness: 1, metalness: 0 }),
  prototypeGrid,
  checker,
  neonGrid,
  uvDebug,
  normalDebug,
} satisfies Record<string, Template>
