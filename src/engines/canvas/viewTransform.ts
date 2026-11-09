import { defaultFilterVert, Filter } from 'pixi.js'
import { FRAGMENT_PRELUDE } from './shaderPrelude'
import type { ToneMap } from './viewport'

/** Each tone map as the pass reads it. */
const TONE_MAP_CODES: Record<ToneMap, number> = { clip: 0, reinhard: 1, aces: 2 }

/**
 * A float picture as the screen shows it: each colour taken out of its alpha, scaled by the view's
 * exposure, brought under 1 by its tone map, then encoded in sRGB as the screen expects, and its
 * alpha put back. The pixels stay linear and past 1 in their surfaces: this pass is laid on the
 * way to the screen alone, never on a save, a read or a pass of the picture's own.
 */
const VIEWING = /* glsl */ `${FRAGMENT_PRELUDE}
uniform float uScale;
uniform float uToneMap;

// Narkowicz's fit of the ACES film curve, the one most engines ship.
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 encoded(vec3 linear) {
  vec3 low = linear * 12.92;
  vec3 high = 1.055 * pow(linear, vec3(1.0 / 2.4)) - 0.055;
  return mix(low, high, step(vec3(0.0031308), linear));
}

void main(void) {
  vec4 pixel = texture(uTexture, vTextureCoord);
  vec3 colour = pixel.a > 0.0 ? pixel.rgb / pixel.a : vec3(0.0);
  colour = max(colour * uScale, vec3(0.0));
  if (uToneMap > 1.5) colour = aces(colour);
  else if (uToneMap > 0.5) colour = colour / (1.0 + colour);
  else colour = min(colour, vec3(1.0));
  finalColor = vec4(encoded(colour) * pixel.a, pixel.a);
}
`

export type ViewTransform = Filter & {
  /** The exposure in stops and the tone map: uniforms only, nothing rebuilt. */
  show: (exposure: number, toneMap: ToneMap) => void
}

/** The pass a float picture is shown through (`VIEWING`), at exposure 0, cut at white. */
export function viewTransform(): ViewTransform {
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment: VIEWING },
    resources: {
      viewUniforms: {
        uScale: { value: 1, type: 'f32' },
        uToneMap: { value: 0, type: 'f32' },
      },
    },
  })
  const show = (exposure: number, toneMap: ToneMap): void => {
    const uniforms = filter.resources.viewUniforms?.uniforms
    if (!uniforms) return
    uniforms.uScale = 2 ** exposure
    uniforms.uToneMap = TONE_MAP_CODES[toneMap]
  }
  return Object.assign(filter, { show })
}
