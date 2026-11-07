import type { GraphPin } from '@/model/materialAsset'
import { graphKit, type GraphKit, type Template } from './graphKit'

/** The image remade by `effect`, `Amount` mixing it back with what it was. */
const graded =
  (effect: (g: GraphKit, image: GraphPin) => GraphPin, amount = 1): Template =>
  table => {
    const g = graphKit(table, 'postProcess')
    const image = g.scene()
    g.out('emissive', g.lerp(image, effect(g, image), g.scalar('Amount', amount)))
    return g.finish()
  }

/** A template whose whole graph is `body`'s, its colour the emission. */
const screen =
  (body: (g: GraphKit) => GraphPin): Template =>
  table => {
    const g = graphKit(table, 'postProcess')
    g.out('emissive', body(g))
    return g.finish()
  }

const sizeOf = (g: GraphKit) => g.node('sceneTextureSize')

/** The image's coordinates with its width to its height: a circle on it stays round. */
const squared = (g: GraphKit, at: GraphPin) => {
  const size = sizeOf(g)
  return g.mul(at, g.div(size, g.mask(size, 'g')))
}

/** One pixel, as a step in the image's coordinates. */
const pixel = (g: GraphKit) => g.node('sceneTextureSize', {}, { inverse: true })

/** 0 at the image's centre, 1 at its corners, by `power`. */
const edgeOf = (g: GraphKit, power: GraphPin | number) =>
  g.pow(g.saturate(g.mul(g.length(g.sub(g.uv(), 0.5)), 1.414)), power)

/** A number at each pixel, a new one at each moment: film grain's. */
const pixelNoise = (g: GraphKit) => g.hash(g.add(g.uv(), g.mul(g.frac(g.mul(g.time(), 3.1)), 6.1)))

/** The image's distance in metres, its sky held near: a far pixel stays finite in every formula. */
const depthOf = (g: GraphKit) =>
  g.min(g.channel(g.node('sceneTexture', {}, { id: 'sceneDepth' }), 'r'), 2000)

/** Fog over distance: Beer's law, what `density` per metre leaves of the view. */
const fogOf = (g: GraphKit, distance: GraphPin, density: GraphPin) =>
  g.oneMinus(g.exp(g.mul(g.mul(distance, density), -1)))

/** The screen's rain: running drops and still beads bend the image by their lean. */
const rainOnLens = screen(g => {
  const uv = g.uv()
  // The image's second coordinate grows downward: `rain` reads the running drops falling.
  const drops = g.rain(squared(g, uv), g.scalar('Density', 0.34), g.scalar('Speed', 0.35))
  const amount = g.scalar('Amount', 1.6)
  const lean = g.mul(drops.slope, g.mul(amount, -1))
  const lit = g.mul(drops.mask, g.mul(amount, 0.08))
  return g.mul(g.scene(g.add(uv, lean), true), g.add(lit, 1))
})

/** Frost growing in from the corners with `Amount`, scattering the image behind it. */
const frostOnLens = screen(g => {
  const uv = g.uv()
  const at = g.append(g.mul(squared(g, uv), 18), 0.5)
  const crystals = g.noise(at, { levels: 4, turbulence: true })
  const grown = g.add(edgeOf(g, 1.5), g.mul(crystals, 0.45))
  const frost = g.ramp(grown, g.oneMinus(g.scalar('Amount', 0.55)), 0.2)
  const shift = g.sub(g.append(crystals, g.noise(at, { scale: 1.7, levels: 3 })), 0.3)
  const seen = g.scene(g.add(uv, g.mul(shift, g.mul(frost, 0.06))), true)
  return g.lerp(seen, g.vector('Tint', [0.9, 0.96, 1, 1]), g.mul(frost, 0.65))
})

const vignette = screen(g => {
  const image = g.scene()
  const dark = g.mul(edgeOf(g, g.scalar('Softness', 2.2)), g.scalar('Amount', 0.8))
  return g.lerp(image, g.mul(image, g.vector('Tint', [0, 0, 0, 1])), g.saturate(dark))
})

const filmGrain = screen(g =>
  g.add(g.scene(), g.mul(g.sub(pixelNoise(g), 0.5), g.scalar('Amount', 0.12))),
)

