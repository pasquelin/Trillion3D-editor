import { BlendModeFilter, ExtensionType, extensions, hslgl, hslgpu } from 'pixi.js'

/**
 * The hue blend, which Pixi ships no filter for (8.20 comments it out of its own union): the hue
 * of the layer over the saturation and luminosity of what is under it — the separable modes'
 * sibling, written on the very helpers `SaturationBlend` uses.
 */
export class HueBlend extends BlendModeFilter {
  constructor() {
    super({
      gl: {
        functions: `
          ${hslgl}

          vec3 blendHue(vec3 base, vec3 blend, float opacity)
          {
            vec3 hued = setLuminosity(setSaturation(blend, getSaturation(base)), getLuminosity(base));
            return (hued * opacity + base * (1.0 - opacity));
          }
        `,
        main: `
          finalColor = vec4(blendHue(back.rgb, front.rgb, front.a), blendedAlpha) * uBlend;
        `,
      },
      gpu: {
        functions: `
          ${hslgpu}

          fn blendHue(base: vec3<f32>, blend: vec3<f32>, opacity: f32) -> vec3<f32>
          {
            let hued = setLuminosity(setSaturation(blend, getSaturation(base)), getLuminosity(base));
            return (hued * opacity + base * (1.0 - opacity));
          }
        `,
        main: `
          out = vec4<f32>(blendHue(back.rgb, front.rgb, front.a), blendedAlpha) * blendUniforms.uBlend;
        `,
      },
    })
  }

  static extension = { name: 'hue', type: ExtensionType.BlendMode }
}

extensions.add(HueBlend)
