import { type BLEND_MODES, defaultFilterVert, Filter } from 'pixi.js'
import { FRAGMENT_PRELUDE } from './shaderPrelude'

/**
 * A float picture's ink in floats, where Pixi carries a colour in a byte a channel: its tints and
 * fills pack it so, and a dark colour of linear light — a sRGB 10 is a linear 0.003, a byte's 0.8 —
 * banded a gradient of the dark on a surface of 16 or 32 bits. What lays the ink is drawn in greys
 * instead — white a flat ink's coverage, a gradient's ramp from white to black — and this pass lays
 * the light: white as `uFrom`, black as `uTo`, between them their mix, at the alpha laid.
 */
const INKING = /* glsl */ `${FRAGMENT_PRELUDE}
uniform vec3 uFrom;
uniform vec3 uTo;

void main(void) {
  vec4 laid = texture(uTexture, vTextureCoord);
  float along = laid.a > 0.0 ? 1.0 - laid.r / laid.a : 0.0;
  finalColor = vec4(mix(uFrom, uTo, along) * laid.a, laid.a);
}
`

/**
 * The pass laying `from` — and `to` for a ramp — in linear light, straight, onto what it is hung
 * over, in `blend`: the blend what it is hung on would have laid in, which a pass lays its result in
 * (the node itself is drawn into the pass, in its own).
 */
export function inkPass(
  from: readonly number[],
  blend: BLEND_MODES,
  to: readonly number[] = from,
): Filter {
  return Filter.from({
    gl: { vertex: defaultFilterVert, fragment: INKING },
    resources: {
      inkUniforms: {
        uFrom: { value: [...from], type: 'vec3<f32>' },
        uTo: { value: [...to], type: 'vec3<f32>' },
      },
    },
    blendMode: blend,
  })
}

/** What a caption or a shape lays its ink in, each part its own pass: a fill, a stroke. */
export type InkPart = 'fill' | 'stroke'

/**
 * `pass` (`inkPass`) aimed at a flat ink's light: kept for what is drawn again and again, its
 * uniforms written in place — a caption is drawn again at every keystroke.
 */
export function aimInk(pass: Filter, light: readonly number[]): void {
  const uniforms = pass.resources.inkUniforms?.uniforms
  if (!uniforms) return
  for (const name of ['uFrom', 'uTo']) {
    const held: unknown = uniforms[name]
    if (!Array.isArray(held)) uniforms[name] = [...light]
    else for (const [at, value] of light.entries()) held[at] = value
  }
}

/**
 * Bytes in sRGB — a picture placed, a layer's PNG — laid on a float picture's light: each colour
 * taken out of its alpha, decoded to linear light as the view encodes it back (`viewTransform`),
 * and its alpha put back. A swatch's bytes then show as the swatch at an exposure of 0, never
 * washed out.
 */
export const LINEARIZING = /* glsl */ `${FRAGMENT_PRELUDE}
void main(void) {
  vec4 pixel = texture(uTexture, vTextureCoord);
  vec3 colour = pixel.a > 0.0 ? pixel.rgb / pixel.a : vec3(0.0);
  vec3 low = colour / 12.92;
  vec3 high = pow((colour + 0.055) / 1.055, vec3(2.4));
  finalColor = vec4(mix(low, high, step(vec3(0.04045), colour)) * pixel.a, pixel.a);
}
`

/** The pass that lays bytes in sRGB as linear light (`LINEARIZING`). */
export const linearPass = (): Filter =>
  Filter.from({ gl: { vertex: defaultFilterVert, fragment: LINEARIZING }, resources: {} })
