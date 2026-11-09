import { defaultFilterVert, Filter } from 'pixi.js'
import { FRAGMENT_PRELUDE } from './shaderPrelude'

/**
 * The widest deviation the passes run at full resolution, in texels. Past it they work at a coarser
 * resolution, so the taps never grow past `MAX_PAIRS`: a soft brush of 512 has a deviation of 64,
 * and a blur on a layer shrunk to a quarter four times its brush's.
 */
const FULL_SIGMA = 32

/** Pairs of taps on each side of a pixel: three deviations of `FULL_SIGMA`, two texels a pair. */
const MAX_PAIRS = Math.ceil((3 * FULL_SIGMA) / 2)

/** The least deviation, in texels: too small a blur weighs each pixel's own value alone. */
const LEAST_SPREAD = 0.01

/**
 * What ends the last pass of a blur that is not laid as it is — the retouch's weight
 * (`retouchFilter.ts`): its own vertex shader, the declarations it reads, the GLSL function that
 * answers a pixel's weight before any tap is read, the one the blurred colour and that weight go
 * through — a pixel of no weight goes through it at once, with no colour, and no tap is read for
 * it — and the resources those name.
 */
export type Finish = {
  vertex: string
  header: string
  weight: string
  finish: string
  resources: Record<string, unknown>
}

/** What a pass's GLSL ends with (`Finish`): the declarations, the weight, and what it goes through. */
export type Ending = Pick<Finish, 'header' | 'weight' | 'finish'>

/**
 * The `main` a weighed pass runs: the pixel's weight, `k`, first — a pixel of none goes through the
 * finish at once, with no colour, and nothing else is read for it — then `body`, then `result`
 * through the finish with its weight.
 */
export const weighedMain = (
  { weight, finish }: Ending,
  body: string,
  result: string,
): string => /* glsl */ `void main(void) {
  float k = ${weight}();
  if (k == 0.0) {
    finalColor = ${finish}(vec4(0.0), k);
    return;
  }
${body}
  finalColor = ${finish}(${result}, k);
}
`

/**
 * How many times coarser than its input a blur of a deviation of `sigma` runs: whole, so the box
 * Pixi rounds a pass to at that resolution is one the caller can round to as well (`alignedTo`);
 * one up to `FULL_SIGMA`.
 */
export const coarserOf = (sigma: number): number => Math.max(1, Math.ceil(sigma / FULL_SIGMA))

/**
 * One axis of a Gaussian blur, the editor's own rather than Pixi's `BlurFilter`: on a real GPU
 * Pixi's passes read past what they were given — the spare room of the pooled texture they draw
 * into, transparent or stale — which left boxes and a grain around a soft dab and ate a band of a
 * blurred dab's alpha along its right and bottom edges. Every tap here is clamped to the input
 * (`uInputClamp`): what lies past it repeats its edge.
 *
 * Every texel within three deviations counts: a tap reads between two texels, where the sampler's
 * linear filtering weighs them as the Gaussian would — half the reads for the same sum, and no
 * texel skipped, which would read the picture as a comb and lay a soft edge as a staircase of
 * bands. Where each pair reads and what it weighs (`uTaps`, in texels of the input — its own,
 * `uInputPixel`, which a coarser resolution makes larger) are worked out once a tuning
 * (`tuneGaussian`), never per pixel.
 */
const blur = (ending: Ending): string => /* glsl */ `${FRAGMENT_PRELUDE}
uniform vec2 uAxis;
uniform float uCentre;
uniform vec2 uTaps[${MAX_PAIRS}];
uniform float uPairs;
${ending.header}
vec4 tapAt(vec2 at) {
  return texture(uTexture, clamp(at, uInputClamp.xy, uInputClamp.zw));
}

${weighedMain(
  ending,
  `  vec2 texel = uAxis * uInputPixel.zw;
  vec4 sum = tapAt(vTextureCoord) * uCentre;
  for (int pair = 0; pair < ${MAX_PAIRS}; pair++) {
    if (float(pair) >= uPairs) break;
    vec2 offset = texel * uTaps[pair].x;
    sum += (tapAt(vTextureCoord + offset) + tapAt(vTextureCoord - offset)) * uTaps[pair].y;
  }`,
  'sum',
)}`

