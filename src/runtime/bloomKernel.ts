import type { Bloom } from 'trillion3d'
import type { AssetSource } from './build'
import { fetchBytes } from './assetRead'
import { reduceLinear } from './sky/grading'
import { isLinear } from './sky/panorama'
import { openPicture } from './sky/panoramaSource'

/** The picture of how a point of light spreads, as the engine's convolution takes it. */
export type BloomKernel = NonNullable<Bloom['convolution']['kernel']>

/** Where the reading of a kernel's picture is: under way, done, or not possible. */
export type KernelReading = 'reading' | 'read' | 'failed'

/** Hears where the reading of the kernel's picture at `path` is, and `why` it failed. */
export type HearKernel = (path: string, reading: KernelReading, why?: string) => void

/** What the log says of a kernel's picture that cannot be read. */
export const kernelFailure = (path: string, why: string): string =>
  `${path} cannot be read as the bloom's kernel, the Gaussian blurs draw instead: ${why}`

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
