import type { GraphPin } from '@/model/materialAsset'
import { graphKit, type GraphKit, type Template } from './graphKit'

/**
 * A pattern a light shines through, tinted by its `Color`. A light function reads no world position,
 * no camera and no normal: only the slot's coordinates and the clock.
 */
const shining =
  (color: string, pattern: (g: GraphKit) => GraphPin): Template =>
  table => {
    const g = graphKit(table, 'lightFunction')
    g.out('emissive', g.mul(g.color('Color', color), pattern(g)))
    return g.finish()
  }

/** A noise of the clock alone, the same across the whole beam. */
const clockNoise = (g: GraphKit, speed: GraphPin, levels: number) =>
  g.noise(g.append(g.mul(g.time(), speed), g.constant([0.5, 0.5])), { levels })

const flickering = (color: string, speed: number, low: number): Template =>
  shining(color, g => g.lerp(g.scalar('Low', low), 1, clockNoise(g, g.scalar('Speed', speed), 3)))

/** Bars at every whole number of `at`: 0 on a bar, 1 between. */
const pane = (g: GraphKit, at: GraphPin, width: GraphPin) => g.ramp(g.joint(at), width, 0.01)

const windowBlinds = shining('#fff1d6', g => {
  const slats = g.sine(g.mul(g.mask(g.uv(), 'g'), g.scalar('Slats', 12)))
  return g.saturate(g.mul(g.add(slats, g.scalar('Openness', 0.2)), 8))
})

const windowPanes = shining('#fff1d6', g => {
  const uv = g.uv()
  const bar = g.scalar('Bar', 0.05)
  const across = pane(g, g.mul(g.mask(uv, 'r'), g.scalar('Columns', 2)), bar)
  const down = pane(g, g.mul(g.mask(uv, 'g'), g.scalar('Rows', 3)), bar)
  return g.mul(across, down)
})

/** A tube that hums, drops out by moments: a slow noise crosses a threshold, a fast wave rides it. */
const neonBuzz = shining('#d8f0ff', g => {
  const dropout = g.ramp(clockNoise(g, g.scalar('Speed', 3), 2), 0.28, 0.03)
  const hum = g.lerp(0.88, 1, g.pulse(g.mul(g.time(), 50)))
  return g.mul(g.lerp(0.08, 1, dropout), hum)
})

const strobe = shining('#ffffff', g =>
  g.ramp(g.sine(g.mul(g.time(), g.scalar('Rate', 6))), g.scalar('Off', 0.6), 0.05),
)

/** Noise drifting across the beam: what is under it passes from sun to shade. */
const passingShade = (
  color: string,
  scale: number,
  speed: number,
  coverage: number,
  levels: number,
) =>
  shining(color, g => {
    const clock = g.mul(g.time(), g.scalar('Speed', speed))
    const drift = g.node(
      'panner',
      { coordinate: g.mul(g.uv(), g.scalar('Scale', scale)), time: clock },
      { speedX: 1, speedY: 0.4 },
    )
    const n = g.noise(g.append(drift, g.mul(clock, 0.3)), { levels })
    const light = g.ramp(n, g.scalar('Coverage', coverage), 0.25)
    return g.lerp(g.scalar('Shade', 0.2), 1, light)
  })

/** The web of light under water: two moving turbulences, each bright along its zero. */
const caustics = shining('#bfe8ff', g => {
  const at = g.mul(g.uv(), g.scalar('Scale', 7))
  const clock = g.mul(g.time(), g.scalar('Speed', 0.5))
  const web = (seed: number, sign: number) => {
    const n = g.noise(g.append(g.add(at, seed), g.mul(clock, sign)), {
      levels: 2,
      turbulence: true,
    })
    return g.pow(g.oneMinus(g.saturate(g.mul(n, 2.2))), 5)
  }
  return g.add(g.mul(g.add(web(0, 1), web(13, -1)), g.scalar('Intensity', 1.6)), 0.25)
})

/** Round spots on a turning grid, each its own colour. */
const disco: Template = table => {
  const g = graphKit(table, 'lightFunction')
  const clock = g.mul(g.time(), g.scalar('Speed', 0.5))
  const turned = g.node('rotator', { coordinate: g.uv(), time: clock }, { speed: 1 })
  const at = g.mul(turned, g.scalar('Spots', 9))
  const cell = g.floor(at)
  const spot = g.oneMinus(g.ramp(g.length(g.sub(g.frac(at), 0.5)), 0.22, 0.05))
  const seed = g.dot(cell, g.constant([0.37, 0.71]))
  g.out('emissive', g.mul(g.palette(seed), g.mul(spot, g.scalar('Intensity', 2))))
  return g.finish()
}

/** A turning beam whose colour swaps at every half turn of its own clock. */
const emergencyBeacon: Template = table => {
  const g = graphKit(table, 'lightFunction')
  const speed = g.scalar('Speed', 1)
  const turned = g.node(
    'rotator',
    { coordinate: g.uv(), time: g.mul(g.time(), speed) },
    { speed: 3 },
  )
  const beam = g.ramp(g.mask(turned, 'r'), 0.5, 0.2)
  const swap = g.ramp(g.sine(g.mul(g.time(), speed)), 0, 0.03)
  const tone = g.lerp(g.color('ColorA', '#ff1a1a'), g.color('ColorB', '#1a3cff'), swap)
  g.out('emissive', g.mul(tone, g.lerp(0.12, 1, beam)))
  return g.finish()
}

/** The blades of a ceiling fan turning before the light, by the angle about the slot's centre. */
const fanShadow = shining('#fff1d6', g => {
  const speed = g.mul(g.time(), g.scalar('Speed', 0.6))
  const from = g.sub(g.node('rotator', { coordinate: g.uv(), time: speed }, { speed: 1 }), 0.5)
  const angle = g.node('arctangent2', { y: g.mask(from, 'g'), x: g.mask(from, 'r') })
  const lobes = g.node('sine', { input: g.mul(angle, g.scalar('Blades', 4)) }, { period: 0 })
  const open = g.ramp(lobes, g.scalar('Width', 0.1), 0.12)
  const hub = g.ramp(g.length(from), 0.07, 0.01)
  return g.lerp(g.scalar('Shade', 0.1), 1, g.mul(g.oneMinus(open), hub))
})

export const LIGHT_FUNCTIONS = {
  windowBlinds,
  windowPanes,
  flicker: flickering('#ffffff', 8, 0.35),
  candleFlicker: flickering('#ffb46b', 3, 0.6),
  neonBuzz,
  strobe,
  cloudShadows: passingShade('#fff6e6', 2.5, 0.04, 0.4, 5),
  canopy: passingShade('#f6ffd9', 9, 0.05, 0.42, 3),
  caustics,
  disco,
  emergencyBeacon,
  fanShadow,
} satisfies Record<string, Template>
