import { defaultFilterVert, Filter, type Renderer, RenderTexture, Sprite, Texture } from 'pixi.js'
import { clamp } from '@shared/numeric'
import type { Rect } from './canvasState'
import type { Point, Size } from '../core/geometry'
import { type Ending, weighedMain } from './gaussian'
import { FRAGMENT_PRELUDE, PIXEL_HERE } from './shaderPrelude'
import { REPLACING } from './strokeBlends'
import { formatOf, isFloatFormat } from './surfaceFormat'
import { drawAimed, unbind } from './unbind'
import { frameOf, uniformsOf, unweigh, weigh, weighing } from './weighedPass'

/**
 * The healing brushes' passes. Each dab is a small Poisson repair, solved exactly on its disc: what
 * it lays is the source's detail plus the membrane — the one harmonic function inside the ring
 * that equals, on the ring, what lies there less the source there. For a disc that function has a
 * closed form, Poisson's integral: the mean of the ring's values, each weighed by one over its
 * squared distance to the pixel. Exact up to how finely the ring is read, with no iteration — a
 * solve by relaxation would need thousands of passes to settle on a disc of a few hundred pixels,
 * and a split by frequencies (the source's detail over the place's blurred tone) lets a spot in the
 * place bleed into its own repair. Every pixel of the dab reads the same points of the ring, which
 * the GPU serves from its cache: worked out once a dab into a row of half floats instead — a pass
 * more — a stroke of 60 px dabs was measured 5 % slower, soft dabs of 512 px at most a sixth
 * faster.
 *
 * The spot healing brush is the same repair, its source one of eight patches around the dab,
 * chosen by a pass of a pixel a patch (`SCORING`): the one whose ring differs least from the dab's
 * along its turn, once their tones are set aside. A second pass copies the dab's box and lays that
 * patch beside it (`PLACING`), where the repair reads it as it reads the healing brush's source:
 * no pass re-weighs the patches at every pixel, and none reads more than the box and the patch.
 * The choice holds for the stroke: scored at the press, then again once the stroke has a way, and
 * after that only where the patches a dab may take change — a patch taken anew along a stroke
 * left a faint arc where each dab's patch met the last's.
 *
 * Along a stroke the flaw goes on ahead of each dab — a stroke follows a scratch — so a dab given
 * its way leaves out of its sums the arc of its ring ahead (`ahead`), and the spot healing brush
 * the patch ahead of it, which would copy the flaw back in.
 */

/** The most points of the ring the membrane sums: one a pixel of a ring of forty. */
const RING_SAMPLES = 256

/** The fewest: a ring of a few pixels still turns smoothly. */
const LEAST_SAMPLES = 16

/**
 * The most points of the ring a patch is weighed at, against the dab's own: one every two pixels
 * of a ring of eighty — the choice is worked out once, in a pixel a patch.
 */
const SCORE_SAMPLES = 256

/** The fewest. */
const LEAST_SCORE = 32

/** The patches the spot healing brush weighs around a dab: the eight points of the compass. */
const PATCHES = 8

/** The arc of the ring left out ahead of a dab: 45° either side of its way, as a cosine. */
const AHEAD = Math.cos(Math.PI / 4).toFixed(8)

/** The patch ahead of a dab on its way, 30° either side of it, as a cosine: never taken. */
const ON_THE_WAY = Math.cos(Math.PI / 6)

/**
 * How far from a dab a patch of the spot healing brush lies, in surface pixels: two rings and a
 * pixel each side, so the patch's ring never crosses the dab's.
 */
const patchDistance = (ring: number): number => Math.ceil(2 * ring + 2)

/**
 * The most a step of the turn can count: four channels, each of a gap between two pixels' gaps,
 * from −2 to 2. A patch's mean is written over this, on sixteen bits.
 */
const STEP_MOST = 8

/**
 * How the ring is walked: a direction turned a step at a time, and the arc ahead of a dab given
 * its way (`uAhead`, a unit vector; none, zero).
 */
const WALKING = /* glsl */ `
uniform vec2 uAhead;
vec2 turned(vec2 dir, vec2 turn) {
  return vec2(dir.x * turn.x - dir.y * turn.y, dir.x * turn.y + dir.y * turn.x);
}
// Where the flaw goes on: the ring ahead of a dab given its way. Nowhere, with none.
bool ahead(vec2 dir) { return dot(dir, uAhead) > ${AHEAD}; }
`

