import { z } from 'zod'
import { onceByKey } from '@/helpers/onceByKey'
import { GroundMaterialChannel } from '@/model/world'
import { decodePng } from '@/shared/domain/png'
import { groundMaterialChannelOffset } from '@/shared/domain/world'
import { bilinearAt } from '@/shared/numeric'
import { projectFs } from '@/stores/project'

/**
 * The brush shapes besides the circle: Alpha, an image of the project laid over the brush and
 * turned with the stroke; Pattern, that image tiled across the terrain under the circle; and
 * Component, whole components under the cursor.
 */

export const BrushKind = z.enum(['circle', 'alpha', 'pattern', 'component'])
export type BrushKind = z.infer<typeof BrushKind>

/**
 * An image's channel as brush weights, 0 to 1, row 0 at the smallest Z, with its texel reader:
 * made once with the image, as a dab reads it at each of its samples.
 */
type BrushImage = {
  width: number
  height: number
  values: Float32Array
  read: (column: number, row: number) => number
}

/** What a dab weighs its samples by, besides the circle's falloff. */
export type BrushMask =
  | { kind: 'alpha'; image: BrushImage; autoRotate: boolean; rotation: number }
  | {
      kind: 'pattern'
      image: BrushImage
      rotation: number
      scale: number
      pan: { u: number; v: number }
    }
  | { kind: 'component'; size: number }

/** Keyed `path#channel`: one picture read by two channels is two brushes. */
const images = onceByKey(async (key): Promise<BrushImage> => {
  const split = key.lastIndexOf('#')
  const picture = decodePng(await projectFs().read(key.slice(0, split)))
  const offset = groundMaterialChannelOffset(GroundMaterialChannel.parse(key.slice(split + 1)))
  const values = new Float32Array(picture.width * picture.height)
  for (let at = 0; at < values.length; at++)
    values[at] = (picture.pixels[at * 4 + offset] ?? 0) / 255
  const { width, height } = picture
  return { width, height, values, read: (column, row) => values[row * width + column] ?? 0 }
})

/** A PNG of the project read as brush weights (one channel), decoded once. */
export function brushImage(path: string, channel: GroundMaterialChannel): Promise<BrushImage> {
  return images.get(`${path}#${channel}`)
}

/**
 * Bilinear, clamped: how the alpha brush reads between texels. Both callers keep (x, y) on the
 * image, so the fractions are already within [0, 1) and need no clamp of their own.
 */
const imageAt = (image: BrushImage, x: number, y: number): number =>
  bilinearAt(image.read, image.width, image.height, x, y)

/**
 * The alpha brush at a sample `dx`, `dz` metres from the dab, turned by `angle` radians: the
 * image's larger side spans the brush's diameter; outside it, nothing.
 */
export function alphaWeight(
  image: BrushImage,
  radius: number,
  angle: number,
  dx: number,
  dz: number,
): number {
  const perTexel = (2 * radius) / Math.max(image.width, image.height)
  const sx = dx / perTexel
  const sz = dz / perTexel
  const x = sx * Math.cos(angle) - sz * Math.sin(angle) + image.width / 2
  const y = sz * Math.cos(angle) + sx * Math.sin(angle) + image.height / 2
  if (x < 0 || y < 0 || x > image.width - 1 || y > image.height - 1) return 0
  return imageAt(image, x, y)
}

/**
 * The pattern brush at sample (sx, sz): the image tiled over the terrain's samples, `scale`
 * samples a texel (the Texture scale), panned and turned, wrapped at its edges.
 */
export function patternWeight(
  image: BrushImage,
  mask: { rotation: number; scale: number; pan: { u: number; v: number } },
  sx: number,
  sz: number,
): number {
  const px = sx / mask.scale + image.width * mask.pan.u
  const pz = sz / mask.scale + image.height * mask.pan.v
  const cos = Math.cos(mask.rotation)
  const sin = Math.sin(mask.rotation)
  const x = px * cos - pz * sin
  const y = px * sin + pz * cos
  const wrap = (value: number, size: number) => ((value % size) + size) % size
  return imageAt(image, wrap(x, image.width), wrap(y, image.height))
}
