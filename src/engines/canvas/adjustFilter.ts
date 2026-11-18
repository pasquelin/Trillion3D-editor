import { defaultFilterVert, Filter } from 'pixi.js'
import { adjustUniformsOf, type AdjustmentStack } from '@shared/domain/adjustments'
import { LUMA_WEIGHTS } from '@shared/domain/color'
import { FRAGMENT_PRELUDE } from './shaderPrelude'

/** Rec. 709's luma weights as GLSL: what every grading pass weighs a colour into one grey with. */
export const LUMA = /* glsl */ `const vec3 LUMA = vec3(${LUMA_WEIGHTS.join(', ')});`

/**
 * Colour grading as one filter pass. The GLSL is the one `engines/gpu/passes/adjust.ts` grades
 * skies and textures with; only the wrapper differs, because that one is a
 * `ShaderMaterial` and the canvas is Pixi.
 *
 * A description, never pixels: the values travel with the document, the GPU applies them on the
 * way to the screen, and no layer is ever rewritten — which is what makes an adjustment free to
 * change and free to undo.
 */
const FRAGMENT = /* glsl */ `${FRAGMENT_PRELUDE}
uniform float uExposure;
uniform float uContrast;
uniform float uSaturation;
uniform float uTemperature;
uniform float uTint;
uniform float uAmount;
// Middle grey: 0.5 in sRGB, which is what a layer's texture holds, or 0.18 in the linear light of a
// float picture, as the sky and texture pass grades. Pivoting at 0.18 on sRGB pixels brightens the
// whole picture instead of hardening it.
uniform float uPivot;

${LUMA}

void main(void) {
  vec4 source = texture(uTexture, vTextureCoord);
  // Straight alpha to grade on: the filter reads premultiplied pixels, and grading those
  // brightens the edges of a stroke more than its middle.
  vec3 color = source.a > 0.0 ? source.rgb / source.a : source.rgb;

  color *= uExposure;

  color.r *= 1.0 + uTemperature;
  color.b *= 1.0 - uTemperature;
  color.g *= 1.0 - uTint;

  color = (color - uPivot) * uContrast + uPivot;

  // After contrast, so desaturating a hardened image gives the greys that image really has.
  float luma = dot(color, LUMA);
  color = mix(vec3(luma), color, uSaturation);

  color = max(color, vec3(0.0));
  // Over the source by the adjustment's opacity, both premultiplied by the same alpha.
  finalColor = mix(source, vec4(color * source.a, source.a), uAmount);
}
`

/**
 * How much of a pass's graded colour is laid over what it grades — an adjustment's opacity — as the
 * uniform group every grading pass carries beside its own.
 */
export const amountUniforms = () => ({ uAmount: { value: 1, type: 'f32' } })

/** Writes a pass's amount, 0 to 1, only when it changes. */
export function mixAmountOf(filter: Filter): (amount: number) => void {
  let said = 1
  return amount => {
    const uniforms = filter.resources.amountUniforms?.uniforms
    if (!uniforms || amount === said) return
    said = amount
    uniforms.uAmount = amount
  }
}

type AdjustFilter = Filter & {
  /** Pushes a stack into the pass. Uniforms only: nothing is rebuilt, nothing is reallocated. */
  grade: (values: AdjustmentStack) => void
}

/** Middle grey in sRGB bytes, and in linear light (`createAdjustFilter`). */
const SRGB_PIVOT = 0.5
const LINEAR_PIVOT = 0.18

/**
 * The four dials as one pass, its contrast about the middle grey of what it grades: sRGB bytes, or
 * a float picture's linear light (`light`), where exposure is the multiplier of light it says.
 */
export function createAdjustFilter(light = false): AdjustFilter {
  const filter = Filter.from({
    // Pixi's own: it places the pass on the output frame, which is the half nobody should
    // rewrite. Only the fragment is ours.
    gl: { vertex: defaultFilterVert, fragment: FRAGMENT },
    resources: {
      adjustUniforms: {
        uExposure: { value: 1, type: 'f32' },
        uContrast: { value: 1, type: 'f32' },
        uSaturation: { value: 1, type: 'f32' },
        uTemperature: { value: 0, type: 'f32' },
        uTint: { value: 0, type: 'f32' },
        uPivot: { value: light ? LINEAR_PIVOT : SRGB_PIVOT, type: 'f32' },
      },
      amountUniforms: amountUniforms(),
    },
  })

  const grade = (values: AdjustmentStack): void => {
    const uniforms = filter.resources.adjustUniforms?.uniforms
    if (!uniforms) return

    // The same conversion the sky and texture pass applies — stops into a multiplier, a slider
    // swing into a channel push. Shared rather than repeated: two copies of a grading contract
    // drift.
    const graded = adjustUniformsOf(values)
    uniforms.uExposure = graded.exposure
    uniforms.uContrast = graded.contrast
    uniforms.uSaturation = graded.saturation
    uniforms.uTemperature = graded.temperature
    uniforms.uTint = graded.tint
  }

  return Object.assign(filter, { grade })
}
