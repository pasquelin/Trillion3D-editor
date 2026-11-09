import { hslgl } from 'pixi.js'
import { BLEND_MODES, type BlendMode } from '@shared/domain/canvasBlend'
import { FRAGMENT_PRELUDE } from './shaderPrelude'

/**
 * The fragments that draw layer styles (`stylePasses.ts`), as GLSL ES 3.00.
 *
 * Each starts with the canvas's own prelude (`FRAGMENT_PRELUDE`), `#version 300 es` first: without
 * it Pixi compiles a program as GLSL ES 1.00 (`GlProgram`), whose loops cannot run to a bound read
 * from a uniform and which has no `texelFetch`. Each pass is a mesh over its whole target
 * (`STYLE_VERTEX`), so the pixel a fragment writes is `written()`, and each reads what it needs with
 * `texelFetch`, a texel at a time from a texture bound by name, at its own size.
 *
 * The layer's pixels come in premultiplied, as the GPU holds them: a pass that works on colour
 * divides it out first.
 */

const HEAD = /* glsl */ `${FRAGMENT_PRELUDE}
precision highp int;
precision highp sampler2D;

uniform highp vec4 uInputSize;

// The target's pixel this fragment writes: the quad covers the target, whose size uInputSize is.
ivec2 written() {
  return ivec2(floor(vTextureCoord * uInputSize.xy));
}
`

/**
 * Every pass's vertex: the unit quad its mesh is scaled to the target by, placed as Pixi places a
 * mesh (its globals and its own transform), and where in the quad each fragment lies.
 */
export const STYLE_VERTEX = /* glsl */ `in vec2 aPosition;
out vec2 vTextureCoord;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main(void) {
  mat3 placed = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((placed * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vTextureCoord = aPosition;
}
`

/** The layer as the styles read it: its pixels, its mask cut in, with room drawn around them. */
const SOURCE = /* glsl */ `
uniform sampler2D uSource;
uniform vec2 uSourceSize;

bool inSource(ivec2 q) {
  ivec2 size = ivec2(uSourceSize);
  return q.x >= 0 && q.y >= 0 && q.x < size.x && q.y < size.y;
}

// Past the room drawn around it, the layer has nothing.
float alphaAt(ivec2 q) {
  return inSource(q) ? texelFetch(uSource, q, 0).a : 0.0;
}
`

/**
 * The nearest edge pixel of each pixel, from a jump flood: its coordinates plus one, in two bytes
 * each — zero is none. Bytes, not floats: an 8-bit target holds them exactly on every GPU.
 */
const SEEDS = /* glsl */ `
uniform sampler2D uSeeds;

ivec2 seedOf(vec4 kept) {
  ivec4 b = ivec4(floor(kept * 255.0 + 0.5));
  return ivec2(b.r * 256 + b.g, b.b * 256 + b.a) - 1;
}

vec4 stored(ivec2 seed) {
  ivec2 s = seed + 1;
  return vec4(float(s.x / 256), float(s.x % 256), float(s.y / 256), float(s.y % 256)) / 255.0;
}
`

/**
 * How far a pixel's centre stands from the layer's edge — where its alpha crosses one half —
 * outward positive. Next to the edge, an antialiased pixel's own alpha says it best; further, the
 * distance to the nearest edge pixel, less how far past its centre that pixel's coverage reaches.
 */
const DISTANCE = /* glsl */ `
uniform float uFar;

float signedDistance(ivec2 q, float a) {
  ivec2 seed = seedOf(texelFetch(uSeeds, q, 0));
  if (seed.x < 0) return a >= 0.5 ? -uFar : uFar;
  float d = length(vec2(seed - q));
  if (d <= 1.5 && a > 0.0 && a < 1.0) return 0.5 - a;
  float edge = texelFetch(uSource, seed, 0).a;
  return (a >= 0.5 ? -d : d) - (edge - 0.5);
}

// How much of a pixel lies within r of the edge: the region, antialiased over one pixel.
float within(float r, float s) {
  return clamp(r + 0.5 - s, 0.0, 1.0);
}
`

/** Marks the pixels the layer covers that touch one it does not: where the flood starts. */
const SEED_FRAGMENT = /* glsl */ `${HEAD}${SOURCE}${SEEDS}
void main(void) {
  ivec2 p = written();
  bool edge = false;
  if (alphaAt(p) >= 0.5) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        if (alphaAt(p + ivec2(x, y)) < 0.5) edge = true;
      }
    }
  }
  finalColor = stored(edge ? p : ivec2(-1));
}
`