/** Laid as it is blurred, every pixel weighing all. */
const AS_IS: Ending = {
  header: 'float whole() { return 1.0; }\nvec4 asIs(vec4 colour, float k) { return colour; }',
  weight: 'whole',
  finish: 'asIs',
}

/** One axis of the blur, across (1, 0) or down (0, 1); `ended`, the last of a retouch's passes. */
function gaussianAxis(x: number, y: number, ended?: Finish): Filter {
  return Filter.from({
    gl: { vertex: ended?.vertex ?? defaultFilterVert, fragment: blur(ended ?? AS_IS) },
    resources: {
      ...ended?.resources,
      blurUniforms: {
        uAxis: { value: [x, y], type: 'vec2<f32>' },
        uCentre: { value: 1, type: 'f32' },
        uTaps: { value: new Float32Array(2 * MAX_PAIRS), type: 'vec2<f32>', size: MAX_PAIRS },
        uPairs: { value: 0, type: 'f32' },
      },
    },
  })
}

/** A Gaussian blur's two passes, across then down. */
type GaussianPasses = readonly [across: Filter, down: Filter]

/** The two passes, blurring nothing until `tuneGaussian`; `ended`, what the second ends with. */
export const gaussianPasses = (ended?: Finish): GaussianPasses => [
  gaussianAxis(1, 0),
  gaussianAxis(0, 1, ended),
]

/**
 * The taps of a deviation of `sigma` texels, `pairs` of them on each side: per pair, where it reads
 * between its two texels and their weight together; and the centre's weight — all of them summing
 * to one. A pair too far out to weigh anything reads its near texel, for nothing.
 */
function gaussianTaps(sigma: number, pairs: number): { centre: number; taps: Float32Array } {
  const weightAt = (texels: number): number => Math.exp(-0.5 * (texels / sigma) ** 2)
  const taps = new Float32Array(2 * MAX_PAIRS)
  let total = 1
  for (let pair = 0; pair < pairs; pair += 1) {
    const near = 2 * pair + 1
    const nearWeight = weightAt(near)
    const farWeight = weightAt(near + 1)
    const weight = nearWeight + farWeight
    taps[2 * pair] = weight === 0 ? near : (near * nearWeight + (near + 1) * farWeight) / weight
    taps[2 * pair + 1] = weight
    total += 2 * weight
  }
  for (let pair = 0; pair < pairs; pair += 1) taps[2 * pair + 1] = (taps[2 * pair + 1] ?? 0) / total
  return { centre: 1 / total, taps }
}

/**
 * How far a blur of a deviation of `sigma` reaches past a pixel, in the pixels it works in: three
 * deviations, which hold all but a hundredth of the weight, and the footprint of one texel — at
 * the resolution `tuneGaussian` runs it at — for the sampler's rounding.
 */
export const gaussianReach = (sigma: number): number => Math.ceil(3 * sigma + coarserOf(sigma))

/**
 * Sets `passes` to a deviation of `sigma`, in the pixels they work in, and answers how far they
 * then reach (`gaussianReach`). Past `FULL_SIGMA` they run at a resolution that brings the
 * deviation back to it — a picture blurred that wide has nothing finer to lose.
 */
export function tuneGaussian(passes: readonly Filter[], sigma: number): number {
  const coarser = coarserOf(sigma)
  const texels = sigma / coarser
  const pairs = Math.ceil(Math.ceil(3 * texels) / 2)
  const { centre, taps } = gaussianTaps(Math.max(texels, LEAST_SPREAD), pairs)
  for (const pass of passes) {
    pass.resolution = 1 / coarser
    const uniforms = pass.resources.blurUniforms?.uniforms
    if (!uniforms) continue
    uniforms.uCentre = centre
    uniforms.uTaps = taps
    uniforms.uPairs = pairs
  }
  return gaussianReach(sigma)
}
