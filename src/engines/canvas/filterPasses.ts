import {
  defaultFilterVert,
  Filter,
  type GlProgram,
  Graphics,
  RenderTexture,
  type Renderer,
  Texture,
} from 'pixi.js'
import { sameSize, type Size } from '../core/geometry'
import { LUMA } from './adjustFilter'
import { FRAGMENT_PRELUDE } from './shaderPrelude'
import {
  CLOUD_OCTAVES,
  MAX_TAPS,
  MEDIAN_LINE,
  MEDIAN_SQUARE,
  MOSAIC_MOST,
  SIGMA_LIMIT,
  SOURCE,
  type FilterPlan,
  type PassName,
  type PassStep,
} from './filterPlan'
import { formatOf, textureIn, type SurfaceFormat } from './surfaceFormat'

/**
 * The shaders of the Filter menu and what runs a plan of them (`filterPlan.ts`). Each pass draws a
 * quad over the texture it writes and reads its sources itself, by their own pixels: one pass may
 * halve a picture, the next read it back at its size, and none relies on the pooled texture Pixi
 * hands a filter, whose spare room past the picture is transparent or stale.
 *
 * Every read is held at the source's edge — repeated — or wrapped round it, for a pass that tiles.
 * The pixels are premultiplied: a pass that works on colour rather than on light (a sharpen, a
 * noise, an emboss) takes the straight colour first and premultiplies its result again.
 */

/** The most levels the median sorts: its whole square, or its longest line. */
const MEDIAN_MOST = Math.max((2 * MEDIAN_SQUARE + 1) ** 2, 2 * MEDIAN_LINE + 1)

/**
 * What every pass shares, after the canvas's own prelude (`FRAGMENT_PRELUDE`): GLSL ES 3.00 from the
 * first line — without it Pixi compiles a fragment as ES 1.00: no `texelFetch`, no unsigned or
 * integer arithmetic — at full precision, as a 4096-pixel texture needs to address a pixel.
 */
const PRELUDE = /* glsl */ `${FRAGMENT_PRELUDE}
uniform highp vec4 uInputSize;
uniform highp sampler2D uSource;
uniform vec2 uSourceSize;
uniform float uWrap;

${LUMA}

// The pixel this pass writes, at its centre, in the texture it draws into.
vec2 here() {
  return vTextureCoord * uInputSize.xy;
}

// at brought round into 0 to size: GLSL leaves the % of a negative number undefined.
ivec2 wrapped(ivec2 at, ivec2 size) {
  return at - size * ivec2(floor(vec2(at) / vec2(size)));
}

// One texel of the source, its edge repeated past it, or wrapped round to the other side.
vec4 texel(ivec2 at) {
  ivec2 size = ivec2(uSourceSize);
  ivec2 kept = uWrap > 0.5 ? wrapped(at, size) : clamp(at, ivec2(0), size - 1);
  return texelFetch(uSource, kept, 0);
}

// The source at a point of its own pixels, between the four texels round it.
vec4 read(vec2 at) {
  if (uWrap < 0.5) return texture(uSource, clamp(at, vec2(0.5), uSourceSize - 0.5) / uSourceSize);
  // By hand when it wraps: the sampler clamps, and the seam would lose half a texel.
  vec2 corner = at - 0.5;
  vec2 base = floor(corner);
  vec2 part = corner - base;
  ivec2 at00 = ivec2(base);
  return mix(
    mix(texel(at00), texel(at00 + ivec2(1, 0)), part.x),
    mix(texel(at00 + ivec2(0, 1)), texel(at00 + ivec2(1, 1)), part.x),
    part.y
  );
}

vec3 straight(vec4 pixel) {
  return pixel.a > 0.0 ? pixel.rgb / pixel.a : vec3(0.0);
}

// Jarzynski and Olano's PCG hash: three well-mixed words out of three.
uvec3 pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}

// Three numbers from 0 to 1, 24 bits each: what a float holds exactly.
vec3 unit(uvec3 v) {
  return vec3(v >> 8u) / 16777216.0;
}
`