/**
 * The repair: `old()`, the tip and the weight are the weighed pass's (`weighing`); the rest reads
 * the ring around the dab (`uCentre`, `uRing`, `uSamples` points of it) in what the dab read
 * (`uOld`) and in its source (`uSource`) — the healing brush's, or the patch the spot healing
 * brush chose, laid in its place — both in the surface's pixels, each held inside what was read
 * (`uReadBox`, `uSourceBox`), where a larger working texture holds what an earlier use left.
 */
const healing = (ending: Ending) => /* glsl */ `${FRAGMENT_PRELUDE}
${ending.header}
uniform sampler2D uSource;
uniform vec4 uSourceFrame;
uniform vec4 uSourceBox;
uniform vec4 uReadBox;
uniform vec2 uCentre;
uniform float uRing;
uniform float uSamples;
uniform int uLight;
${WALKING}
// \`image\` at \`at\` in the surface's pixels: \`frame\` the corner its texel (0, 0) stands for, and
// one over its size; held inside \`box\`, the texel centres of what was read.
vec4 framedAt(sampler2D image, vec4 frame, vec4 box, vec2 at) {
  return texture(image, (clamp(at, box.xy, box.zw) - frame.xy) * frame.zw);
}

// The source's detail and the membrane: Poisson's integral over the ring of what lies there less
// the source there — its kernel's numerator is the same for every point of the ring, and goes in
// the normalisation. Its denominator is softened by a quarter of the square of the gap between two
// points of the ring: on a ring read more sparsely than a point a pixel, a pixel at the edge would
// otherwise take the nearest point alone, and the edge show them as beads; read a point a pixel,
// the softening is under a quarter of a pixel's square, and changes nothing that shows.
// Premultiplied, transparency healed with the colour; held a valid pixel: no colour where nothing
// is, none below 0, and on bytes none past its alpha — a float picture's light past 1 is kept
// (\`uLight\`).
vec4 healed(void) {
  vec2 pixel = here();
  float apart = 6.28318531 / uSamples;
  vec2 turn = vec2(cos(apart), sin(apart));
  float soft = 0.25 * (apart * uRing) * (apart * uRing);
  vec2 dir = vec2(1.0, 0.0);
  vec4 sum = vec4(0.0);
  float weights = 0.0;
  for (int at = 0; at < ${RING_SAMPLES}; at++) {
    if (float(at) >= uSamples) break;
    if (!ahead(dir)) {
      vec2 point = uCentre + dir * uRing;
      vec2 to = pixel - point;
      float weight = 1.0 / (dot(to, to) + soft);
      vec4 there = framedAt(uOld, uOldFrame, uReadBox, point);
      sum += (there - framedAt(uSource, uSourceFrame, uSourceBox, point)) * weight;
      weights += weight;
    }
    dir = turned(dir, turn);
  }
  vec4 source = framedAt(uSource, uSourceFrame, uSourceBox, pixel);
  vec4 laid = source + sum / weights;
  float alpha = clamp(laid.a, 0.0, 1.0);
  vec3 colour = max(laid.rgb, vec3(0.0));
  if (uLight == 0) colour = min(colour, vec3(alpha));
  return vec4(alpha > 0.0 ? colour : vec3(0.0), alpha);
}

${weighedMain(ending, '', 'healed()')}`

/**
 * The surface itself — the spot healing brush's passes draw elsewhere, and may read it — between
 * its texels (`surfaceAt`) or a texel exactly (`texelAt`), held inside it either way; and the
 * patches' shifts.
 */
const SURFACE_READ = /* glsl */ `
uniform sampler2D uSurface;
uniform vec2 uSurfaceSize;
uniform vec2 uPatches[${PATCHES}];
vec4 surfaceAt(vec2 at) {
  return texture(uSurface, clamp(at, vec2(0.5), uSurfaceSize - 0.5) / uSurfaceSize);
}
vec4 texelAt(vec2 at) {
  return texelFetch(uSurface, clamp(ivec2(floor(at)), ivec2(0), ivec2(uSurfaceSize) - 1), 0);
}
`