const chromaticAberration = screen(g => {
  const uv = g.uv()
  const from = g.sub(uv, 0.5)
  const shift = g.mul(from, g.mul(g.length(from), g.scalar('Amount', 0.03)))
  const red = g.channel(g.scene(g.add(uv, shift), true), 'r')
  const green = g.channel(g.scene(), 'g')
  const blue = g.channel(g.scene(g.sub(uv, shift), true), 'b')
  return g.append(g.append(red, green), blue)
})

const nightVision = graded(g => {
  const bright = g.mul(g.grey(g.scene()), g.scalar('Gain', 2.6))
  const grain = g.mul(g.sub(pixelNoise(g), 0.5), g.scalar('Grain', 0.2))
  const lines = g.lerp(0.88, 1, g.pulse(g.mul(g.mask(g.uv(), 'g'), 240)))
  const seen = g.mul(g.add(bright, grain), g.mul(lines, g.oneMinus(edgeOf(g, 2.4))))
  return g.mul(g.vector('Tint', [0.3, 1, 0.35, 1]), seen)
})

/** Brightness read as heat: this is a colour ramp, there is no temperature in the scene. */
const thermal = graded((g, image) => {
  const level = g.grey(image)
  const cold = g.lerp(g.constant([0.02, 0, 0.3]), g.constant([0.5, 0, 0.6]), g.ramp(level, 0, 0.3))
  const warm = g.lerp(cold, g.constant([1, 0.2, 0]), g.ramp(level, 0.3, 0.3))
  return g.lerp(warm, g.constant([1, 0.95, 0.5]), g.ramp(level, 0.6, 0.35))
})

/** A gentle two-way wobble, slow: what a wave of water or of hot air does to the rays. */
const wobbleOf = (
  g: GraphKit,
  uv: GraphPin,
  scale: number[],
  speed: GraphPin,
  amount: GraphPin,
) => {
  const at = g.append(g.mul(uv, g.constant(scale)), g.mul(g.time(), speed))
  const x = g.noise(at, { levels: 2, min: -1, max: 1 })
  const y = g.noise(g.add(at, g.constant([5.2, 1.3, 7.7])), { levels: 2, min: -1, max: 1 })
  return g.mul(g.append(x, y), amount)
}

const underwater = screen(g => {
  const uv = g.uv()
  const wobble = wobbleOf(g, uv, [7, 5], g.scalar('Speed', 0.3), g.scalar('Amount', 0.008))
  const seen = g.scene(g.add(uv, wobble), true)
  const tint = g.vector('Tint', [0.05, 0.35, 0.45, 1])
  const fog = fogOf(g, depthOf(g), g.scalar('Density', 0.06))
  return g.lerp(g.mul(seen, g.constant([0.65, 0.92, 1])), tint, fog)
})

const crt = screen(g => {
  const uv = g.uv()
  const from = g.sub(uv, 0.5)
  const bulged = g.add(
    g.mul(from, g.add(g.mul(g.dot(from, from), g.scalar('Curve', 0.25)), 1)),
    0.5,
  )
  const lines = g.pulse(g.mul(g.mask(bulged, 'g'), g.scalar('Lines', 240)))
  const dim = g.lerp(1, lines, g.scalar('Amount', 0.4))
  const seen = g.scene(bulged, true)
  return g.mul(seen, g.mul(dim, g.oneMinus(edgeOf(g, 3))))
})

/** Coordinates snapped to the centres of a grid `height` cells high. */
const snapped = (g: GraphKit, height: GraphPin) => {
  const size = sizeOf(g)
  const wide = g.div(g.mask(size, 'r'), g.mask(size, 'g'))
  const grid = g.append(g.mul(wide, height), height)
  return g.div(g.add(g.floor(g.mul(g.uv(), grid)), 0.5), grid)
}

const pixelate = screen(g => g.scene(snapped(g, g.scalar('Pixels', 180))))

/** A colour stepped down to `levels` shades a channel. */
const steppedOf = (g: GraphKit, color: GraphPin, levels: GraphPin) =>
  g.div(g.floor(g.add(g.mul(color, levels), 0.5)), levels)

