import { LUMA_WEIGHTS } from '@shared/domain/color'
import { linearToSrgb, srgbToLinear } from '#engine/packages/math/src/color/color.ts'
import {
  adjustUniformsOf,
  NEUTRAL_ADJUSTMENTS,
  type AdjustmentStack,
} from '@shared/domain/adjustments'
import {
  addByteRow,
  addRow,
  meanGrid,
  meanPicture,
  type MeanAlpha,
  type MeanGrid,
} from '@shared/domain/meanGrid'
import type { LinearPanorama, PanoramaImage } from './panorama'

/**
 * Colour grading over pixels — AI Desktop Studio's `adjust` shader and `adjustUniformsOf`, run on
 * the CPU: exposure, then temperature and tint, then contrast around the pivot, then saturation,
 * all in linear light. A description applied on the way to the screen: the file is never rewritten.
 *
 * Rotation is not a pixel rewrite here: a backdrop turns, a flat view and an export read further along
 * the row (`turnOf`).
 */

/** Middle grey in linear light: 0.5 would be nearly white once the source is out of sRGB. */
const PIVOT = 0.18

const [LUMA_RED, LUMA_GREEN, LUMA_BLUE] = LUMA_WEIGHTS

/** How far a blur of 1 reaches, as a share of the picture's width: a sixteenth of a full turn. */
const BLUR_REACH = 1 / 16
/** A wide blur runs on a smaller copy, reduced until its box is about this many pixels. */
const BLUR_BOX = 4
/** Three boxes in a row are close enough to a gaussian. */
const BLUR_PASSES = 3

/** The linear light of each sRGB byte. */
const LINEAR_OF_BYTE = Float32Array.from({ length: 256 }, (_, byte) => srgbToLinear(byte / 255))

/** Steps of the table back to bytes: fine enough to land on the same byte in the dark end too. */
const BYTE_STEPS = 1 << 14
const BYTE_OF_LINEAR = Uint8Array.from({ length: BYTE_STEPS + 1 }, (_, step) =>
  Math.round(linearToSrgb(step / BYTE_STEPS) * 255),
)

/** A NaN falls through both tests and lands on the table's first entry, black. */
const byteOf = (linear: number): number =>
  linear <= 0 ? 0 : linear >= 1 ? 255 : BYTE_OF_LINEAR[(linear * BYTE_STEPS + 0.5) | 0]

type GradeTerms = {
  red: number
  green: number
  blue: number
  contrast: number
  saturation: number
}

/** The channel gains a stack becomes, from the uniforms the image editor's pass is handed too. */
function termsOf(stack: AdjustmentStack): GradeTerms {
  const { exposure, temperature, tint, contrast, saturation } = adjustUniformsOf(stack)
  return {
    red: exposure * (1 + temperature),
    green: exposure * (1 - tint),
    blue: exposure * (1 - temperature),
    contrast,
    saturation,
  }
}

/** What a turn of the horizon is along a row: a full turn is the whole width. */
export function turnOf(stack: AdjustmentStack): number {
  return adjustUniformsOf(stack).offsetU
}

/** Whether two stacks light the same: the blur only softens the picture, never what it lights. */
export function sameColours(one: AdjustmentStack, other: AdjustmentStack): boolean {
  return (
    one.exposure === other.exposure &&
    one.contrast === other.contrast &&
    one.saturation === other.saturation &&
    one.temperature === other.temperature &&
    one.tint === other.tint
  )
}

/** Whether two stacks grade the same pixels: a turn of the horizon has nothing to redo. */
export function samePixels(one: AdjustmentStack, other: AdjustmentStack): boolean {
  return sameColours(one, other) && one.blur === other.blur
}

/** Each byte's channel after its gain and the contrast: the part of the grade one value decides. */
function channelTable(gain: number, contrast: number): Float32Array {
  return LINEAR_OF_BYTE.map(linear => (linear * gain - PIVOT) * contrast + PIVOT)
}

/**
 * One pixel's saturation into `out`, opaque, from its channels once graded, each a float32. The
 * saturation comes last: desaturating a hardened image gives the greys that image really has. Then
 * the floor: contrast pushes darks below the pivot, and a negative channel lights with anti-light.
 */