/** Each pass's own part, after the prelude. */
const FRAGMENTS: Record<PassName, string> = {
  // Each pixel the average of the two by two it stands for: halved, a picture loses nothing a
  // blur of three of its pixels would not lose anyway.
  half: /* glsl */ `
void main(void) {
  finalColor = read(here() * 2.0);
}`,
  // One axis of a Gaussian, two neighbours a tap: the sampler weighs the pair between them.
  gauss: /* glsl */ `
uniform vec2 uAxis;
uniform float uSigma;
uniform float uReach;

void main(void) {
  vec2 at = here();
  float spread = 2.0 * uSigma * uSigma;
  vec4 sum = read(at);
  float total = 1.0;
  for (int i = 1; i <= ${3 * SIGMA_LIMIT + 2}; i += 2) {
    float near = float(i);
    if (near > uReach) break;
    float far = near + 1.0;
    float nearWeight = exp(-near * near / spread);
    float farWeight = far > uReach ? 0.0 : exp(-far * far / spread);
    float weight = nearWeight + farWeight;
    if (weight <= 0.0) break;
    float offset = (near * nearWeight + far * farWeight) / weight;
    sum += (read(at + uAxis * offset) + read(at - uAxis * offset)) * weight;
    total += 2.0 * weight;
  }
  finalColor = sum / total;
}`,
  // Grown back from a picture halved `uFactor` times over: a low texel stands for that many.
  up: /* glsl */ `
uniform float uFactor;

void main(void) {
  finalColor = read(here() / uFactor);
}`,
  // An even run of taps along `uStep`, centred on the pixel: one stage of a box or a motion blur.
  comb: /* glsl */ `
uniform vec2 uStep;
uniform float uCount;

void main(void) {
  vec2 at = here();
  vec4 sum = vec4(0.0);
  float first = -(uCount - 1.0) / 2.0;
  for (int i = 0; i < ${MAX_TAPS}; i++) {
    if (float(i) >= uCount) break;
    sum += read(at + uStep * (first + float(i)));
  }
  finalColor = sum / uCount;
}`,
  // The colour less its blur is the detail: kept, scaled, and set over a base — an unsharp mask
  // adds it back, a high pass keeps it alone over grey. The coverage is the pixel's own.
  detail: /* glsl */ `
uniform highp sampler2D uBlurred;
uniform float uKeep;
uniform float uGain;
uniform float uBase;
uniform float uThreshold;

void main(void) {
  vec2 at = here();
  vec4 pixel = read(at);
  vec3 colour = straight(pixel);
  vec3 detail = colour - straight(texture(uBlurred, at / uSourceSize));
  if (max(abs(detail.r), max(abs(detail.g), abs(detail.b))) < uThreshold) detail = vec3(0.0);
  vec3 result = clamp(colour * uKeep + detail * uGain + uBase, 0.0, 1.0);
  finalColor = vec4(result * pixel.a, pixel.a);
}`,
  // Each pixel's colour moved by a number drawn from its place and the seed: the same seed, the
  // same grain. A bell of deviation one is halved so the amount spans two deviations.
  noise: /* glsl */ `
uniform float uAmount;
uniform float uGaussian;
uniform float uMono;
uniform float uSeed;

void main(void) {
  vec2 at = here();
  vec4 pixel = read(at);
  uvec3 drawn = pcg(uvec3(uvec2(at), uint(uSeed)));
  vec3 change = unit(drawn) * 2.0 - 1.0;
  if (uGaussian > 0.5) {
    vec3 first = max(unit(drawn), vec3(1.0 / 16777216.0));
    vec3 second = unit(pcg(drawn));
    change = sqrt(-2.0 * log(first)) * cos(6.28318530718 * second) * 0.5;
  }
  if (uMono > 0.5) change = vec3(change.r);
  vec3 colour = clamp(straight(pixel) + change * uAmount, 0.0, 1.0);
  finalColor = vec4(colour * pixel.a, pixel.a);
}`,
  // The median of each channel apart, over a square — or, past it, a line along `uAxis` — found
  // by halving the 256 levels eight times rather than by sorting. Each neighbour has a slot of its
  // own, by its place, and a weight saying whether it counts: an index known only as the loop runs
  // would push the array out of registers.
  median: /* glsl */ `
uniform float uRadius;
uniform vec2 uAxis;

void main(void) {
  vec2 at = here();
  int radius = int(uRadius);
  bool square = uAxis.x == 0.0 && uAxis.y == 0.0;
  vec4 levels[${MEDIAN_MOST}];
  float counts[${MEDIAN_MOST}];
  for (int i = 0; i < ${MEDIAN_MOST}; i++) {
    levels[i] = vec4(0.0);
    counts[i] = 0.0;
  }
  if (square) {
    for (int y = -${MEDIAN_SQUARE}; y <= ${MEDIAN_SQUARE}; y++) {
      for (int x = -${MEDIAN_SQUARE}; x <= ${MEDIAN_SQUARE}; x++) {
        int slot = (y + ${MEDIAN_SQUARE}) * ${2 * MEDIAN_SQUARE + 1} + x + ${MEDIAN_SQUARE};
        if (abs(x) > radius || abs(y) > radius) continue;
        levels[slot] = floor(read(at + vec2(float(x), float(y))) * 255.0 + 0.5);
        counts[slot] = 1.0;
      }
    }
  } else {
    for (int i = -${MEDIAN_LINE}; i <= ${MEDIAN_LINE}; i++) {
      if (abs(i) > radius) continue;
      levels[i + ${MEDIAN_LINE}] = floor(read(at + uAxis * float(i)) * 255.0 + 0.5);
      counts[i + ${MEDIAN_LINE}] = 1.0;
    }
  }
  float side = float(2 * radius + 1);
  vec4 need = vec4(floor((square ? side * side : side) / 2.0) + 1.0);
  vec4 low = vec4(0.0);
  vec4 high = vec4(255.0);
  for (int halving = 0; halving < 8; halving++) {
    vec4 middle = floor((low + high) * 0.5);
    vec4 under = vec4(0.0);
    for (int i = 0; i < ${MEDIAN_MOST}; i++) under += step(levels[i], middle) * counts[i];
    vec4 enough = step(need, under);
    high = mix(high, middle, enough);
    low = mix(middle + 1.0, low, enough);
  }
  vec4 median = low / 255.0;
  finalColor = vec4(min(median.rgb, vec3(median.a)), median.a);
}`,
  // One texel a cell along `uAxis`: the average of the pixels the cell holds there, a cell cut by
  // the edge averaging only what it holds.
  cells: /* glsl */ `
uniform vec2 uAxis;
uniform float uCell;

void main(void) {
  ivec2 at = ivec2(here());
  ivec2 along = ivec2(uAxis);
  ivec2 across = at * (ivec2(1) - along);
  int cell = int(uCell);
  int first = (at.x * along.x + at.y * along.y) * cell;
  int limit = int(dot(uSourceSize, uAxis));
  vec4 sum = vec4(0.0);
  float count = 0.0;
  for (int i = 0; i < ${MOSAIC_MOST}; i++) {
    if (i >= cell || first + i >= limit) break;
    sum += texel(across + along * (first + i));
    count += 1.0;
  }
  finalColor = sum / max(count, 1.0);
}`,
  // Each pixel the texel of the cell it falls in.
  spread: /* glsl */ `
uniform float uCell;

void main(void) {
  finalColor = texel(ivec2(here()) / int(uCell));
}`,
  // Lit from `uOffset`'s way: what rises towards the light brightens, what falls darkens, and a
  // flat stretch is middle grey — the edges keep their colour, as Photoshop's does.
  emboss: /* glsl */ `
uniform vec2 uOffset;
uniform float uAmount;

void main(void) {
  vec2 at = here();
  vec4 pixel = read(at);
  vec3 inward = straight(read(at - uOffset));
  vec3 outward = straight(read(at + uOffset));
  vec3 relief = clamp(0.5 + (inward - outward) * uAmount, 0.0, 1.0);
  finalColor = vec4(relief * pixel.a, pixel.a);
}`,
  // A Sobel gradient per channel, dark lines where the colour changes over white where it does
  // not: a full step of half the range reads black.
  edges: /* glsl */ `
vec3 at3(vec2 at, float x, float y) {
  return straight(read(at + vec2(x, y)));
}

void main(void) {
  vec2 at = here();
  vec4 pixel = read(at);
  vec3 tl = at3(at, -1.0, -1.0); vec3 t = at3(at, 0.0, -1.0); vec3 tr = at3(at, 1.0, -1.0);
  vec3 l = at3(at, -1.0, 0.0); vec3 r = at3(at, 1.0, 0.0);
  vec3 bl = at3(at, -1.0, 1.0); vec3 b = at3(at, 0.0, 1.0); vec3 br = at3(at, 1.0, 1.0);
  vec3 across = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
  vec3 down = (bl + 2.0 * b + br) - (tl + 2.0 * t + tr);
  vec3 edge = clamp(sqrt(across * across + down * down) * 0.5, 0.0, 1.0);
  finalColor = vec4((1.0 - edge) * pixel.a, pixel.a);
}`,
  // The layer moved by whole pixels: wrapped round, the edge repeated, or nothing past it.
  offset: /* glsl */ `
uniform vec2 uShift;
uniform float uClear;

void main(void) {
  ivec2 from = ivec2(floor(here() - uShift));
  ivec2 size = ivec2(uSourceSize);
  bool outside = any(lessThan(from, ivec2(0))) || any(greaterThanEqual(from, size));
  finalColor = uClear > 0.5 && outside ? vec4(0.0) : texel(from);
}`,
  // Octaves of gradient noise on a lattice that wraps at the surface's edges — so the clouds tile —
  // each half as wide and half as strong as the one before, from one colour to the other.
  clouds: /* glsl */ `
uniform vec2 uCells;
uniform float uOctaves;
uniform float uSeed;
uniform vec3 uFrom;
uniform vec3 uTo;

vec2 slope(ivec2 cell, ivec2 period, int octave) {
  uvec3 drawn = pcg(uvec3(uvec2(wrapped(cell, period)), uint(uSeed) * ${CLOUD_OCTAVES}u + uint(octave)));
  float turn = unit(drawn).x * 6.28318530718;
  return vec2(cos(turn), sin(turn));
}

float noise(vec2 at, ivec2 period, int octave) {
  vec2 base = floor(at);
  vec2 part = at - base;
  ivec2 cell = ivec2(base);
  vec2 ease = part * part * part * (part * (part * 6.0 - 15.0) + 10.0);
  float a = dot(slope(cell, period, octave), part);
  float b = dot(slope(cell + ivec2(1, 0), period, octave), part - vec2(1.0, 0.0));
  float c = dot(slope(cell + ivec2(0, 1), period, octave), part - vec2(0.0, 1.0));
  float d = dot(slope(cell + ivec2(1, 1), period, octave), part - vec2(1.0, 1.0));
  return mix(mix(a, b, ease.x), mix(c, d, ease.x), ease.y);
}

void main(void) {
  vec2 place = here() / uSourceSize;
  float sum = 0.0;
  float weight = 0.5;
  float total = 0.0;
  for (int octave = 0; octave < ${CLOUD_OCTAVES}; octave++) {
    if (float(octave) >= uOctaves) break;
    ivec2 period = ivec2(uCells) * (1 << octave);
    sum += noise(place * vec2(period), period, octave) * weight;
    total += weight;
    weight *= 0.5;
  }
  float tone = clamp(0.5 + sum / total * 1.2, 0.0, 1.0);
  finalColor = vec4(mix(uFrom, uTo, tone), 1.0);
}`,
  // The grey read as height, its Sobel slope turned into a tangent-space normal, green up as glTF
  // has it: flat is #8080ff. The coverage is the layer's own, read before any blur.
  normal: /* glsl */ `
uniform highp sampler2D uOriginal;
uniform float uStrength;
uniform float uInvert;

float heightAt(vec2 at, float x, float y) {
  float height = dot(straight(read(at + vec2(x, y))), LUMA);
  return uInvert > 0.5 ? 1.0 - height : height;
}

void main(void) {
  vec2 at = here();
  float tl = heightAt(at, -1.0, -1.0); float t = heightAt(at, 0.0, -1.0);
  float tr = heightAt(at, 1.0, -1.0); float l = heightAt(at, -1.0, 0.0);
  float r = heightAt(at, 1.0, 0.0); float bl = heightAt(at, -1.0, 1.0);
  float b = heightAt(at, 0.0, 1.0); float br = heightAt(at, 1.0, 1.0);
  float across = ((tr + 2.0 * r + br) - (tl + 2.0 * l + bl)) / 8.0;
  float down = ((bl + 2.0 * b + br) - (tl + 2.0 * t + tr)) / 8.0;
  vec3 normal = normalize(vec3(-across * uStrength, down * uStrength, 1.0));
  float alpha = texture(uOriginal, at / uSourceSize).a;
  finalColor = vec4((normal * 0.5 + 0.5) * alpha, alpha);
}`,
  // On locked transparency, last: the straight colour at full coverage, which the write lays at
  // the old pixel's alpha (`KEEPING_ALPHA`); where the filter left nothing, nothing, and the old
  // pixel stays.
  opaque: /* glsl */ `
void main(void) {
  vec4 pixel = texelFetch(uSource, ivec2(here()), 0);
  finalColor = pixel.a > 0.0 ? vec4(pixel.rgb / pixel.a, 1.0) : vec4(0.0);
}`,
}