/** One jump of the flood: of the edges its eight neighbours `uStep` away know, the nearest. */
const JUMP_FRAGMENT = /* glsl */ `${HEAD}${SOURCE}${SEEDS}
uniform float uStep;

void main(void) {
  ivec2 p = written();
  int jump = int(uStep);
  ivec2 best = ivec2(-1);
  float nearest = 1e20;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 q = p + ivec2(x, y) * jump;
      if (!inSource(q)) continue;
      ivec2 seed = seedOf(texelFetch(uSeeds, q, 0));
      if (seed.x < 0) continue;
      vec2 away = vec2(seed - p);
      float apart = dot(away, away);
      if (apart < nearest) {
        nearest = apart;
        best = seed;
      }
    }
  }
  finalColor = stored(best);
}
`

/**
 * What a shadow or a glow is cut from, before its blur: the layer's alpha, or what it leaves bare
 * for the inner effects, grown by `uDilate` pixels where the distances are known.
 */
const MATTE = /* glsl */ `${SOURCE}${SEEDS}${DISTANCE}
uniform float uDilate;
uniform float uInverse;
uniform float uSeeded;

float matteAt(ivec2 q) {
  float a = alphaAt(q);
  bool bare = uInverse > 0.5;
  if (uDilate > 0.0 && uSeeded > 0.5 && inSource(q)) {
    float s = signedDistance(q, a);
    a = bare ? min(a, within(-uDilate, s)) : max(a, within(uDilate, s));
  }
  return bare ? 1.0 - a : a;
}
`

/** The matte at full size, for a blur small enough to run there. */
const MATTE_FRAGMENT = /* glsl */ `${HEAD}${MATTE}
void main(void) {
  finalColor = vec4(matteAt(written()));
}
`

/** The matte at half size: each pixel the mean of the four it stands for. */
const MATTE_HALF_FRAGMENT = /* glsl */ `${HEAD}${MATTE}
void main(void) {
  ivec2 corner = written() * 2;
  ivec2 last = ivec2(uSourceSize) - 1;
  float sum = 0.0;
  for (int y = 0; y <= 1; y++) {
    for (int x = 0; x <= 1; x++) sum += matteAt(min(corner + ivec2(x, y), last));
  }
  finalColor = vec4(sum / 4.0);
}
`

/** A matte, or any one-channel level, halved again: each pixel the mean of its four. */
const HALF_FRAGMENT = /* glsl */ `${HEAD}
uniform sampler2D uLevel;
uniform vec2 uLevelSize;

void main(void) {
  ivec2 corner = written() * 2;
  ivec2 last = ivec2(uLevelSize) - 1;
  float sum = 0.0;
  for (int y = 0; y <= 1; y++) {
    for (int x = 0; x <= 1; x++) sum += texelFetch(uLevel, min(corner + ivec2(x, y), last), 0).r;
  }
  finalColor = vec4(sum / 4.0);
}
`

/**
 * One axis of a Gaussian over a level, its taps a pixel apart — never spread wider, which combs:
 * a wide blur runs on a smaller level (`blurPlan`). Each tap held to the level's edge.
 */
const BLUR_FRAGMENT = /* glsl */ `${HEAD}
uniform sampler2D uLevel;
uniform vec2 uLevelSize;
uniform vec2 uAxis;
uniform float uSigma;
uniform float uRadius;

void main(void) {
  ivec2 p = written();
  ivec2 last = ivec2(uLevelSize) - 1;
  ivec2 axis = ivec2(uAxis);
  int radius = int(uRadius);
  float sum = 0.0;
  float total = 0.0;
  for (int i = -radius; i <= radius; i++) {
    float t = float(i) / uSigma;
    float weight = exp(-0.5 * t * t);
    sum += texelFetch(uLevel, clamp(p + axis * i, ivec2(0), last), 0).r * weight;
    total += weight;
  }
  finalColor = vec4(sum / total);
}
`

/**
 * The index each blend mode is chosen by in the composite: its place in `BLEND_MODES`, so the
 * colour overlay offers exactly the layer's own list.
 */
export const blendIndex = (mode: BlendMode): number => BLEND_MODES.indexOf(mode)

/**
 * How a colour `cs` mixes with the colour under it `cb`, mode by mode, in `BLEND_MODES`' order:
 * the formulas the layer blend draws with (Pixi's advanced modes, its own luminosity and
 * saturation for the four of colour), Linear Light corrected — Pixi's burns on both halves.
 */