const posterize = graded((g, image) => steppedOf(g, image, g.scalar('Levels', 5)))

const heatHaze = screen(g => {
  const uv = g.uv()
  const rising = g.sub(uv, g.mul(g.constant([0, 1]), g.mul(g.time(), g.scalar('Speed', 0.5))))
  const wobble = wobbleOf(g, rising, [24, 12], g.scalar('Churn', 0.8), g.scalar('Amount', 0.005))
  return g.scene(g.add(uv, wobble), true)
})

/** Two images swaying apart. */
const drunk = screen(g => {
  const uv = g.uv()
  const clock = g.mul(g.time(), g.scalar('Speed', 0.2))
  const amount = g.scalar('Amount', 0.025)
  const sway = g.append(
    g.sine(g.add(g.mul(g.mask(uv, 'g'), 1.2), clock)),
    g.cosine(g.add(g.mul(g.mask(uv, 'r'), 0.8), g.mul(clock, 0.7))),
  )
  const shift = g.mul(sway, amount)
  return g.lerp(g.scene(g.add(uv, shift), true), g.scene(g.sub(uv, shift), true), 0.5)
})

/** Red from the edges by `Amount`, which a script raises with the damage taken: none at zero. */
const damageVignette = screen(g => {
  const image = g.scene()
  const amount = g.scalar('Amount', 0.5)
  const beat = g.lerp(0.75, 1, g.pulse(g.mul(g.time(), g.scalar('Pulse', 1.2))))
  const reach = g.saturate(g.mul(edgeOf(g, 1.6), g.mul(g.mul(amount, 2.2), beat)))
  const drained = g.lerp(image, g.grey(image), g.mul(amount, 0.6))
  return g.lerp(drained, g.vector('Tint', [0.55, 0.02, 0.02, 1]), reach)
})

/** Bright parts of a wide blur laid over the image: lighter wherever either is. */
const dreamGlow = screen(g => {
  const uv = g.uv()
  const image = g.scene()
  const radius = g.scalar('Radius', 0.012)
  const tap = (x: number, y: number) => g.scene(g.add(uv, g.mul(g.constant([x, y]), radius)), true)
  const blur = g.mul(g.add(g.add(tap(1, 1), tap(-1, 1)), g.add(tap(1, -1), tap(-1, -1))), 0.25)
  const haze = g.mul(
    g.mul(g.mul(blur, blur), g.vector('Tint', [1, 0.92, 0.98, 1])),
    g.scalar('Amount', 0.8),
  )
  return g.oneMinus(g.mul(g.oneMinus(image), g.oneMinus(g.saturate(haze))))
})

const depthFog = screen(g => {
  const beyond = g.max(g.sub(depthOf(g), g.scalar('Start', 2)), 0)
  const fog = fogOf(g, beyond, g.scalar('Density', 0.03))
  return g.lerp(g.scene(), g.vector('Tint', [0.72, 0.76, 0.8, 1]), fog)
})

/** Black where brightness changes between pixels across, over flat steps of colour. */
const comicEdges = graded((g, image) => {
  const uv = g.uv()
  const step = g.mul(pixel(g), g.scalar('Thickness', 1.5))
  const other = g.mul(step, g.constant([1, -1]))
  const across = (by: GraphPin) =>
    g.abs(g.sub(g.grey(g.scene(g.add(uv, by))), g.grey(g.scene(g.sub(uv, by)))))
  const line = g.ramp(g.add(across(step), across(other)), g.scalar('Threshold', 0.12), 0.08)
  return g.mul(steppedOf(g, image, g.scalar('Levels', 6)), g.oneMinus(line))
})

const tealOrange = graded((g, image) => {
  const shades = g.lerp(
    g.vector('Shadows', [0.45, 0.8, 0.95, 1]),
    g.vector('Highlights', [1.25, 1, 0.75, 1]),
    g.grey(image),
  )
  return g.mul(image, shades)
}, 0.7)

const bleachBypass = graded((g, image) => {
  const hard = g.node('contrast', { input: image }, { constAmount: 1.4 })
  return g.lerp(hard, g.grey(image), 0.45)
})