type UniformKind = 'f32' | 'vec2' | 'vec3'

/** The uniforms each pass declares beyond the prelude's: what a plan's step sets. */
const UNIFORMS: Record<PassName, Record<string, UniformKind>> = {
  half: {},
  gauss: { uAxis: 'vec2', uSigma: 'f32', uReach: 'f32' },
  up: { uFactor: 'f32' },
  comb: { uStep: 'vec2', uCount: 'f32' },
  detail: { uKeep: 'f32', uGain: 'f32', uBase: 'f32', uThreshold: 'f32' },
  noise: { uAmount: 'f32', uGaussian: 'f32', uMono: 'f32', uSeed: 'f32' },
  median: { uRadius: 'f32', uAxis: 'vec2' },
  cells: { uAxis: 'vec2', uCell: 'f32' },
  spread: { uCell: 'f32' },
  emboss: { uOffset: 'vec2', uAmount: 'f32' },
  edges: {},
  offset: { uShift: 'vec2', uClear: 'f32' },
  clouds: { uCells: 'vec2', uOctaves: 'f32', uSeed: 'f32', uFrom: 'vec3', uTo: 'vec3' },
  normal: { uStrength: 'f32', uInvert: 'f32' },
  opaque: {},
}

/** A uniform as Pixi declares one, at nought: every run sets it before drawing. */
const uniformOf = (kind: UniformKind) =>
  kind === 'f32'
    ? { value: 0, type: 'f32' }
    : { value: kind === 'vec2' ? [0, 0] : [0, 0, 0], type: `${kind}<f32>` }