const BLENDS = /* glsl */ `
${hslgl}

float burn(float b, float s) {
  if (b >= 1.0) return 1.0;
  return s <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b) / s);
}

float dodge(float b, float s) {
  if (b <= 0.0) return 0.0;
  return s >= 1.0 ? 1.0 : min(1.0, b / (1.0 - s));
}

float hard(float b, float s) {
  return s < 0.5 ? 2.0 * b * s : 1.0 - 2.0 * (1.0 - b) * (1.0 - s);
}

float soft(float b, float s) {
  return s < 0.5 ? 2.0 * b * s + b * b * (1.0 - 2.0 * s) : sqrt(b) * (2.0 * s - 1.0) + 2.0 * b * (1.0 - s);
}

float vivid(float b, float s) {
  return s < 0.5 ? burn(b, 2.0 * s) : dodge(b, 2.0 * (s - 0.5));
}

float pin(float b, float s) {
  return s < 0.5 ? min(b, 2.0 * s) : max(b, 2.0 * (s - 0.5));
}

float divided(float b, float s) {
  return s > 0.0 ? min(b / s, 1.0) : 1.0;
}

vec3 blended(vec3 cb, vec3 cs, int mode) {
  switch (mode) {
    case 1: return min(cb, cs);
    case 2: return cb * cs;
    case 3: return vec3(burn(cb.r, cs.r), burn(cb.g, cs.g), burn(cb.b, cs.b));
    case 4: return max(cb + cs - 1.0, 0.0);
    case 5: return max(cb, cs);
    case 6: return cb + cs - cb * cs;
    case 7: return vec3(dodge(cb.r, cs.r), dodge(cb.g, cs.g), dodge(cb.b, cs.b));
    case 8: return min(cb + cs, 1.0);
    case 9: return vec3(hard(cs.r, cb.r), hard(cs.g, cb.g), hard(cs.b, cb.b));
    case 10: return vec3(soft(cb.r, cs.r), soft(cb.g, cs.g), soft(cb.b, cs.b));
    case 11: return vec3(hard(cb.r, cs.r), hard(cb.g, cs.g), hard(cb.b, cs.b));
    case 12: return vec3(vivid(cb.r, cs.r), vivid(cb.g, cs.g), vivid(cb.b, cs.b));
    case 13: return clamp(cb + 2.0 * cs - 1.0, 0.0, 1.0);
    case 14: return vec3(pin(cb.r, cs.r), pin(cb.g, cs.g), pin(cb.b, cs.b));
    case 15: return step(1.0, cb + cs);
    case 16: return abs(cb - cs);
    case 17: return cb + cs - 2.0 * cb * cs;
    case 18: return max(cb - cs, 0.0);
    case 19: return vec3(divided(cb.r, cs.r), divided(cb.g, cs.g), divided(cb.b, cs.b));
    case 20: return setLuminosity(setSaturation(cs, getSaturation(cb)), getLuminosity(cb));
    case 21: return setLuminosity(setSaturation(cb, getSaturation(cs)), getLuminosity(cb));
    case 22: return setLuminosity(cs, getLuminosity(cb));
    case 23: return setLuminosity(cb, getLuminosity(cs));
    default: return cs;
  }
}
`

/**
 * The layer with its styles, into a picture-sized target, in Photoshop's order: under the layer
 * the drop shadow, then the outer glow; over its pixels the colour overlay, the inner glow, the
 * inner shadow, then the stroke.
 *
 * Two regions, split by the layer's own alpha `a`, each composed relative to itself and then added:
 * within the layer, its pixels at the fill opacity and the inner effects; outside it, the outer
 * effects. A pixel half covered gets half of each, so an antialiased edge keeps its coverage —
 * laid one over the other, the stroke and the pixels would each claim the same half and leave a
 * pale ring between them. Fill fades the pixels alone, never an effect; the drop shadow and the
 * outer glow are not drawn under the layer, as Photoshop's « layer knocks out drop shadow » has it.
 */
