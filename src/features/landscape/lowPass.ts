/**
 * The detail-preserving smooth (Detail smooth): the heights of a window turned into frequencies
 * by a 2-D Fourier transform, each frequency kept by 1 / (1 + d² / D²) — d its distance from the
 * lowest, D the window's side times 1 − DetailScale — and turned back. The transform runs on the
 * window's exact size: a power-of-two side is a radix-2 transform and any other goes through
 * Bluestein's, so no padding changes the result.
 */

/** In place, `re.length` a power of two; `inverse` leaves the 1/n to the caller, as kissfft does. */
function radix2(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const r = re[i] ?? 0
      re[i] = re[j] ?? 0
      re[j] = r
      const m = im[i] ?? 0
      im[i] = im[j] ?? 0
      im[j] = m
    }
  }
  const sign = inverse ? 1 : -1
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (sign * 2 * Math.PI) / size
    const stepRe = Math.cos(angle)
    const stepIm = Math.sin(angle)
    const half = size >> 1
    for (let start = 0; start < n; start += size) {
      let wRe = 1
      let wIm = 0
      for (let k = 0; k < half; k++) {
        const a = start + k
        const b = a + half
        const bRe = (re[b] ?? 0) * wRe - (im[b] ?? 0) * wIm
        const bIm = (re[b] ?? 0) * wIm + (im[b] ?? 0) * wRe
        re[b] = (re[a] ?? 0) - bRe
        im[b] = (im[a] ?? 0) - bIm
        re[a] = (re[a] ?? 0) + bRe
        im[a] = (im[a] ?? 0) + bIm
        const next = wRe * stepRe - wIm * stepIm
        wIm = wRe * stepIm + wIm * stepRe
        wRe = next
      }
    }
  }
}

const isPowerOfTwo = (n: number) => n > 0 && (n & (n - 1)) === 0

/** Bluestein's chirp for one size and direction, and the transform of its conjugate, kept. */
type Chirp = {
  m: number
  wRe: Float64Array
  wIm: Float64Array
  bRe: Float64Array
  bIm: Float64Array
}
const chirps = new Map<string, Chirp>()

function chirpOf(n: number, inverse: boolean): Chirp {
  const key = `${n}:${inverse ? 1 : 0}`
  const held = chirps.get(key)
  if (held) return held
  let m = 1
  while (m < 2 * n - 1) m <<= 1
  const wRe = new Float64Array(n)
  const wIm = new Float64Array(n)
  const sign = inverse ? 1 : -1
  for (let k = 0; k < n; k++) {
    // k² taken modulo 2n keeps the angle exact for large k.
    const angle = (sign * Math.PI * ((k * k) % (2 * n))) / n
    wRe[k] = Math.cos(angle)
    wIm[k] = Math.sin(angle)
  }
  const bRe = new Float64Array(m)
  const bIm = new Float64Array(m)
  for (let k = 0; k < n; k++) {
    bRe[k] = wRe[k] ?? 0
    bIm[k] = -(wIm[k] ?? 0)
    if (k > 0) {
      bRe[m - k] = wRe[k] ?? 0
      bIm[m - k] = -(wIm[k] ?? 0)
    }
  }
  radix2(bRe, bIm, false)
  const made = { m, wRe, wIm, bRe, bIm }
  chirps.set(key, made)
  return made
}

/** A discrete Fourier transform of any length, in place; the inverse is not divided by n. */
function fft(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length
  if (n <= 1) return
  if (isPowerOfTwo(n)) return radix2(re, im, inverse)
  const { m, wRe, wIm, bRe, bIm } = chirpOf(n, inverse)
  const aRe = new Float64Array(m)
  const aIm = new Float64Array(m)
  for (let k = 0; k < n; k++) {
    const xr = re[k] ?? 0
    const xi = im[k] ?? 0
    aRe[k] = xr * (wRe[k] ?? 0) - xi * (wIm[k] ?? 0)
    aIm[k] = xr * (wIm[k] ?? 0) + xi * (wRe[k] ?? 0)
  }
  radix2(aRe, aIm, false)
  for (let k = 0; k < m; k++) {
    const r = (aRe[k] ?? 0) * (bRe[k] ?? 0) - (aIm[k] ?? 0) * (bIm[k] ?? 0)
    aIm[k] = (aRe[k] ?? 0) * (bIm[k] ?? 0) + (aIm[k] ?? 0) * (bRe[k] ?? 0)
    aRe[k] = r
  }
  radix2(aRe, aIm, true)
  for (let k = 0; k < n; k++) {
    const cr = (aRe[k] ?? 0) / m
    const ci = (aIm[k] ?? 0) / m
    re[k] = cr * (wRe[k] ?? 0) - ci * (wIm[k] ?? 0)
    im[k] = cr * (wIm[k] ?? 0) + ci * (wRe[k] ?? 0)
  }
}

/** Rows then columns of a `width` × `height` grid held row by row. */
function fft2(re: Float64Array, im: Float64Array, width: number, height: number, inverse: boolean) {
  const rowRe = new Float64Array(width)
  const rowIm = new Float64Array(width)
  for (let z = 0; z < height; z++) {
    rowRe.set(re.subarray(z * width, (z + 1) * width))
    rowIm.set(im.subarray(z * width, (z + 1) * width))
    fft(rowRe, rowIm, inverse)
    re.set(rowRe, z * width)
    im.set(rowIm, z * width)
  }
  const colRe = new Float64Array(height)
  const colIm = new Float64Array(height)
  for (let x = 0; x < width; x++) {
    for (let z = 0; z < height; z++) {
      colRe[z] = re[z * width + x] ?? 0
      colIm[z] = im[z * width + x] ?? 0
    }
    fft(colRe, colIm, inverse)
    for (let z = 0; z < height; z++) {
      re[z * width + x] = colRe[z] ?? 0
      im[z * width + x] = colIm[z] ?? 0
    }
  }
}

/**
 * The window's heights with their fine detail taken out, the filter at `detailScale`
 * (0 keeps nearly everything, 0.99 nearly nothing but the mean).
 */
export function lowPass(
  values: ArrayLike<number>,
  width: number,
  height: number,
  detailScale: number,
): Float64Array {
  const re = Float64Array.from({ length: width * height }, (_, at) => values[at] ?? 0)
  if (width <= 1 && height <= 1) return re
  const im = new Float64Array(width * height)
  fft2(re, im, width, height, false)
  const ratio = 1 - detailScale
  const reach = Math.min((height * ratio) ** 2, (width * ratio) ** 2)
  const middle = { x: width >> 1, z: height >> 1 }
  for (let z = 0; z < height; z++) {
    const dz = z < middle.z ? z : z - height
    for (let x = 0; x < width; x++) {
      const dx = x < middle.x ? x : x - width
      const filter =
        reach > 0 ? 1 / (1 + (dx * dx + dz * dz) / reach) : dx === 0 && dz === 0 ? 1 : 0
      re[z * width + x] = (re[z * width + x] ?? 0) * filter
      im[z * width + x] = (im[z * width + x] ?? 0) * filter
    }
  }
  fft2(re, im, width, height, true)
  const scale = width * height
  for (let at = 0; at < re.length; at++) re[at] = (re[at] ?? 0) / scale
  return re
}
