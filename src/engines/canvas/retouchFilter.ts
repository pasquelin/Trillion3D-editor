import { defaultFilterVert, Filter } from 'pixi.js'
import { dabSpacing } from './brush'
import {
  coarserOf,
  type Ending,
  type Finish,
  gaussianPasses,
  tuneGaussian,
  weighedMain,
} from './gaussian'
import type { RetouchEffect } from './retouch'
import { FRAGMENT_PRELUDE } from './shaderPrelude'
import { REPLACING } from './strokeBlends'
import { drawBound } from './unbind'
import { uniformsOf, weigh, weighing, type Weight } from './weighedPass'

/**
 * How far one stroke over a spot spreads the blur — two standard deviations — as a fraction of the
 * brush's radius: a wide brush blurs wide, and the blur never reaches past the disc that lays it.
 */
const BLUR_REACH = 0.5

/**
 * The unsharp mask's gain over one stroke: the detail its blurred neighbourhood misses, doubled —
 * Unsharp Mask at 100 %. More, and two strokes over a spot rang with halos and grain.
 */
const SHARPEN_GAIN = 1

/**
 * How many dabs of a brush of `size` lie over a point a stroke runs through: each covers the size,
 * laid `dabSpacing` apart whatever the hand's speed (`dabsBetween`). Each dab reworks what the one
 * before left, so its own share is what that many of them pile up to over one stroke.
 */
const overlap = (size: number): number => size / dabSpacing(size)

/**
 * One dab's blur, a standard deviation in document pixels, for a brush of `size`: blurs in a row
 * add up as the root of the sum of their squares, so a stroke's spreads as `BLUR_REACH` says.
 */
const dabSigma = (size: number): number => ((size / 2) * BLUR_REACH) / 2 / Math.sqrt(overlap(size))

/** One dab's sharpen: a stroke's dabs multiply the detail by 1 + `SHARPEN_GAIN`. */
const dabSharpen = (size: number): number => (1 + SHARPEN_GAIN) ** (1 / overlap(size)) - 1

/** One level of 255, as GLSL reads it: the least difference from its neighbours sharpened. */
const THRESHOLD = (1 / 255).toFixed(6)

/** How far the sharpen's neighbourhood reaches, in pixels: a 5×5 Gaussian of deviation 1. */
const SHARPEN_RADIUS = 2

/** That neighbourhood's weights, row by row, as GLSL literals: worked out here, never per pixel. */
const SHARPEN_KERNEL = Array.from({ length: (2 * SHARPEN_RADIUS + 1) ** 2 }, (_, at) => {
  const x = (at % (2 * SHARPEN_RADIUS + 1)) - SHARPEN_RADIUS
  const y = Math.floor(at / (2 * SHARPEN_RADIUS + 1)) - SHARPEN_RADIUS
  return Math.exp(-0.5 * (x * x + y * y)).toFixed(8)
})

/**
 * An unsharp mask — Pixi has none: each pixel pushed away from its neighbourhood blurred (a 5×5
 * Gaussian) by `uAmount`. Wider than 3×3 on purpose: on a soft edge the difference from a 3×3
 * average is a level or two, which a dab's share of the stroke's gain rounds away to nothing on
 * 8-bit pixels. Straight colour to work on, the pass reading premultiplied pixels; the neighbours
 * weighed by their coverage, so a transparent one does not darken an edge. The alpha is the
 * pixel's own: sharpening crispens colour, never coverage. A difference under `THRESHOLD` is left
 * alone: on a smooth gradient it is the rounding of 8-bit values, and dab after dab would grow it
 * into grain. Ended as the blur's last pass is (`Finish`), a pixel of no weight left before its
 * neighbourhood is read.
 */