/**
 * The spot healing brush's choice, a pixel a patch (`uPatches`, the pixel's column): a patch the
 * page says it may take (`uUsable`, a bit a patch) weighed by how its ring differs from the dab's
 * along the turn — the difference's change from point to point, which a constant gap of tone does
 * not move — the turn closed, last point to first, where neither is left out. Its mean a step, over
 * `STEP_MOST`, is written on sixteen bits — the high byte in red, the low in green — and in blue
 * whether the patch may be taken at all. A float picture's light is read pressed under 1 first,
 * `x / (1 + x)` a channel, held at 0 from below (`uLight`): steps of a sun's light would fill
 * `STEP_MOST` whatever the patch, and every patch score the same. A pixel a patch, so the eight
 * run side by side: in one pixel, the GPU would read the whole ring nine times over, one point
 * after the other.
 */
const SCORING = /* glsl */ `${FRAGMENT_PRELUDE}
${PIXEL_HERE}
uniform vec2 uCentre;
uniform float uRing;
uniform float uScoreSamples;
uniform int uUsable;
uniform int uLight;
${SURFACE_READ}
${WALKING}
vec4 scored(vec2 at) {
  vec4 read = surfaceAt(at);
  if (uLight == 0) return read;
  // Never below 0 — an .exr may hold it —, where 1 + x would divide by nought.
  vec3 light = max(read.rgb, vec3(0.0));
  return vec4(light / (1.0 + light), read.a);
}
void main(void) {
  // Not \`patch\`, which GLSL ES 3.00 reserves: the pass would not compile, and choose nothing.
  int candidate = int(here().x);
  if (((uUsable >> candidate) & 1) == 0) {
    finalColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec2 shift = uPatches[candidate];
  float apart = 6.28318531 / uScoreSamples;
  vec2 turn = vec2(cos(apart), sin(apart));
  vec2 dir = vec2(1.0, 0.0);
  bool opened = !ahead(dir);
  bool chained = false;
  vec4 first = vec4(0.0);
  vec4 last = vec4(0.0);
  float score = 0.0;
  float steps = 0.0;
  for (int at = 0; at < ${SCORE_SAMPLES}; at++) {
    if (float(at) >= uScoreSamples) break;
    if (ahead(dir)) chained = false;
    else {
      vec2 point = uCentre + dir * uRing;
      vec4 gap = scored(point) - scored(point + shift);
      if (chained) {
        score += dot(abs(gap - last), vec4(1.0));
        steps += 1.0;
      } else if (at == 0) first = gap;
      last = gap;
      chained = true;
    }
    dir = turned(dir, turn);
  }
  if (chained && opened) {
    score += dot(abs(first - last), vec4(1.0));
    steps += 1.0;
  }
  float level = floor(clamp(score / max(steps, 1.0) / ${STEP_MOST}.0, 0.0, 1.0) * 65535.0 + 0.5);
  float highByte = floor(level / 256.0);
  finalColor = vec4(highByte / 255.0, (level - highByte * 256.0) / 255.0, 1.0, 1.0);
}
`

/**
 * What the spot healing brush's repair reads, in one pass: the dab's box (`uCorner`, its corner on
 * the surface, `uWidth` wide), copied texel for texel, then past it the patch that scored least
 * (`uScores`), laid as if it lay there — texel for texel too, the patches lying whole pixels away;
 * nothing where none may be taken, and the repair is the membrane alone.
 */
const PLACING = /* glsl */ `${FRAGMENT_PRELUDE}
${PIXEL_HERE}
uniform sampler2D uScores;
uniform vec2 uCorner;
uniform float uWidth;
${SURFACE_READ}
void main(void) {
  vec2 pixel = here();
  if (pixel.x < uWidth) {
    finalColor = texelAt(uCorner + pixel);
    return;
  }
  int chosen = -1;
  float best = 0.0;
  for (int candidate = 0; candidate < ${PATCHES}; candidate++) {
    vec4 scored = texelFetch(uScores, ivec2(candidate, 0), 0);
    if (scored.b < 0.5) continue;
    float level = floor(scored.r * 255.0 + 0.5) * 256.0 + floor(scored.g * 255.0 + 0.5);
    if (chosen < 0 || level < best) {
      best = level;
      chosen = candidate;
    }
  }
  if (chosen < 0) {
    finalColor = vec4(0.0);
    return;
  }
  finalColor = texelAt(uCorner + vec2(pixel.x - uWidth, pixel.y) + uPatches[chosen]);
}
`

/**
 * One dab of a heal, as the passes are aimed at it: its tip and the tip's corner on the surface,
 * then in the surface's pixels the dab's centre, what it read — the texture, the view of it the
 * read was drawn into, and the box it read — and the healing brush's source — read as the dab's
 * box moved by the offset so it lies at the dab's own place, with the part of it that lay on the
 * surface, past which its edge is read again rather than the nothing a read past the surface holds;
 * none for the spot healing brush, whose patch lies beside its read (`PLACING`). Then the stroke's
 * way at the dab, along which the patch ahead is not taken, and the way ahead, whose arc of the
 * ring is left out (unit vectors, or none).
 */
