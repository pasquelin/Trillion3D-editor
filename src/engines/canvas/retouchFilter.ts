import { defaultFilterVert, Filter } from 'pixi.js'
import { gaussianPasses, tuneGaussian } from './gaussian'
import type { RetouchEffect } from './retouch'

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
 * How many dabs lie over a point a stroke runs through: they are laid a quarter of the size apart
 * (`dabSpacing`), and each covers the size. Each dab reworks what the one before left, so its own
 * share is what OVERLAP of them pile up to over one stroke.
 */
const OVERLAP = 4

/**
 * One dab's blur, a standard deviation in document pixels, for a brush of `size`: blurs in a row
 * add up as the root of the sum of their squares, so OVERLAP of them spread as `BLUR_REACH` says.
 */
const dabSigma = (size: number): number => ((size / 2) * BLUR_REACH) / 2 / Math.sqrt(OVERLAP)

/** One dab's sharpen: OVERLAP of them multiply the detail by 1 + `SHARPEN_GAIN`. */
const DAB_SHARPEN = (1 + SHARPEN_GAIN) ** (1 / OVERLAP) - 1

/** One level of 255, as GLSL reads it: the least difference from its neighbours sharpened. */
const THRESHOLD = (1 / 255).toFixed(6)

/** How far the sharpen's neighbourhood reaches, in pixels: a 5×5 Gaussian of deviation 1. */
const SHARPEN_RADIUS = 2

/**
 * An unsharp mask — Pixi has none: each pixel pushed away from its neighbourhood blurred (a 5×5
 * Gaussian) by `uAmount`. Wider than 3×3 on purpose: on a soft edge the difference from a 3×3
 * average is a level or two, which a dab's share of the stroke's gain rounds away to nothing on
 * 8-bit pixels. Straight colour to work on, the pass reading premultiplied pixels; the neighbours
 * weighed by their coverage, so a transparent one does not darken an edge. The alpha is the
 * pixel's own: sharpening crispens colour, never coverage. A difference under `THRESHOLD` is left
 * alone: on a smooth gradient it is the rounding of 8-bit values, and dab after dab would grow it
 * into grain.
 */
const SHARPEN = /* glsl */ `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform vec4 uInputClamp;
uniform float uAmount;

void main(void) {
  vec4 centre = texture(uTexture, vTextureCoord);
  vec4 around = vec4(0.0);
  for (int y = -${SHARPEN_RADIUS}; y <= ${SHARPEN_RADIUS}; y++) {
    for (int x = -${SHARPEN_RADIUS}; x <= ${SHARPEN_RADIUS}; x++) {
      vec2 at = vTextureCoord + vec2(float(x), float(y)) * uInputSize.zw;
      float weight = exp(-0.5 * float(x * x + y * y));
      around += texture(uTexture, clamp(at, uInputClamp.xy, uInputClamp.zw)) * weight;
    }
  }
  if (centre.a <= 0.0 || around.a <= 0.0) {
    finalColor = centre;
    return;
  }
  vec3 color = centre.rgb / centre.a;
  vec3 average = around.rgb / around.a;
  vec3 detail = color - average;
  detail = sign(detail) * max(abs(detail) - ${THRESHOLD}, 0.0);
  color = clamp(color + detail * uAmount, 0.0, 1.0);
  finalColor = vec4(color * centre.a, centre.a);
}
`

/**
 * The passes the blur or the sharpen draws what a dab read through, in order, and `tune`, which
 * sets them for a brush of `size` (document pixels) drawn at `scale` surface pixels to one: it
 * answers how far they read past a pixel, in SURFACE pixels — the margin a dab's read is cut with.
 * None is clipped to what it draws into, as Pixi clips a pass by default: the dab's patch is no
 * wider than its disc, and the margin read around it would be cut off.
 */
export type Rework = { filters: Filter[]; tune: (size: number, scale: number) => number }

/** The blur's or the sharpen's passes for one dab; the strength weighs the dab, not the passes. */
export function createRetouch(effect: RetouchEffect): Rework {
  if (effect === 'blur') {
    const filters = gaussianPasses()
    for (const filter of filters) filter.clipToViewport = false
    return { filters, tune: (size, scale) => tuneGaussian(filters, dabSigma(size) * scale) }
  }
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment: SHARPEN },
    resources: { sharpenUniforms: { uAmount: { value: DAB_SHARPEN, type: 'f32' } } },
  })
  filter.clipToViewport = false
  // The kernel's reach, and one more for the sampler's rounding.
  return { filters: [filter], tune: () => SHARPEN_RADIUS + 1 }
}
