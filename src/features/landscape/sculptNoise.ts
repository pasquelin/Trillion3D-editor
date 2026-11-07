import type { NoiseMode } from './sculptSettings'

/**
 * The landscape noise: four octaves of Ken Perlin's improved noise over the landscape's sample
 * grid, `scale` samples to the largest bump. The Noise tool, the erosion's roughness and the hydro
 * erosion's rain all read it, so the same samples get the same bumps from each.
 */

const PERMUTATIONS = [
  151, 160, 137, 91, 90, 15, 131, 13, 201, 95, 96, 53, 194, 233, 7, 225, 140, 36, 103, 30, 69, 142,
  8, 99, 37, 240, 21, 10, 23, 190, 6, 148, 247, 120, 234, 75, 0, 26, 197, 62, 94, 252, 219, 203,
  117, 35, 11, 32, 57, 177, 33, 88, 237, 149, 56, 87, 174, 20, 125, 136, 171, 168, 68, 175, 74, 165,
  71, 134, 139, 48, 27, 166, 77, 146, 158, 231, 83, 111, 229, 122, 60, 211, 133, 230, 220, 105, 92,
  41, 55, 46, 245, 40, 244, 102, 143, 54, 65, 25, 63, 161, 1, 216, 80, 73, 209, 76, 132, 187, 208,
  89, 18, 169, 200, 196, 135, 130, 116, 188, 159, 86, 164, 100, 109, 198, 173, 186, 3, 64, 52, 217,
  226, 250, 124, 123, 5, 202, 38, 147, 118, 126, 255, 82, 85, 212, 207, 206, 59, 227, 47, 16, 58,
  17, 182, 189, 28, 42, 223, 183, 170, 213, 119, 248, 152, 2, 44, 154, 163, 70, 221, 153, 101, 155,
  167, 43, 172, 9, 129, 22, 39, 253, 19, 98, 108, 110, 79, 113, 224, 232, 178, 185, 112, 104, 218,
  246, 97, 228, 251, 34, 242, 193, 238, 210, 144, 12, 191, 179, 162, 241, 81, 51, 145, 235, 249, 14,
  239, 107, 49, 192, 214, 31, 181, 199, 106, 157, 184, 84, 204, 176, 115, 121, 50, 45, 127, 4, 150,
  254, 138, 236, 205, 93, 222, 114, 67, 29, 24, 72, 243, 141, 128, 195, 78, 66, 215, 61, 156, 180,
]

const permutation = (at: number): number => PERMUTATIONS[at & 255] ?? 0

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)

function grad(hash: number, x: number, y: number): number {
  const h = hash & 15
  const u = h < 8 || h === 12 || h === 13 ? x : y
  const v = h < 4 || h === 12 || h === 13 ? y : 0
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v)
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function perlin(x: number, y: number): number {
  const truncX = Math.trunc(x)
  const truncY = Math.trunc(y)
  const intX = truncX & 255
  const intY = truncY & 255
  const fracX = x - truncX
  const fracY = y - truncY
  const u = fade(fracX)
  const v = fade(fracY)
  const a = permutation(intX) + intY
  const aa = permutation(a)
  const ab = permutation(a + 1)
  const b = permutation(intX + 1) + intY
  const ba = permutation(b)
  const bb = permutation(b + 1)
  return lerp(
    lerp(grad(permutation(aa), fracX, fracY), grad(permutation(ba), fracX - 1, fracY), u),
    lerp(grad(permutation(ab), fracX, fracY - 1), grad(permutation(bb), fracX - 1, fracY - 1), u),
    v,
  )
}

/** The noise at sample (sx, sz), about -1 to 1; 0 when `scale` is too small to hold a bump. */
export function landscapeNoise(sx: number, sz: number, scale: number): number {
  if (!(scale > 1e-4)) return 0
  const x = Math.abs(sx)
  const y = Math.abs(sz)
  let noise = 0
  for (let octave = 0; octave < 4; octave++) {
    const shift = 1 << octave
    const at = shift / scale
    noise += perlin(x * at, y * at) / shift
  }
  return noise
}

/** The noise mode: a sample moved up (add) or down (sub) by its amplitude. */
export function noiseOf(mode: NoiseMode, amplitude: number, sample: number): number {
  if (mode === 'add') return sample + amplitude
  if (mode === 'sub') return sample - amplitude
  return sample
}
