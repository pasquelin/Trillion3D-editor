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
