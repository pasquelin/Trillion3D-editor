import type { Bloom } from 'trillion3d'
import type { AssetSource } from './build'
import { fetchBytes } from './assetRead'
import { reduceLinear } from './sky/grading'
import { isLinear } from './sky/panorama'
import { openPicture } from './sky/panoramaSource'

/** The picture of how a point of light spreads, as the engine's convolution takes it. */
export type BloomKernel = NonNullable<Bloom['convolution']['kernel']>

/** Texels across a kernel at most: past the glow it draws over an image, and held as floats. */
const KERNEL_WIDTH = 1024

/**
 * The kernel the picture at the project path `path` holds, in linear light: a picture of range
 * (`.hdr`, `.exr`) as it stands, any other from its sRGB bytes.
 */
export async function readBloomKernel(path: string, assets: AssetSource): Promise<BloomKernel> {
  const bytes = await fetchBytes(await assets.url(path))
  const image = await openPicture(path, bytes, KERNEL_WIDTH)
  return isLinear(image) ? image : reduceLinear(image, image.width)
}
