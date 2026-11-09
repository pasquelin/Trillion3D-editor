import type { Renderer } from 'pixi.js'
import { FILTER_PASSES } from './filterPasses'
import { f32, MeshPasses, vec2, vec4, type MeshPass } from './meshPasses'
import { STYLE_FRAGMENTS } from './styleShaders'

/** The layer's source: its size, and a distance past every reach, for « no edge found ». */
const SOURCE_UNIFORMS = { uSourceSize: vec2(), uFar: f32(1e5) }

/** A matte's cut, at full size or at half: the same numbers. */
const CUT_UNIFORMS = { ...SOURCE_UNIFORMS, uDilate: f32(), uInverse: f32(), uSeeded: f32() }

/** What a cut reads: the layer's source, and the nearest edge of each pixel, once flooded. */
const CUT = ['uSource', 'uSeeds']

/**
 * Every pass a layer's styles are drawn through, in the order they are: the flood that finds the
 * edge, the mattes cut, halved and blurred — through the Filter menu's own `half` and `gauss`,
 * planned as its Gaussian is (`halvingBlur`, through `blurPlan`) — and the composite. Every texture
 * a pass reads is bound at every run, to the white texture when the run names none.
 */
export const STYLE_PASSES = {
  seed: { fragment: STYLE_FRAGMENTS.seed, uniforms: SOURCE_UNIFORMS, textures: ['uSource'] },
  jump: {
    fragment: STYLE_FRAGMENTS.jump,
    uniforms: { ...SOURCE_UNIFORMS, uStep: f32(1) },
    textures: CUT,
  },
  matte: { fragment: STYLE_FRAGMENTS.matte, uniforms: CUT_UNIFORMS, textures: CUT },
  matteHalf: { fragment: STYLE_FRAGMENTS.matteHalf, uniforms: CUT_UNIFORMS, textures: CUT },
  half: FILTER_PASSES.half,
  gauss: FILTER_PASSES.gauss,
  composite: {
    fragment: STYLE_FRAGMENTS.composite,
    uniforms: {
      ...SOURCE_UNIFORMS,
      uMargin: vec2(),
      uFill: f32(1),
      uSeeded: f32(),
      uDrop: vec4(),
      uDropOffset: vec2(),
      uDropScale: vec2(),
      uOuterGlow: vec4(),
      uOuterGlowScale: vec2(),
      uInnerShadow: vec4(),
      uInnerShadowOffset: vec2(),
      uInnerShadowScale: vec2(),
      uInnerGlow: vec4(),
      uInnerGlowCentre: f32(),
      uInnerGlowScale: vec2(),
      uStroke: vec4(),
      uStrokeBand: vec2(),
      uOverlay: vec4(),
      uOverlayBlend: f32(),
    },
    textures: [...CUT, 'uDropMatte', 'uOuterGlowMatte', 'uInnerShadowMatte', 'uInnerGlowMatte'],
  },
} satisfies Record<string, MeshPass>

export type StylePassName = keyof typeof STYLE_PASSES

/**
 * How much the spare textures kept between two drawings weigh at most, the oldest first to go:
 * a drawing's working set of a 4096² layer in bytes — its two textures at full size and the
 * levels of its blur —, never a gigabyte across a session's styled layers.
 */
const SPARE_BYTES = 192 * 2 ** 20

/** The style passes of one renderer (`MeshPasses`), keeping some spare textures between drawings. */
export const stylePasses = (renderer: Renderer): MeshPasses<StylePassName> =>
  new MeshPasses(renderer, STYLE_PASSES, SPARE_BYTES)