/** The textures a pass reads beyond `uSource`, each named in a plan's `also`. */
const SAMPLERS: Partial<Record<PassName, readonly string[]>> = {
  detail: ['uBlurred'],
  normal: ['uOriginal'],
}

/** The textures a step reads. */
const readsOf = (step: PassStep): string[] => [step.read, ...Object.values(step.also ?? {})]

/** The samplers a pass binds a texture to: `uSource`, and those it reads beside. */
const samplersOf = (name: PassName): string[] => ['uSource', ...(SAMPLERS[name] ?? [])]

/**
 * Whether `program`, as Pixi hands it to the GPU, compiles and links here. Pixi only logs a shader
 * that does not: drawn, it writes nothing, and a filter laid in place of a layer would empty it.
 */
function links(renderer: Renderer, program: GlProgram | undefined): boolean {
  if (!program?.vertex || !program.fragment || !('gl' in renderer)) return false
  const { gl } = renderer
  const vertex = gl.createShader(gl.VERTEX_SHADER)
  const fragment = gl.createShader(gl.FRAGMENT_SHADER)
  const linked = gl.createProgram()
  if (!vertex || !fragment || !linked) return false
  gl.shaderSource(vertex, program.vertex)
  gl.shaderSource(fragment, program.fragment)
  gl.compileShader(vertex)
  gl.compileShader(fragment)
  gl.attachShader(linked, vertex)
  gl.attachShader(linked, fragment)
  gl.linkProgram(linked)
  const sound = gl.getProgramParameter(linked, gl.LINK_STATUS) === true
  gl.deleteProgram(linked)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  return sound
}

