import { BlurFilter, defaultFilterVert, Filter } from 'pixi.js'
import { clamp } from '@shared/numeric'
import type { RetouchEffect } from './retouch'

/**
 * How far the blur spreads at full strength, as a fraction of the brush's radius: a wide brush
 * blurs wide, and the blur never reaches past the disc that lays it.
 */
const BLUR_REACH = 0.5

/** The unsharp mask's gain at full strength: three times the detail the 3×3 average misses. */
const SHARPEN_GAIN = 3

/** The blur's strength for a brush of `size` (document pixels), in document pixels. */
const blurReach = (size: number, strength: number): number =>
  (size / 2) * BLUR_REACH * clamp(strength, 0, 1)

/** How much of a pixel's difference from its neighbours the sharpen pass adds back. */
const sharpenAmount = (strength: number): number => SHARPEN_GAIN * clamp(strength, 0, 1)

/**
 * A 3×3 unsharp mask — Pixi has no sharpen pass: each pixel pushed away from the average of its
 * neighbourhood by `uAmount`. Straight colour to work on, the pass reading premultiplied pixels;
 * the neighbours averaged by their coverage, so a transparent one does not darken an edge. The
 * alpha is the pixel's own: sharpening crispens colour, never coverage.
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
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 at = vTextureCoord + vec2(float(x), float(y)) * uInputSize.zw;
      around += texture(uTexture, clamp(at, uInputClamp.xy, uInputClamp.zw));
    }
  }
  if (centre.a <= 0.0 || around.a <= 0.0) {
    finalColor = centre;
    return;
  }
  vec3 color = centre.rgb / centre.a;
  vec3 average = around.rgb / around.a;
  color = clamp(color + (color - average) * uAmount, 0.0, 1.0);
  finalColor = vec4(color * centre.a, centre.a);
}
`

/**
 * The pass a blur or sharpen stroke draws its copy through, and `tune`, which sets it for a brush
 * of `size` (document pixels) drawn at `scale` surface pixels to one: it answers how far the pass
 * reads past a pixel, in SURFACE pixels — the margin the copy is cut with around a dab.
 */
export type Retouch = { filter: Filter; tune: (size: number, scale: number) => number }

/** One per stroke, its strength fixed at the press: the copy it reads is fixed there too. */
export function createRetouch(effect: RetouchEffect, strength: number): Retouch {
  if (effect === 'blur') {
    const filter = new BlurFilter({ strength: 0 })
    // The copy is cut a margin wider than the blur reaches: past that margin is either more
    // picture, which the cut keeps, or the surface's own edge, which repeats rather than fades
    // to nothing — a blur along a picture's border must not eat into it.
    filter.repeatEdgePixels = true
    return {
      filter,
      tune: (size, scale) => {
        filter.strength = blurReach(size, strength) * scale
        // Pixi's own bound on how far its kernel reaches: twice the strength.
        return Math.ceil(filter.strength * 2) + 1
      },
    }
  }
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment: SHARPEN },
    resources: { sharpenUniforms: { uAmount: { value: sharpenAmount(strength), type: 'f32' } } },
  })
  // The kernel reads one pixel around; one more for the sampler's rounding.
  return { filter, tune: () => 2 }
}
