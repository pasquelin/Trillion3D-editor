import { BufferImageSource, defaultFilterVert, Filter, Texture } from 'pixi.js'
import { amountUniforms, createAdjustFilter, LUMA, mixAmountOf } from './adjustFilter'
import {
  dialStack,
  isDialKind,
  isToneKind,
  KIND_PASS,
  KIND_SETTINGS,
  MIXER_HUES,
  neutralParams,
  toneTable,
  type AdjustmentParams,
  type DialKind,
  type ToneKind,
} from './adjustmentParams'
import type { AdjustmentKind } from './canvasState'
import { FRAGMENT_PRELUDE } from './shaderPrelude'

/**
 * The GPU pass of each grading — an adjustment of a layer, or an adjustment layer of the old kind:
 * ADS's grading for its four dials, and the editor's own for the rest — a tone table looked up per
 * channel (brightness and contrast, levels, curves, invert, threshold, posterize),
 * hue/saturation/lightness, and black & white. Each reads its settings when they change, never on
 * every frame of a drag, and lays its result over what it grades by `mixAmount`, 0 to 1.
 */
export type LayerGrading = Filter & {
  gradeLayer: (graded: { params: AdjustmentParams }) => void
  mixAmount: (amount: number) => void
}

/**
 * Straight alpha in, straight alpha out: the pass reads premultiplied pixels. `mixed` lays the
 * graded colour over the source by the adjustment's opacity, both premultiplied by the same alpha.
 */
const STRAIGHT = /* glsl */ `${FRAGMENT_PRELUDE}
${LUMA}
uniform float uAmount;

vec4 straight() {
  vec4 source = texture(uTexture, vTextureCoord);
  return vec4(source.a > 0.0 ? source.rgb / source.a : source.rgb, source.a);
}

vec4 mixed(vec3 color, float alpha) {
  return mix(texture(uTexture, vTextureCoord), vec4(color * alpha, alpha), uAmount);
}
`

const TONES = /* glsl */ `${STRAIGHT}
uniform sampler2D uTones;
uniform float uLuma;

// The table's middles, so a tone lands on its own entry rather than between two.
float looked(float tone, int channel) {
  vec4 entry = texture(uTones, vec2(clamp(tone, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0, 0.5));
  return channel == 0 ? entry.r : channel == 1 ? entry.g : entry.b;
}

void main(void) {
  vec4 source = straight();
  vec3 color = source.rgb;
  // The threshold reads the grey of a colour, never its channels apart.
  if (uLuma > 0.5) color = vec3(dot(color, LUMA));
  color = vec3(looked(color.r, 0), looked(color.g, 1), looked(color.b, 2));
  finalColor = mixed(color, source.a);
}
`

const HSL = /* glsl */ `${STRAIGHT}
uniform float uHue;
uniform float uSaturation;
uniform float uLightness;
uniform float uColorize;

vec3 hslOf(vec3 c) {
  float high = max(c.r, max(c.g, c.b));
  float low = min(c.r, min(c.g, c.b));
  float l = (high + low) / 2.0;
  if (high == low) return vec3(0.0, 0.0, l);
  float d = high - low;
  float s = l > 0.5 ? d / (2.0 - high - low) : d / (high + low);
  float h = high == c.r ? (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0)
    : high == c.g ? (c.b - c.r) / d + 2.0
    : (c.r - c.g) / d + 4.0;
  return vec3(h / 6.0, s, l);
}

float channelOf(float p, float q, float t) {
  t = fract(t);
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}

vec3 rgbOf(vec3 hsl) {
  if (hsl.y == 0.0) return vec3(hsl.z);
  float q = hsl.z < 0.5 ? hsl.z * (1.0 + hsl.y) : hsl.z + hsl.y - hsl.z * hsl.y;
  float p = 2.0 * hsl.z - q;
  return vec3(channelOf(p, q, hsl.x + 1.0 / 3.0), channelOf(p, q, hsl.x), channelOf(p, q, hsl.x - 1.0 / 3.0));
}

void main(void) {
  vec4 source = straight();
  vec3 hsl = hslOf(clamp(source.rgb, 0.0, 1.0));
  if (uColorize > 0.5) {
    hsl.x = fract(uHue);
    hsl.y = clamp((uSaturation + 1.0) / 2.0, 0.0, 1.0);
  } else {
    hsl.x = fract(hsl.x + uHue);
    hsl.y = clamp(hsl.y * (1.0 + uSaturation), 0.0, 1.0);
  }
  vec3 color = rgbOf(hsl);
  color = uLightness >= 0.0 ? mix(color, vec3(1.0), uLightness) : mix(color, vec3(0.0), -uLightness);
  finalColor = mixed(color, source.a);
}
`

/** The uniform each hue of the black & white mix is handed in, as a fraction: `uReds`… */
const mixerUniform = (hue: (typeof MIXER_HUES)[number]): string =>
  `u${hue.charAt(0).toUpperCase()}${hue.slice(1)}`

