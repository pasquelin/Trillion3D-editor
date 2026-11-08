import { defaultFilterVert, Filter } from 'pixi.js'

/** Taps on each side of a pixel along one axis: spread over three deviations. */
const TAPS = 16

/**
 * One axis of a Gaussian blur, the editor's own rather than Pixi's `BlurFilter`: on a real GPU
 * Pixi's passes read past what they were given — the spare room of the pooled texture they draw
 * into, transparent or stale — which left boxes and a grain around a soft dab and ate a band of a
 * blurred dab's alpha along its right and bottom edges. Every tap here is clamped to the input
 * (`uInputClamp`): what lies past it repeats its edge. `uStride` pixels between taps, `uSpread`
 * the deviation in taps.
 */
const BLUR = /* glsl */ `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec2 uAxis;
uniform float uStride;
uniform float uSpread;

void main(void) {
  vec2 step = uAxis * uStride * uInputSize.zw;
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -${TAPS}; i <= ${TAPS}; i++) {
    float t = float(i) / uSpread;
    float weight = exp(-0.5 * t * t);
    vec2 at = clamp(vTextureCoord + step * float(i), uInputClamp.xy, uInputClamp.zw);
    sum += texture(uTexture, at) * weight;
    total += weight;
  }
  finalColor = sum / total;
}
`

function axis(x: number, y: number): Filter {
  return Filter.from({
    gl: { vertex: defaultFilterVert, fragment: BLUR },
    resources: {
      blurUniforms: {
        uAxis: { value: [x, y], type: 'vec2<f32>' },
        uStride: { value: 1, type: 'f32' },
        uSpread: { value: 0.01, type: 'f32' },
      },
    },
  })
}

/** A Gaussian blur's two passes, across then down, blurring nothing until `tuneGaussian`. */
export const gaussianPasses = (): Filter[] => [axis(1, 0), axis(0, 1)]

/**
 * Sets `passes` to a deviation of `sigma`, in the pixels they work in; answers how far they then
 * reach past a pixel — three deviations, which hold all but a hundredth of the weight, and one
 * more for the sampler's rounding.
 */
export function tuneGaussian(passes: readonly Filter[], sigma: number): number {
  const stride = Math.max(1, (3 * sigma) / TAPS)
  for (const pass of passes) {
    const uniforms = pass.resources.blurUniforms?.uniforms
    if (!uniforms) continue
    uniforms.uStride = stride
    // Never zero: too small a blur weighs each pixel's own value alone.
    uniforms.uSpread = Math.max(sigma / stride, 0.01)
  }
  return Math.ceil(3 * sigma) + 1
}