type HealDab = {
  tip: Texture
  corner: Point
  centre: Point
  read: { texture: Texture; view: Texture; box: Rect }
  source: { texture: Texture; box: Rect } | null
  along: Point | null
  ahead: Point | null
}

/**
 * The spot healing brush's own: its two passes, the row the patches are scored into, a pixel a
 * patch, and the sprites the passes are drawn over — that row, then the dab's read; then the
 * surface a stroke reads, set at its start, and the patches the row was scored for (`usableOf`)
 * — none before the first, nor for another ring.
 */
type Spot = {
  scoring: Filter
  placing: Filter
  scores: RenderTexture
  scored: Sprite
  placed: Sprite
  /** What its passes read, bound only while they draw (`placePatch`). */
  surface: Texture
  scoredFor: number | null
}

/**
 * The passes of the healing brush, or of the spot healing brush, kept from stroke to stroke as the
 * softener is: the sprite the repair is drawn over (`sample`) — what a dab read, framed on where it
 * writes; `start`, which sets them for a stroke on `surface` — `straight` on locked transparency,
 * the healed colour laid at each pixel's own alpha (`weighing`); `tune`, which sets them for a
 * ring of `ring` surface pixels; `aim`, which aims them at a dab (`HealDab`) and draws, for the
 * spot healing brush, the patch beside its box into the read's view (`besideOf`) — its patches
 * scored again when `anew`, or when the ones it may take have changed —; `release`, which lets go
 * of the textures the dab was aimed at once it is drawn (`unweigh`); and `destroy`, which lets go
 * of all of it.
 */
export type Heal = {
  sample: Sprite
  start: (surface: Texture, straight: boolean) => void
  tune: (ring: number) => void
  aim: (renderer: Renderer, dab: HealDab, anew: boolean) => void
  release: () => void
  destroy: () => void
}

/** What the spot healing brush reads a dab's `box` into: the box, and its patch beside it. */
export const besideOf = ({ width, height }: Size): Size => ({ width: 2 * width, height })

/**
 * How far from a dab's centre a dab of a ring of `ring` surface pixels reads: its ring, and two
 * pixels for the sampler.
 */
export const readReach = (ring: number): number => Math.ceil(ring + 2)

/** The eight patches' shifts, whole pixels so their detail is read texel for texel. */
function patchesAround(ring: number): Float32Array {
  const distance = patchDistance(ring)
  const shifts = new Float32Array(2 * PATCHES)
  for (let at = 0; at < PATCHES; at += 1) {
    const angle = (2 * Math.PI * at) / PATCHES
    shifts[2 * at] = Math.round(distance * Math.cos(angle))
    shifts[2 * at + 1] = Math.round(distance * Math.sin(angle))
  }
  return shifts
}

/** The ring the passes are tuned for, in surface pixels, and the patches' shifts around it. */
type Tuned = { ring: number; shifts: Float32Array }

/**
 * The patches a dab at `centre` may take, a bit a patch (set, it may): those whose ring lies on the
 * surface, and not the one ahead of it on the stroke's way (`along`) — the one behind lies over
 * what the stroke has healed already, and near an edge is often the only clean one left.
 */
function usableOf(
  { ring, shifts }: Tuned,
  centre: Point,
  surface: Size,
  along: Point | null,
): number {
  let usable = 0
  for (let at = 0; at < PATCHES; at += 1) {
    const dx = shifts[2 * at] ?? 0
    const dy = shifts[2 * at + 1] ?? 0
    const x = centre.x + dx
    const y = centre.y + dy
    const inside =
      x - ring >= 0 && y - ring >= 0 && x + ring <= surface.width && y + ring <= surface.height
    const ahead = along !== null && (dx * along.x + dy * along.y) / Math.hypot(dx, dy) > ON_THE_WAY
    if (inside && !ahead) usable |= 1 << at
  }
  return usable
}

/**
 * `box`'s first and last texel centres, as a clamp uniform: a point past them reads the box's
 * edge, never what lies past it.
 */
const centresOf = ({ x, y, width, height }: Rect): number[] => [
  x + 0.5,
  y + 0.5,
  x + width - 0.5,
  y + height - 0.5,
]