function saturatedInto(
  out: Float32Array,
  at: number,
  red: number,
  green: number,
  blue: number,
  saturation: number,
): void {
  const luma = red * LUMA_RED + green * LUMA_GREEN + blue * LUMA_BLUE
  const nextRed = luma + (red - luma) * saturation
  const nextGreen = luma + (green - luma) * saturation
  const nextBlue = luma + (blue - luma) * saturation
  out[at] = nextRed > 0 ? nextRed : 0
  out[at + 1] = nextGreen > 0 ? nextGreen : 0
  out[at + 2] = nextBlue > 0 ? nextBlue : 0
  out[at + 3] = 1
}

/** A stack's colour dials, with the tables a picture of bytes is graded through, worked out once. */
type ColourGrade = GradeTerms & { reds: Float32Array; greens: Float32Array; blues: Float32Array }

function colourGradeOf(stack: AdjustmentStack): ColourGrade {
  const terms = termsOf(stack)
  return {
    ...terms,
    reds: channelTable(terms.red, terms.contrast),
    greens: channelTable(terms.green, terms.contrast),
    blues: channelTable(terms.blue, terms.contrast),
  }
}

/**
 * Every dial but the blur, from `pixels` into `out` of the same length, in linear light, one pass
 * over the pixels. A picture of range rounds each channel to a float32, as a byte's table holds it.
 */
function gradeColoursInto(
  pixels: PanoramaImage['pixels'],
  grade: ColourGrade,
  out: Float32Array,
): void {
  const { red, green, blue, contrast, saturation } = grade
  if (pixels instanceof Float32Array) {
    for (let at = 0; at < pixels.length; at += 4) {
      saturatedInto(
        out,
        at,
        Math.fround((pixels[at] * red - PIVOT) * contrast + PIVOT),
        Math.fround((pixels[at + 1] * green - PIVOT) * contrast + PIVOT),
        Math.fround((pixels[at + 2] * blue - PIVOT) * contrast + PIVOT),
        saturation,
      )
    }
    return
  }
  const { reds, greens, blues } = grade
  for (let at = 0; at < pixels.length; at += 4) {
    saturatedInto(
      out,
      at,
      reds[pixels[at]],
      greens[pixels[at + 1]],
      blues[pixels[at + 2]],
      saturation,
    )
  }
}

/** The picture in linear light, graded and softened: what a light and a file of range are made of. */
export function gradeLinear(
  image: PanoramaImage,
  stack: AdjustmentStack,
  out: Float32Array<ArrayBuffer> = new Float32Array(image.pixels.length),
): Float32Array<ArrayBuffer> {
  gradeColoursInto(image.pixels, colourGradeOf(stack), out)
  if (stack.blur > 0) blurInPlace({ width: image.width, height: image.height, pixels: out }, stack)
  return out
}

/** Linear light as the sRGB bytes a canvas holds; what is past white stops at white. */
export function encodeBytes(
  linear: Float32Array,
  out: Uint8ClampedArray<ArrayBuffer> = new Uint8ClampedArray(linear.length),
): Uint8ClampedArray<ArrayBuffer> {
  for (let at = 0; at < linear.length; at += 4) {
    out[at] = byteOf(linear[at])
    out[at + 1] = byteOf(linear[at + 1])
    out[at + 2] = byteOf(linear[at + 2])
    out[at + 3] = 255
  }
  return out
}

/** The buffers a slider's drag reuses from one step to the next, rather than one per step. */
export type GradeScratch = {
  bytes?: Uint8ClampedArray<ArrayBuffer>
  linear?: Float32Array<ArrayBuffer>
}

/**
 * A picture of range under no blur, graded pixel by pixel straight into bytes: no picture of range
 * is kept beside it. Each step rounded to a float32 where `gradeLinear` stores one, so both ways
 * land on the same byte.
 */