const MIXER = /* glsl */ `${STRAIGHT}
${MIXER_HUES.map(hue => `uniform float ${mixerUniform(hue)};`).join('\n')}

void main(void) {
  vec4 source = straight();
  vec3 c = clamp(source.rgb, 0.0, 1.0);
  float high = max(c.r, max(c.g, c.b));
  float low = min(c.r, min(c.g, c.b));
  float middle = c.r + c.g + c.b - high - low;
  // The grey of a colour: its least channel, then how far the next lifts it, weighed by the
  // secondary hue the two make, then how far the most lifts it, weighed by its primary hue.
  float primary = high == c.r ? uReds : high == c.g ? uGreens : uBlues;
  float secondary = low == c.b ? uYellows : low == c.r ? uCyans : uMagentas;
  float grey = clamp(low + (middle - low) * secondary + (high - middle) * primary, 0.0, 1.0);
  finalColor = mixed(vec3(grey), source.a);
}
`

/**
 * A pass that writes its uniforms only when the settings its kind reads changed: the same object
 * is the same settings, and a layer dragged hands its grading back untouched.
 */
function graded(
  filter: Filter,
  kind: AdjustmentKind,
  write: (params: AdjustmentParams) => void,
): LayerGrading {
  let seen: AdjustmentParams | null = null
  let said = ''
  return Object.assign(filter, {
    gradeLayer: ({ params }: { params: AdjustmentParams }) => {
      if (params === seen) return
      seen = params
      const now = JSON.stringify(KIND_SETTINGS[kind].map(key => params[key]))
      if (now === said) return
      said = now
      write(params)
    },
    mixAmount: mixAmountOf(filter),
  })
}

function toneGrading(kind: ToneKind): LayerGrading {
  const source = new BufferImageSource({
    resource: new Uint8Array(256 * 4),
    width: 256,
    height: 1,
    format: 'rgba8unorm',
  })
  source.style.scaleMode = 'linear'
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment: TONES },
    resources: {
      uTones: source,
      toneUniforms: { uLuma: { value: kind === 'threshold' ? 1 : 0, type: 'f32' } },
      amountUniforms: amountUniforms(),
    },
  })
  // A filter's `destroy` leaves the sources handed to it, and nothing ever collects this one. It
  // tells of it before letting go of its bind groups: the table is unbound first, or Pixi warns of
  // a texture destroyed while still bound to a shader.
  filter.once('destroy', () => {
    filter.resources.uTones = Texture.WHITE.source
    source.destroy()
  })
  return graded(filter, kind, params => {
    source.resource = toneTable(kind, params)
    source.update()
  })
}

function hslGrading(): LayerGrading {
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment: HSL },
    resources: {
      hslUniforms: {
        uHue: { value: 0, type: 'f32' },
        uSaturation: { value: 0, type: 'f32' },
        uLightness: { value: 0, type: 'f32' },
        uColorize: { value: 0, type: 'f32' },
      },
      amountUniforms: amountUniforms(),
    },
  })
  return graded(filter, 'hueSaturation', ({ hue, saturation, lightness, colorize }) => {
    const uniforms = filter.resources.hslUniforms?.uniforms
    if (!uniforms) return
    uniforms.uHue = hue / 360
    uniforms.uSaturation = saturation / 100
    uniforms.uLightness = lightness / 100
    uniforms.uColorize = colorize ? 1 : 0
  })
}

function mixerGrading(): LayerGrading {
  const neutral = neutralParams().mixer
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment: MIXER },
    resources: {
      mixerUniforms: Object.fromEntries(
        MIXER_HUES.map(hue => [mixerUniform(hue), { value: neutral[hue] / 100, type: 'f32' }]),
      ),
      amountUniforms: amountUniforms(),
    },
  })
  return graded(filter, 'blackWhite', ({ mixer }) => {
    const uniforms = filter.resources.mixerUniforms?.uniforms
    if (!uniforms) return
    for (const hue of MIXER_HUES) uniforms[mixerUniform(hue)] = mixer[hue] / 100
  })
}

function dialGrading(kind: DialKind, light: boolean): LayerGrading {
  const filter = createAdjustFilter(light)
  return graded(filter, kind, params => filter.grade(dialStack(kind, params)))
}

/**
 * The pass a grading of `kind` is drawn with: its family's (`KIND_PASS`). The two families whose
 * pass reads the kind narrow it first; the switch over the rest is total, so a family added to the
 * table and not here fails to compile rather than drawing as something else. `light` for a float
 * picture's pixels: the dials pivot their contrast on its middle grey (`createAdjustFilter`).
 */
export function gradingFor(kind: AdjustmentKind, light = false): LayerGrading {
  if (isDialKind(kind)) return dialGrading(kind, light)
  if (isToneKind(kind)) return toneGrading(kind)
  switch (KIND_PASS[kind]) {
    case 'hsl':
      return hslGrading()
    case 'mixer':
      return mixerGrading()
  }
}