/** A way as a uniform: none is zero, which no direction is ahead of. */
const wayUniform = (way: Point | null): number[] => (way ? [way.x, way.y] : [0, 0])

/** A sprite of one white pixel drawn through `filter`, laid in place of what it is drawn on. */
function passOver(filter: Filter): Sprite {
  filter.blendMode = REPLACING
  const sprite = new Sprite(Texture.WHITE)
  sprite.filters = [filter]
  return sprite
}

/** A surface's size and the patches, as both of the spot healing brush's passes declare them. */
const surfaceUniforms = () => ({
  uSurfaceSize: { value: [1, 1], type: 'vec2<f32>' },
  uPatches: { value: new Float32Array(2 * PATCHES), type: 'vec2<f32>', size: PATCHES },
})

/** The spot healing brush's own (`Spot`). */
function createSpot(): Spot {
  const scores = RenderTexture.create({ width: PATCHES, height: 1, resolution: 1 })
  const scoring = Filter.from({
    gl: { vertex: defaultFilterVert, fragment: SCORING },
    resources: {
      uSurface: Texture.WHITE.source,
      scoreUniforms: {
        ...surfaceUniforms(),
        uCentre: { value: [0, 0], type: 'vec2<f32>' },
        uRing: { value: 1, type: 'f32' },
        uScoreSamples: { value: LEAST_SCORE, type: 'f32' },
        uAhead: { value: [0, 0], type: 'vec2<f32>' },
        uUsable: { value: 0, type: 'i32' },
        uLight: { value: 0, type: 'i32' },
      },
    },
  })
  const placing = Filter.from({
    gl: { vertex: defaultFilterVert, fragment: PLACING },
    resources: {
      uSurface: Texture.WHITE.source,
      uScores: scores.source,
      placeUniforms: {
        ...surfaceUniforms(),
        uCorner: { value: [0, 0], type: 'vec2<f32>' },
        uWidth: { value: 1, type: 'f32' },
      },
    },
  })
  const scored = passOver(scoring)
  scored.setSize(PATCHES, 1)
  const surface = Texture.WHITE
  return { scoring, placing, scores, scored, placed: passOver(placing), surface, scoredFor: null }
}

/** Sets the spot healing brush's passes for a stroke on `surface`. */
function startSpot(spot: Spot, surface: Texture): void {
  spot.surface = surface
  const size = [surface.width, surface.height]
  const score = uniformsOf(spot.scoring, 'scoreUniforms')
  const place = uniformsOf(spot.placing, 'placeUniforms')
  for (const uniforms of [score, place]) if (uniforms) uniforms.uSurfaceSize = size
  if (score) score.uLight = isFloatFormat(formatOf(surface)) ? 1 : 0
}

/** Sets the passes for a ring of `tuned.ring`: what a patch was scored for no longer holds. */
function tuneRing(filter: Filter, spot: Spot | null, { ring, shifts }: Tuned): void {
  const heal = uniformsOf(filter, 'healUniforms')
  if (heal) {
    heal.uRing = ring
    heal.uSamples = clamp(Math.ceil(2 * Math.PI * ring), LEAST_SAMPLES, RING_SAMPLES)
  }
  if (!spot) return
  spot.scoredFor = null
  const score = uniformsOf(spot.scoring, 'scoreUniforms')
  if (score) {
    score.uRing = ring
    score.uScoreSamples = clamp(Math.ceil(Math.PI * ring), LEAST_SCORE, SCORE_SAMPLES)
    score.uPatches = shifts
  }
  const place = uniformsOf(spot.placing, 'placeUniforms')
  if (place) place.uPatches = shifts
}

/** Aims the repair at `dab`. */
function aimRepair(filter: Filter, dab: HealDab): void {
  const { tip, corner, centre, read, source, ahead } = dab
  const { box } = read
  weigh(filter, { tip, corner, strength: 1, read: { texture: read.texture, x: box.x, y: box.y } })
  // The spot healing brush's patch lies past the read's box, as if that were the box itself.
  const sourced = source ?? { texture: read.texture, box }
  const sourceCorner = source ? box : { x: box.x - box.width, y: box.y }
  filter.resources.uSource = sourced.texture.source
  const heal = uniformsOf(filter, 'healUniforms')
  if (!heal) return
  heal.uSourceFrame = frameOf(sourced.texture, sourceCorner)
  heal.uSourceBox = centresOf(sourced.box)
  heal.uReadBox = centresOf(box)
  heal.uCentre = [centre.x, centre.y]
  heal.uAhead = wayUniform(ahead)
}

