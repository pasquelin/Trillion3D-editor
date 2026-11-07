import { CUBE_FACES, FACE_BASES, type CubeFace } from '@shared/domain/skybox'
import { clamp } from '@shared/numeric'

/**
 * One equirectangular picture of every direction, in memory, and how a direction lands on it.
 *
 * The mapping is AI Desktop Studio's: three.js's `equirectUv`, copied rather than approximated, so
 * a sky keeps the same rotation from one app to the other. `u` is `atan2(z, x) / 2π + 0.5`, half a
 * turn from the engine's own sphere (`DOME_BASE_TURN`, `skyDome.ts`, makes up for it).
 */
export type PanoramaImage = {
  width: number
  height: number
  /** RGBA, top row first. Bytes are sRGB, floats are linear light. */
  pixels: Uint8ClampedArray<ArrayBuffer> | Float32Array<ArrayBuffer>
}

export type LinearPanorama = PanoramaImage & { pixels: Float32Array<ArrayBuffer> }

/** A panorama place: `u` across, `down` from the top row, both in [0, 1]. */
function panoramaPlace(x: number, y: number, z: number): { u: number; down: number } {
  const length = Math.hypot(x, y, z)
  return {
    u: Math.atan2(z, x) / (Math.PI * 2) + 0.5,
    down: 0.5 - Math.asin(clamp(y / length, -1, 1)) / Math.PI,
  }
}

type Direction = readonly [number, number, number]

/**
 * Where each texel of a square face looks, as (u, down) pairs, rows from the top: a face is a
 * rectangle of pixels that each ask the panorama which part of the sky they are. `toScene` is for
 * a cube whose frame is not the scene's (`skyLight.ts`); `table`, filled whole, for faces made one
 * after the other in the same one.
 */
export function faceTable(
  face: CubeFace,
  size: number,
  toScene: (x: number, y: number, z: number) => Direction = (x, y, z) => [x, y, z],
  table = new Float32Array(size * size * 2),
): Float32Array {
  const { forward, right, up } = FACE_BASES[face]
  let at = 0
  for (let row = 0; row < size; row++) {
    const t = 1 - (2 * (row + 0.5)) / size
    for (let column = 0; column < size; column++) {
      const s = (2 * (column + 0.5)) / size - 1
      const [x, y, z] = toScene(
        forward[0] + s * right[0] + t * up[0],
        forward[1] + s * right[1] + t * up[1],
        forward[2] + s * right[2] + t * up[2],
      )
      const place = panoramaPlace(x, y, z)
      table[at++] = place.u
      table[at++] = place.down
    }
  }
  return table
}

/** The six faces' tables, in the order `CUBE_FACES` is written in. */
export function faceTables(
  size: number,
  toScene?: (x: number, y: number, z: number) => Direction,
): Float32Array[] {
  return CUBE_FACES.map(face => faceTable(face, size, toScene))
}

/**
 * The picture at (u, down) into `out[at..at + 2]`, bilinearly: the horizontal wraps, since the
 * right edge of a panorama is the left one seen from the other side, and the vertical stops at
 * the poles, where wrapping would fold the sky through the ground.
 */
export function sampleInto(
  { width, height, pixels }: PanoramaImage,
  u: number,
  down: number,
  out: Uint8ClampedArray | Float32Array,
  at: number,
): void {
  const across = u * width - 0.5
  const along = down * height - 0.5
  const left = Math.floor(across)
  const top = Math.floor(along)
  const blendAcross = across - left
  const blendAlong = along - top

  const x0 = ((left % width) + width) % width
  const x1 = x0 + 1 === width ? 0 : x0 + 1
  const y0 = top < 0 ? 0 : top >= height ? height - 1 : top
  const y1 = top + 1 < 0 ? 0 : top + 1 >= height ? height - 1 : top + 1

  const a = (y0 * width + x0) * 4
  const b = (y0 * width + x1) * 4
  const c = (y1 * width + x0) * 4
  const d = (y1 * width + x1) * 4
  for (let channel = 0; channel < 3; channel++) {
    const upper = pixels[a + channel] + (pixels[b + channel] - pixels[a + channel]) * blendAcross
    const lower = pixels[c + channel] + (pixels[d + channel] - pixels[c + channel]) * blendAcross
    out[at + channel] = upper + (lower - upper) * blendAlong
  }
}