const sharpen = (ending: Ending, light: boolean) => /* glsl */ `${FRAGMENT_PRELUDE}
uniform float uAmount;
${ending.header}
const float KERNEL[${SHARPEN_KERNEL.length}] = float[${SHARPEN_KERNEL.length}](${SHARPEN_KERNEL.join(', ')});

vec4 sharpened(void) {
  vec4 centre = texture(uTexture, vTextureCoord);
  vec4 around = vec4(0.0);
  for (int y = -${SHARPEN_RADIUS}; y <= ${SHARPEN_RADIUS}; y++) {
    for (int x = -${SHARPEN_RADIUS}; x <= ${SHARPEN_RADIUS}; x++) {
      vec2 at = vTextureCoord + vec2(float(x), float(y)) * uInputPixel.zw;
      float weight = KERNEL[(y + ${SHARPEN_RADIUS}) * ${2 * SHARPEN_RADIUS + 1} + x + ${SHARPEN_RADIUS}];
      around += texture(uTexture, clamp(at, uInputClamp.xy, uInputClamp.zw)) * weight;
    }
  }
  if (centre.a <= 0.0 || around.a <= 0.0) return centre;
  vec3 color = centre.rgb / centre.a;
  vec3 average = around.rgb / around.a;
  vec3 detail = color - average;
  detail = sign(detail) * max(abs(detail) - ${THRESHOLD}, 0.0);
  color = ${light ? 'max(color + detail * uAmount, 0.0)' : 'clamp(color + detail * uAmount, 0.0, 1.0)'};
  return vec4(color * centre.a, centre.a);
}

${weighedMain(ending, '', 'sharpened()')}`

/**
 * How a rework is tuned for a brush: how far its passes read past a pixel, in SURFACE pixels — the
 * margin a dab's read is cut with — and how many times coarser than the surface they run, a whole
 * number: Pixi rounds the box a pass writes to that grain, and the read has to be rounded to it
 * too (`alignedTo`), or the last pass writes past what the undo photographed.
 */
export type Tuned = { reach: number; grain: number }

/**
 * The passes the blur or the sharpen draws what a dab read through, in order; `tune`, which sets
 * them for a brush of `size` (document pixels) drawn at `scale` surface pixels to one (`Tuned`);
 * `drawWeighed`, which draws with the last pass aimed at a dab (`weigh`) and lets go of what it
 * read once drawn (`drawBound`); and whether that pass needs the dab's read beside its input
 * (`readsOld`). None is clipped to what it draws into, as Pixi clips a pass by default:
 * the margin read around the dab would be cut off.
 */
export type Rework = {
  filters: readonly Filter[]
  tune: (size: number, scale: number) => Tuned
  drawWeighed: (weight: Weight, draw: () => boolean) => boolean
  readsOld: boolean
}

/**
 * The blur's or the sharpen's passes for one stroke — `straight` on locked transparency, `light` on
 * a float picture's pixels, which the sharpen leaves uncut past 1. A
 * filtered sprite is composited with its LAST pass's blend, never its own: the last lays the pixel
 * it worked out in place of the one there (`REPLACING`), nothing erased first.
 */
export function createRetouch(effect: RetouchEffect, straight: boolean, light = false): Rework {
  const { filters, last, tune, readsOld } =
    effect === 'blur'
      ? blurring(weighing(straight, true))
      : sharpening(weighing(straight, false), light)
  for (const filter of filters) filter.clipToViewport = false
  last.blendMode = REPLACING
  return {
    filters,
    tune,
    readsOld,
    drawWeighed: (weight, draw) => drawBound(last, weigh(last, weight), draw),
  }
}

/** A rework's passes, the one they end with, and what tunes them. */
type Passes = Pick<Rework, 'filters' | 'tune' | 'readsOld'> & { last: Filter }

/**
 * The blur's two passes, the second ending with the weight — and reading, beside its input, what
 * the first was handed; tuned again only for another brush.
 */
function blurring(ended: Finish): Passes {
  const filters = gaussianPasses(ended)
  let tuned = { sigma: Number.NaN, reach: 0, grain: 1 }
  return {
    filters,
    last: filters[1],
    readsOld: true,
    tune: (size, scale) => {
      const sigma = dabSigma(size) * scale
      if (sigma !== tuned.sigma) {
        tuned = { sigma, reach: tuneGaussian(filters, sigma), grain: coarserOf(sigma) }
      }
      return tuned
    },
  }
}

/**
 * The sharpen's one pass, ending with the weight; its input is the read itself. On a float
 * picture's light (`light`) its colour is cut at nought alone: cut at 1, a sun would go grey.
 */
function sharpening(ended: Finish, light: boolean): Passes {
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment: sharpen(ended, light) },
    resources: { ...ended.resources, sharpenUniforms: { uAmount: { value: 0, type: 'f32' } } },
  })
  return {
    filters: [filter],
    last: filter,
    readsOld: false,
    tune: size => {
      const uniforms = uniformsOf(filter, 'sharpenUniforms')
      if (uniforms) uniforms.uAmount = dabSharpen(size)
      // The kernel's reach, and one more for the sampler's rounding, at the surface's own grain.
      return { reach: SHARPEN_RADIUS + 1, grain: 1 }
    },
  }
}