/**
 * The spot healing brush's patch for `dab`, laid into its read's view beside its box: the patches
 * scored into their row when `anew`, or when the ones the dab may take differ from those the row
 * was scored for — else the stroke keeps its choice. Each pass lays what it works out in place of
 * what its target held (`REPLACING`): a patch's transparency is part of it, and a score is its
 * pixel's alone.
 */
function placePatch(
  renderer: Renderer,
  spot: Spot,
  tuned: Tuned,
  dab: HealDab,
  anew: boolean,
): void {
  const { centre, read, along, ahead } = dab
  const usable = usableOf(tuned, centre, spot.surface, along)
  const passes = [spot.scoring, spot.placing]
  drawAimed(
    () => {
      for (const pass of passes) pass.resources.uSurface = spot.surface.source
    },
    () => {
      if (anew || usable !== spot.scoredFor) {
        const score = uniformsOf(spot.scoring, 'scoreUniforms')
        if (score) {
          score.uCentre = [centre.x, centre.y]
          score.uAhead = wayUniform(ahead)
          score.uUsable = usable
        }
        renderer.render({ container: spot.scored, target: spot.scores, clear: false })
        spot.scoredFor = usable
      }
      const place = uniformsOf(spot.placing, 'placeUniforms')
      if (place) {
        place.uCorner = [read.box.x, read.box.y]
        place.uWidth = read.box.width
      }
      spot.placed.setSize(read.view.width, read.view.height)
      renderer.render({ container: spot.placed, target: read.view, clear: false })
    },
    () => {
      for (const pass of passes) unbind(pass, ['uSurface'])
    },
  )
}

/**
 * The healing brush's passes (`spot` false) or the spot healing brush's: the repair lays the pixel
 * it worked out in place of the one there (`REPLACING`), and reads past what it draws: not clipped
 * to it. Tuned again only for another ring.
 */
export function createHeal(spot: boolean): Heal {
  const ended = weighing(false, true)
  const filter = Filter.from({
    gl: { vertex: defaultFilterVert, fragment: healing(ended) },
    resources: {
      ...ended.resources,
      uSource: Texture.WHITE.source,
      healUniforms: {
        uSourceFrame: { value: [0, 0, 1, 1], type: 'vec4<f32>' },
        uSourceBox: { value: [0, 0, 1, 1], type: 'vec4<f32>' },
        uReadBox: { value: [0, 0, 1, 1], type: 'vec4<f32>' },
        uCentre: { value: [0, 0], type: 'vec2<f32>' },
        uRing: { value: 1, type: 'f32' },
        uSamples: { value: LEAST_SAMPLES, type: 'f32' },
        uAhead: { value: [0, 0], type: 'vec2<f32>' },
        uLight: { value: 0, type: 'i32' },
      },
    },
  })
  filter.clipToViewport = false
  filter.blendMode = REPLACING
  const sample = new Sprite()
  sample.filters = [filter]
  const own = spot ? createSpot() : null
  let tuned: Tuned = { ring: Number.NaN, shifts: new Float32Array(2 * PATCHES) }
  return {
    sample,
    start: (surface, straight) => {
      const weight = uniformsOf(filter, 'weighUniforms')
      if (weight) weight.uStraight = straight ? 1 : 0
      const heal = uniformsOf(filter, 'healUniforms')
      if (heal) heal.uLight = isFloatFormat(formatOf(surface)) ? 1 : 0
      if (own) startSpot(own, surface)
    },
    tune: ring => {
      if (ring === tuned.ring) return
      tuned = { ring, shifts: patchesAround(ring) }
      tuneRing(filter, own, tuned)
    },
    aim: (renderer, dab, anew) => {
      aimRepair(filter, dab)
      if (own) placePatch(renderer, own, tuned, dab, anew)
    },
    release: () => {
      unweigh(filter)
      unbind(filter, ['uSource'])
    },
    destroy: () => {
      // Each node once, never its texture: what the sample shows is the engine's, the white pixel
      // Pixi's own.
      const node = { children: false, texture: false, textureSource: false }
      sample.destroy(node)
      filter.destroy()
      if (!own) return
      for (const sprite of [own.scored, own.placed]) sprite.destroy(node)
      for (const pass of [own.scoring, own.placing]) pass.destroy()
      own.scores.destroy(true)
    },
  }
}