function gradeRangeToBytes(
  pixels: Float32Array,
  stack: AdjustmentStack,
  bytes: Uint8ClampedArray<ArrayBuffer>,
): Uint8ClampedArray<ArrayBuffer> {
  const { red, green, blue, contrast, saturation } = termsOf(stack)
  for (let at = 0; at < pixels.length; at += 4) {
    const r = Math.fround((pixels[at] * red - PIVOT) * contrast + PIVOT)
    const g = Math.fround((pixels[at + 1] * green - PIVOT) * contrast + PIVOT)
    const b = Math.fround((pixels[at + 2] * blue - PIVOT) * contrast + PIVOT)
    const luma = r * LUMA_RED + g * LUMA_GREEN + b * LUMA_BLUE
    // `byteOf` is the floor at black `saturatedInto` puts on the long way.
    bytes[at] = byteOf(Math.fround(luma + (r - luma) * saturation))
    bytes[at + 1] = byteOf(Math.fround(luma + (g - luma) * saturation))
    bytes[at + 2] = byteOf(Math.fround(luma + (b - luma) * saturation))
    bytes[at + 3] = 255
  }
  return bytes
}

/**
 * The picture as a canvas shows it. A neutral stack on bytes hands the same array back: it costs
 * nothing. The colour dials on bytes go through tables, which is what keeps a slider's drag
 * instant on a 2048 × 1024 picture; a picture of range is graded straight into bytes. A blur reads
 * its neighbours: a wide one grades into its reduced copy and comes back up straight into bytes,
 * and only one too short to reduce for keeps the picture in linear light beside them.
 */
export function gradeForDisplay(
  image: PanoramaImage,
  stack: AdjustmentStack,
  scratch: GradeScratch = {},
): Uint8ClampedArray<ArrayBuffer> {
  const { pixels } = image
  if (pixels.length !== scratch.bytes?.length) scratch.bytes = undefined
  const plan = stack.blur > 0 ? blurPlan(image.width, stack) : null
  if (plan && plan.factor > 1) {
    scratch.linear = undefined
    scratch.bytes ??= new Uint8ClampedArray(pixels.length)
    return gradeBlurredToBytes(image, stack, plan, scratch.bytes)
  }
  if (plan) {
    if (pixels.length !== scratch.linear?.length) scratch.linear = new Float32Array(pixels.length)
    gradeLinear(image, stack, scratch.linear)
    scratch.bytes = encodeBytes(scratch.linear, scratch.bytes)
    return scratch.bytes
  }
  scratch.linear = undefined
  if (pixels instanceof Float32Array) {
    scratch.bytes ??= new Uint8ClampedArray(pixels.length)
    return gradeRangeToBytes(pixels, stack, scratch.bytes)
  }
  if (sameColours(stack, NEUTRAL_ADJUSTMENTS)) {
    // The source itself is shown: a buffer kept for the next grade would be a second picture.
    scratch.bytes = undefined
    return pixels
  }

  const bytes = (scratch.bytes ??= new Uint8ClampedArray(pixels.length))
  const { reds, greens, blues, saturation } = colourGradeOf(stack)

  // No saturation: each channel is decided by its own byte, so the whole grade is three tables.
  if (saturation === 1) {
    const toRed = Uint8Array.from(reds, byteOf)
    const toGreen = Uint8Array.from(greens, byteOf)
    const toBlue = Uint8Array.from(blues, byteOf)
    for (let at = 0; at < pixels.length; at += 4) {
      bytes[at] = toRed[pixels[at]]
      bytes[at + 1] = toGreen[pixels[at + 1]]
      bytes[at + 2] = toBlue[pixels[at + 2]]
      bytes[at + 3] = 255
    }
    return bytes
  }

  for (let at = 0; at < pixels.length; at += 4) {
    const r = reds[pixels[at]]
    const g = greens[pixels[at + 1]]
    const b = blues[pixels[at + 2]]
    const luma = r * LUMA_RED + g * LUMA_GREEN + b * LUMA_BLUE
    bytes[at] = byteOf(luma + (r - luma) * saturation)
    bytes[at + 1] = byteOf(luma + (g - luma) * saturation)
    bytes[at + 2] = byteOf(luma + (b - luma) * saturation)
    bytes[at + 3] = 255
  }
  return bytes
}