/**
 * Runs filter plans on one renderer: its passes compiled once each, at their first use, and the
 * textures they write kept between runs — a filter being set runs a plan on every move of a
 * slider — until `release`. A run's result stays valid until the next run or `release`.
 */
export class FilterKit {
  private readonly passes = new Map<PassName, Filter>()
  /** Whether each pass compiled and linked, probed once at its first use (`links`). */
  private readonly sound = new Map<PassName, boolean>()
  /** Textures free to be written, of any size: a step takes one of its size or makes one. */
  private readonly spare: RenderTexture[] = []
  /** The last run's result, given back to `spare` when the next one starts. */
  private result: RenderTexture | null = null
  /** What each pass is drawn over: a quad the size of the texture it writes. */
  private readonly quad = new Graphics()
  private quadSize: Size | null = null

  constructor(private readonly renderer: Renderer) {}

  /**
   * `source` filtered as `plan` says, in a texture of the kit's at the size of its last step — or
   * null, nothing drawn, when one of its passes does not compile on this GPU.
   */
  run(source: Texture, plan: FilterPlan): RenderTexture | null {
    if (!plan.steps.every(step => this.compiles(step.pass, source))) return null
    if (this.result) this.spare.push(this.result)
    this.result = null
    const lastRead = new Map<string, number>()
    plan.steps.forEach((step, at) => {
      for (const ref of readsOf(step)) lastRead.set(ref, at)
    })
    const made = new Map<string, RenderTexture>()
    const textureOf = (ref: string): Texture => {
      const texture = ref === SOURCE ? source : made.get(ref)
      if (!texture) throw new Error(`A filter step reads ${ref}, which no step before it wrote`)
      return texture
    }

    // Every step in the source's format: a float picture filtered never passes through bytes.
    const format = formatOf(source)
    plan.steps.forEach((step, at) => {
      const into = this.take(step.size, format)
      this.draw(step, textureOf, into)
      made.set(step.into, into)
      // A texture no later step reads is free for the next one to write.
      for (const ref of new Set(readsOf(step))) {
        const done = made.get(ref)
        if (done && ref !== plan.result && lastRead.get(ref) === at) this.spare.push(done)
      }
    })
    const result = made.get(plan.result)
    if (!result) throw new Error(`A filter plan ends on ${plan.result}, which no step wrote`)
    this.result = result
    // Kept only at the sizes this plan wrote: a mosaic scrubbed through its cells writes new ones
    // at every value, and the next run of the same settings needs these alone.
    for (const texture of [...this.spare]) {
      if (plan.steps.some(step => sameSize(step.size, texture))) continue
      this.spare.splice(this.spare.indexOf(texture), 1)
      texture.destroy(true)
    }
    return result
  }

