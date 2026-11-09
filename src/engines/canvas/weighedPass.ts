import { type Filter, Texture } from 'pixi.js'
import type { Point } from '../core/geometry'
import type { Finish } from './gaussian'

/**
 * The last pass of a dab that reworks what it covers in place — the blur's, the sharpen's, the
 * healing brushes' — weighed by the dab's tip: where each pixel lies in the tip and in what the dab
 * read, the weight `k`, and the pixel laid in place of the one there, `mix(old, reworked, k)`. A
 * pass that reads around the pixel finds it in the surface's pixels (`here`), and what the dab read
 * through `uOld` and `uOldFrame`.
 */

/**
 * A frame uniform: the corner, in the surface's pixels, that `texture`'s texel (0, 0) stands for,
 * and one over each of its sides.
 */
export const frameOf = (texture: Texture, corner: Point): number[] => [
  corner.x,
  corner.y,
  1 / texture.width,
  1 / texture.height,
]

/** The uniforms of `filter`'s group `group`, to write into. */
export const uniformsOf = (filter: Filter, group: string) => filter.resources[group]?.uniforms

/**
 * Where the pixel a pass writes lies, at its centre, in the texture it draws into (`here`): Pixi
 * lays the pass's quad over its output frame, from that frame's corner there, and its input from
 * the same corner. Worked out by the fragment rather than by a vertex shader of the pass's own:
 * Pixi's serves every pass.
 */
export const HERE = /* glsl */ `
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
vec2 here() { return vTextureCoord * uInputSize.xy + uOutputFrame.xy; }
`

/**
 * Where the last pass's pixel lies in a texture framed on the surface it draws into (`framed`, a
 * frame uniform: `frameOf`) — the tip's or the dab's read.
 */
const FRAMED = /* glsl */ `${HERE}
vec2 framed(vec4 frame) { return (here() - frame.xy) * frame.zw; }
`

/**
 * What the last pass ends with: the tip under the pixel, times the strength — `k`, answered before
 * any tap is read — and the pixel it lays, in place of the one there (`REPLACING`): the old one
 * and the reworked one mixed by `k`, colour and alpha alike — a blur over a cut-out's edge softens
 * the edge itself, as Photoshop's does — and the old one as it was where `k` is nought. With
 * `uStraight`, locked transparency: the reworked straight colour at the old pixel's own alpha,
 * mixed by `k`, the alpha kept — the colour never goes through a low alpha on its way, which on
 * 8 bits would lose it. One rounding to 8 bits, the pass's own. `old()` is said by each pass: where
 * it finds what it replaces.
 */
const WEIGHED_HEADER = /* glsl */ `
uniform sampler2D uTip;
uniform vec4 uTipFrame;
uniform float uWeight;
uniform float uStraight;

float tipWeight() {
  vec2 at = framed(uTipFrame);
  vec2 inside = step(vec2(0.0), at) * step(at, vec2(1.0));
  return texture(uTip, at).a * uWeight * inside.x * inside.y;
}

vec4 weighed(vec4 reworked, float k) {
  vec4 was = old();
  if (uStraight < 0.5) return mix(was, reworked, k);
  if (reworked.a <= 0.0) return was;
  return vec4(mix(was.rgb, reworked.rgb / reworked.a * was.a, k), was.a);
}
`

/**
 * Where a last pass that does not read the old pixel as its input finds it: in the read the dab was
 * handed — the blur's, whose input the pass before it has already blurred, and the healing
 * brushes', which read around the pixel there.
 */
const OLD_IN_THE_READ = /* glsl */ `
uniform sampler2D uOld;
uniform vec4 uOldFrame;
vec4 old() { return texture(uOld, framed(uOldFrame)); }
`

/** Where the sharpen finds it: its own input, which is what the dab read, unchanged. */
const OLD_IN_THE_INPUT = /* glsl */ `
vec4 old() { return texture(uTexture, vTextureCoord); }
`

/**
 * The weight's uniforms, as a `Finish` and a `Filter.from` take them — `straight` for a stroke on
 * locked transparency, fixed for the stroke — where the pass finds the old pixel (`readsOld`: in
 * the dab's read, else in its own input), and the tip and the read it samples: any to start with,
 * since `weigh` names the ones each dab lays with.
 */
export const weighing = (straight: boolean, readsOld: boolean): Finish => ({
  header: `${FRAMED}${readsOld ? OLD_IN_THE_READ : OLD_IN_THE_INPUT}${WEIGHED_HEADER}`,
  weight: 'tipWeight',
  finish: 'weighed',
  resources: {
    weighUniforms: {
      uTipFrame: { value: [0, 0, 1, 1], type: 'vec4<f32>' },
      uOldFrame: { value: [0, 0, 1, 1], type: 'vec4<f32>' },
      uWeight: { value: 0, type: 'f32' },
      uStraight: { value: straight ? 1 : 0, type: 'f32' },
    },
    uTip: Texture.WHITE.source,
    ...(readsOld ? { uOld: Texture.WHITE.source } : {}),
  },
})

/**
 * Where one dab weighs what it reworked: its tip, its corner on the surface, its strength — and,
 * for a pass that reads the old pixel in the dab's read (the blur's, the healing brushes'), that
 * read: the texture it lies in and its corner on the surface; none for the sharpen, whose input it
 * is.
 */
export type Weight = {
  tip: Texture
  corner: Point
  strength: number
  read: { texture: Texture; x: number; y: number } | null
}

/** Aims `last` — the pass that ends with `weighed` — at a dab. */
export function weigh(last: Filter, { tip, corner, strength, read }: Weight): void {
  last.resources.uTip = tip.source
  if (read) last.resources.uOld = read.texture.source
  const uniforms = uniformsOf(last, 'weighUniforms')
  if (!uniforms) return
  uniforms.uTipFrame = frameOf(tip, corner)
  if (read) uniforms.uOldFrame = frameOf(read.texture, read)
  uniforms.uWeight = strength
}