/**
 * The picture reduced to at most `wanted` columns — and `rows`, when given —, in linear light, each
 * pixel the mean of what it covers: averaged after decoding, or a sun in a dark sky would come out
 * dimmer than it lights. Opaque, or with its alpha averaged and its colours straight (`MeanAlpha`) —
 * a picture of floats alone, premultiplied as OpenEXR holds it: a picture of bytes' alpha is never
 * summed (`addByteRow`), and would come out 0.
 */
export function reduceLinear(image: PanoramaImage, wanted: number, rows?: number): LinearPanorama
export function reduceLinear(
  image: LinearPanorama,
  wanted: number,
  rows: number | undefined,
  alpha: MeanAlpha,
): LinearPanorama
export function reduceLinear(
  image: PanoramaImage,
  wanted: number,
  rows?: number,
  alpha?: MeanAlpha,
): LinearPanorama {
  const grid = meanGrid(image.width, image.height, wanted, rows)
  addRowsLinear(grid, image)
  return meanPicture(grid, alpha)
}

/**
 * Every row of `image` added into `grid` in linear light, its first as source row `top`: a picture
 * read a band at a time is reduced band after band.
 */
export function addRowsLinear(grid: MeanGrid, image: PanoramaImage, top = 0): void {
  const { pixels } = image
  const length = image.width * 4
  if (pixels instanceof Float32Array) {
    for (let y = 0; y < image.height; y++) {
      addRow(grid, top + y, pixels.subarray(y * length, (y + 1) * length))
    }
    return
  }
  for (let y = 0; y < image.height; y++)
    addByteRow(grid, top + y, pixels, y * length, LINEAR_OF_BYTE)
}

/** One box across every row, in place: the row closes on itself, as a panorama does. */
function boxAcross({ width, height, pixels }: LinearPanorama, radius: number, row: Float32Array) {
  const span = radius * 2 + 1
  for (let y = 0; y < height; y++) {
    const start = y * width * 4
    for (let channel = 0; channel < 3; channel++) {
      for (let x = 0; x < width; x++) row[x] = pixels[start + x * 4 + channel]
      let sum = 0
      for (let k = -radius; k <= radius; k++) sum += row[((k % width) + width) % width]
      for (let x = 0; x < width; x++) {
        pixels[start + x * 4 + channel] = sum / span
        sum +=
          row[(((x + radius + 1) % width) + width) % width] -
          row[(((x - radius) % width) + width) % width]
      }
    }
  }
}

/** One box down every column, in place: a column stops at the poles rather than wrapping. */
function boxAlong({ width, height, pixels }: LinearPanorama, radius: number, column: Float32Array) {
  const span = radius * 2 + 1
  const last = height - 1
  for (let x = 0; x < width; x++) {
    for (let channel = 0; channel < 3; channel++) {
      for (let y = 0; y < height; y++) column[y] = pixels[(y * width + x) * 4 + channel]
      let sum = 0
      for (let k = -radius; k <= radius; k++) sum += column[k < 0 ? 0 : k > last ? last : k]
      for (let y = 0; y < height; y++) {
        pixels[(y * width + x) * 4 + channel] = sum / span
        const entering = y + radius + 1
        const leaving = y - radius
        sum += column[entering > last ? last : entering] - column[leaving < 0 ? 0 : leaving]
      }
    }
  }
}

/** How a blur runs: on a copy reduced `factor` times, with boxes `radius` pixels wide on it. */
type BlurPlan = { factor: number; radius: number }

function blurPlan(width: number, stack: AdjustmentStack): BlurPlan {
  const reach = stack.blur * width * BLUR_REACH
  const factor = Math.max(1, Math.floor(reach / BLUR_BOX))
  return { factor, radius: Math.max(1, Math.round(reach / factor)) }
}

/** The boxes, in place: the seam wraps at every step, so no blur draws a line down it. */
function boxesInPlace(image: LinearPanorama, radius: number): void {
  const row = new Float32Array(image.width)
  const column = new Float32Array(image.height)
  for (let pass = 0; pass < BLUR_PASSES; pass++) {
    boxAcross(image, radius, row)
    boxAlong(image, radius, column)
  }
}