const COMPOSITE_FRAGMENT = /* glsl */ `${HEAD}${SOURCE}${SEEDS}${DISTANCE}${BLENDS}
uniform vec2 uMargin;
uniform float uFill;
uniform float uSeeded;

uniform vec4 uDrop;
uniform vec2 uDropOffset;
uniform vec2 uDropScale;
uniform sampler2D uDropMatte;

uniform vec4 uOuterGlow;
uniform vec2 uOuterGlowScale;
uniform sampler2D uOuterGlowMatte;

uniform vec4 uInnerShadow;
uniform vec2 uInnerShadowOffset;
uniform vec2 uInnerShadowScale;
uniform sampler2D uInnerShadowMatte;

uniform vec4 uInnerGlow;
uniform float uInnerGlowCentre;
uniform vec2 uInnerGlowScale;
uniform sampler2D uInnerGlowMatte;

uniform vec4 uStroke;
uniform vec2 uStrokeBand;

uniform vec4 uOverlay;
uniform float uOverlayBlend;

// A matte at a point of the source, in its pixels: the level is sampled between its texels.
float matte(sampler2D level, vec2 scale, vec2 at) {
  return texture(level, at * scale).r;
}

// Premultiplied, relative to its region: colour laid over at coverage k.
vec4 over(vec4 under, vec3 colour, float k) {
  return vec4(colour * k, k) + under * (1.0 - k);
}

// The overlay: blended with the layer's colour where the layer shows, itself where it does not.
vec4 overlaid(vec4 under, vec3 colour, float k, int mode) {
  vec3 back = under.a > 0.0 ? under.rgb / under.a : vec3(0.0);
  vec3 mixed = (1.0 - under.a) * colour + under.a * blended(back, colour, mode);
  return over(under, mixed, k);
}

void main(void) {
  ivec2 q = written() + ivec2(uMargin);
  vec4 source = texelFetch(uSource, q, 0);
  float a = source.a;
  vec3 colour = a > 0.0 ? source.rgb / a : vec3(0.0);
  vec2 centre = vec2(q) + 0.5;
  float s = uSeeded > 0.5 ? signedDistance(q, a) : uFar;

  vec4 inner = vec4(colour * uFill, uFill);
  if (uOverlay.a > 0.0) inner = overlaid(inner, uOverlay.rgb, uOverlay.a, int(uOverlayBlend + 0.5));
  if (uInnerGlow.a > 0.0) {
    float glow = matte(uInnerGlowMatte, uInnerGlowScale, centre);
    if (uInnerGlowCentre > 0.5) glow = 1.0 - glow;
    inner = over(inner, uInnerGlow.rgb, glow * uInnerGlow.a);
  }
  if (uInnerShadow.a > 0.0) {
    float shade = matte(uInnerShadowMatte, uInnerShadowScale, centre - uInnerShadowOffset);
    inner = over(inner, uInnerShadow.rgb, shade * uInnerShadow.a);
  }
  if (uStroke.a > 0.0 && uStrokeBand.y > 0.0 && a > 0.0) {
    float deep = min(within(-uStrokeBand.y, s), a);
    inner = over(inner, uStroke.rgb, clamp((a - deep) / a, 0.0, 1.0) * uStroke.a);
  }

  vec4 outer = vec4(0.0);
  if (uDrop.a > 0.0) {
    outer = over(outer, uDrop.rgb, matte(uDropMatte, uDropScale, centre - uDropOffset) * uDrop.a);
  }
  if (uOuterGlow.a > 0.0) {
    outer = over(outer, uOuterGlow.rgb, matte(uOuterGlowMatte, uOuterGlowScale, centre) * uOuterGlow.a);
  }
  if (uStroke.a > 0.0 && uStrokeBand.x > 0.0 && a < 1.0) {
    float grown = max(within(uStrokeBand.x, s), a);
    outer = over(outer, uStroke.rgb, clamp((grown - a) / (1.0 - a), 0.0, 1.0) * uStroke.a);
  }

  finalColor = inner * a + outer * (1.0 - a);
}
`

/** Every fragment of the styles, by the pass that draws it — what `stylePasses.ts` builds. */
export const STYLE_FRAGMENTS = {
  seed: SEED_FRAGMENT,
  jump: JUMP_FRAGMENT,
  matte: MATTE_FRAGMENT,
  matteHalf: MATTE_HALF_FRAGMENT,
  half: HALF_FRAGMENT,
  blur: BLUR_FRAGMENT,
  composite: COMPOSITE_FRAGMENT,
}

export type StylePassName = keyof typeof STYLE_FRAGMENTS

/** Every pass, in the order a layer's styles are drawn through them: what is probed first. */
export const STYLE_PASSES: readonly StylePassName[] = [
  'seed',
  'jump',
  'matte',
  'matteHalf',
  'half',
  'blur',
  'composite',
]