  /** Lets go of every texture the runs kept: the next run makes them again. */
  release(): void {
    // Unbound first: a texture destroyed while a pass still holds it is torn out of its bind group.
    for (const [name, pass] of this.passes)
      for (const sampler of samplersOf(name)) pass.resources[sampler] = Texture.EMPTY.source
    for (const texture of this.spare) texture.destroy(true)
    this.spare.length = 0
    this.result?.destroy(true)
    this.result = null
  }

  destroy(): void {
    this.release()
    for (const pass of this.passes.values()) pass.destroy()
    this.passes.clear()
    this.quad.destroy()
  }

  /** Whether the pass `name` compiles here, built with `first` if it is not yet. */
  private compiles(name: PassName, first: Texture): boolean {
    const known = this.sound.get(name)
    if (known !== undefined) return known
    const sound = links(this.renderer, this.passOf(name, first).glProgram)
    this.sound.set(name, sound)
    return sound
  }

  /** A free texture of `size` and `format`, or a new one. */
  private take(size: Size, format: SurfaceFormat): RenderTexture {
    const at = this.spare.findIndex(one => sameSize(one, size) && formatOf(one) === format)
    const [found] = at >= 0 ? this.spare.splice(at, 1) : []
    return found ?? textureIn(size, format)
  }

  /** One step: its pass aimed at what it reads, drawn over the whole of `into`. */
  private draw(step: PassStep, textureOf: (ref: string) => Texture, into: RenderTexture): void {
    const read = textureOf(step.read)
    const pass = this.passOf(step.pass, read)
    pass.resources.uSource = read.source
    for (const [name, ref] of Object.entries(step.also ?? {}))
      pass.resources[name] = textureOf(ref).source
    const shared = pass.resources.sourceUniforms.uniforms
    shared.uSourceSize = [read.width, read.height]
    shared.uWrap = step.wrap ? 1 : 0
    const own = pass.resources.passUniforms?.uniforms
    if (own) Object.assign(own, step.uniforms)

    const { width, height } = into
    if (!this.quadSize || !sameSize(this.quadSize, into)) {
      this.quad.clear()
      this.quad.rect(0, 0, width, height)
      this.quad.fill({ color: 0xffffff })
      this.quadSize = { width, height }
    }
    this.quad.filters = [pass]
    this.renderer.render({ container: this.quad, target: into, clear: true })
  }

  /** The pass `name`, compiled at its first use with `first` as every texture it reads. */
  private passOf(name: PassName, first: Texture): Filter {
    const held = this.passes.get(name)
    if (held) return held
    const own = Object.entries(UNIFORMS[name]).map(([uniform, kind]) => [uniform, uniformOf(kind)])
    const pass = Filter.from({
      gl: { vertex: defaultFilterVert, fragment: `${PRELUDE}${FRAGMENTS[name]}` },
      resources: {
        // Pixi binds a sampler only if it meets a texture there when it first draws the pass.
        ...Object.fromEntries(samplersOf(name).map(sampler => [sampler, first.source])),
        sourceUniforms: { uSourceSize: uniformOf('vec2'), uWrap: uniformOf('f32') },
        // A group of nothing is left out: Pixi would lay out a block for it.
        ...(own.length > 0 ? { passUniforms: Object.fromEntries(own) } : {}),
      },
    })
    this.passes.set(name, pass)
    return pass
  }
}