/**
 * Softens the picture in place, with no `ctx.filter`, which Safari lacks: boxes on a reduced copy,
 * then that copy read back up. A blur too short to reduce for runs on the picture itself.
 */
function blurInPlace(image: LinearPanorama, stack: AdjustmentStack): void {
  const { factor, radius } = blurPlan(image.width, stack)
  if (factor === 1) return boxesInPlace(image, radius)
  const small = reduceLinear(image, Math.ceil(image.width / factor))
  boxesInPlace(small, radius)
  const up = enlargement(small, image.width, image.height)
  const length = image.width * 4
  for (let y = 0; y < image.height; y++) {
    enlargeRow(up, y, image.pixels.subarray(y * length, (y + 1) * length))
  }
}

/**
 * A wide blur shown, with no picture in linear light at full size: each pixel graded straight into
 * the reduced copy's sums, which take the mean `reduceLinear` takes, the boxes run on that copy, and
 * it comes back up a row at a time into bytes. Each value is stored as `gradeLinear` stores it, so
 * both ways land on the same byte.
 */
function gradeBlurredToBytes(
  image: PanoramaImage,
  stack: AdjustmentStack,
  { factor, radius }: BlurPlan,
  bytes: Uint8ClampedArray<ArrayBuffer>,
): Uint8ClampedArray<ArrayBuffer> {
  const grade = colourGradeOf(stack)
  const grid = meanGrid(image.width, image.height, Math.ceil(image.width / factor))
  const length = image.width * 4
  const row = new Float32Array(length)
  for (let y = 0; y < image.height; y++) {
    gradeColoursInto(image.pixels.subarray(y * length, (y + 1) * length), grade, row)
    addRow(grid, y, row)
  }
  const small = meanPicture(grid)
  boxesInPlace(small, radius)
  const up = enlargement(small, image.width, image.height)
  for (let y = 0; y < image.height; y++) {
    enlargeRow(up, y, row)
    encodeBytes(row, bytes.subarray(y * length, (y + 1) * length))
  }
  return bytes
}

/** How `small` is read back up to `width` columns: each column's two neighbours and blend, once. */
type Enlargement = {
  small: LinearPanorama
  height: number
  lefts: Uint32Array
  rights: Uint32Array
  blends: Float32Array
}

function enlargement(small: LinearPanorama, width: number, height: number): Enlargement {
  const lefts = new Uint32Array(width)
  const rights = new Uint32Array(width)
  const blends = new Float32Array(width)
  for (let x = 0; x < width; x++) {
    const across = ((x + 0.5) / width) * small.width - 0.5
    const left = Math.floor(across)
    blends[x] = across - left
    lefts[x] = ((left + small.width) % small.width) * 4
    rights[x] = ((left + 1 + small.width) % small.width) * 4
  }
  return { small, height, lefts, rights, blends }
}

/**
 * Row `y` of `small` read back up into `out`'s red, green and blue, bilinearly, wrapping across and
 * stopping at the poles; the loop runs over every pixel of a sky.
 */
function enlargeRow(
  { small, height, lefts, rights, blends }: Enlargement,
  y: number,
  out: Float32Array,
): void {
  const from = small.pixels
  const along = ((y + 0.5) / height) * small.height - 0.5
  const top = Math.floor(along)
  const blendAlong = along - top
  const upper = Math.max(0, top) * small.width * 4
  const lower = Math.min(small.height - 1, top + 1) * small.width * 4
  let at = 0
  for (let x = 0; x < lefts.length; x++) {
    const left = lefts[x]
    const right = rights[x]
    const blend = blends[x]
    for (let channel = 0; channel < 3; channel++) {
      const a = from[upper + left + channel]
      const b = from[lower + left + channel]
      const near = a + (b - a) * blendAlong
      const c = from[upper + right + channel]
      const d = from[lower + right + channel]
      out[at + channel] = near + (c + (d - c) * blendAlong - near) * blend
    }
    at += 4
  }
}