const letterbox = screen(g => {
  const away = g.abs(g.sub(g.mask(g.uv(), 'g'), 0.5))
  const bars = g.ramp(away, g.sub(0.5, g.scalar('Bars', 0.128)), 0.002)
  return g.mul(g.scene(), g.oneMinus(bars))
})

const fisheye = screen(g => {
  const from = g.sub(g.uv(), 0.5)
  const bulge = g.add(g.mul(g.dot(from, from), g.scalar('Amount', 0.6)), 1)
  return g.scene(g.add(g.mul(from, bulge), 0.5), true)
})

/** Bands of the image thrown sideways at moments, its channels apart. */
const glitch = screen(g => {
  const uv = g.uv()
  const moment = g.floor(g.mul(g.time(), g.scalar('Rate', 12)))
  const band = g.floor(g.mul(g.mask(uv, 'g'), g.scalar('Bands', 24)))
  const roll = g.hash(g.append(band, moment))
  const size = g.hash(g.append(moment, band))
  const thrown = g.mul(g.ramp(roll, 0.82, 0.02), g.sub(size, 0.5))
  const shift = g.append(g.mul(thrown, g.scalar('Amount', 0.12)), 0)
  const red = g.channel(g.scene(g.add(uv, g.mul(shift, 1.5))), 'r')
  const green = g.channel(g.scene(g.add(uv, shift)), 'g')
  const blue = g.channel(g.scene(), 'b')
  return g.append(g.append(red, green), blue)
})

const radialBlur = screen(g => {
  const uv = g.uv()
  const amount = g.scalar('Amount', 0.08)
  const tap = (share: number) => g.scene(g.lerp(uv, 0.5, g.mul(amount, share)), true)
  const far = g.add(g.add(tap(1), tap(0.75)), g.add(tap(0.5), tap(0.25)))
  return g.mul(g.add(far, g.scene()), 0.2)
})

const sharpen = screen(g => {
  const uv = g.uv()
  const image = g.scene()
  const step = pixel(g)
  const tap = (x: number, y: number) => g.scene(g.add(uv, g.mul(step, g.constant([x, y]))))
  const around = g.add(g.add(tap(1, 0), tap(-1, 0)), g.add(tap(0, 1), tap(0, -1)))
  const detail = g.sub(image, g.mul(around, 0.25))
  return g.add(image, g.mul(detail, g.scalar('Amount', 1.2)))
})

/** Black but for a round sight and its cross. */
const scope = screen(g => {
  const from = squared(g, g.sub(g.uv(), 0.5))
  const round = g.oneMinus(g.ramp(g.length(from), g.scalar('Radius', 0.42), 0.012))
  const away = g.abs(from)
  const cross = g.oneMinus(g.ramp(g.min(g.mask(away, 'r'), g.mask(away, 'g')), 0.0012, 0.001))
  return g.mul(g.mul(g.scene(), round), g.oneMinus(cross))
})

/** Few, large pixels in four shades of one green. */
const retroHandheld = screen(g => {
  const level = g.grey(g.scene(snapped(g, g.scalar('Pixels', 144))))
  const stepped = g.saturate(g.mul(g.floor(g.mul(level, 3.99)), 0.333))
  return g.lerp(
    g.vector('Dark', [0.05, 0.2, 0.05, 1]),
    g.vector('Light', [0.6, 0.73, 0.06, 1]),
    stepped,
  )
})

export const SCREEN_EFFECTS = {
  rainOnLens,
  frostOnLens,
  blackAndWhite: graded((g, image) => g.grey(image)),
  sepia: graded((g, image) => g.mul(g.grey(image), g.vector('Tint', [1.12, 0.9, 0.65, 1]))),
  vignette,
  filmGrain,
  chromaticAberration,
  nightVision,
  thermal,
  underwater,
  crt,
  pixelate,
  posterize,
  invert: graded((g, image) => g.oneMinus(image)),
  heatHaze,
  drunk,
  damageVignette,
  screenFade: graded(g => g.vector('Tint', [0, 0, 0, 1]), 0.5),
  dreamGlow,
  depthFog,
  comicEdges,
  tealOrange,
  bleachBypass,
  letterbox,
  fisheye,
  glitch,
  radialBlur,
  sharpen,
  scope,
  retroHandheld,
} satisfies Record<string, Template>
