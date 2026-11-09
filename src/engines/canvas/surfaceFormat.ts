import {
  type ALPHA_MODES,
  BufferImageSource,
  RenderTexture,
  Texture,
  type TEXTURE_FORMATS,
} from 'pixi.js'
import type { Size } from '../core/geometry'
import type { PixelDepth } from '@shared/domain/floatPicture'

/**
 * The textures a picture's pixels live in: bytes for an ordinary picture, half or full floats for
 * a `.hdr` or `.exr` one (`CanvasState.depth`). Every texture made from a surface — an undo tile,
 * a copy, what a stroke reads into — takes its format, so a float picture never passes through
 * eight bits on its way.
 */
export type SurfaceFormat = Extract<TEXTURE_FORMATS, 'bgra8unorm' | 'rgba16float' | 'rgba32float'>

/**
 * Bytes, as Pixi makes a texture when no format is asked: a picture of bytes keeps the very
 * textures it always had.
 */
export const BYTES: SurfaceFormat = 'bgra8unorm'

/** The format of the surfaces of a picture of `depth`: bytes when it has none. */
export function surfaceFormatOf(depth: PixelDepth | undefined): SurfaceFormat {
  if (depth === 'half') return 'rgba16float'
  if (depth === 'float') return 'rgba32float'
  return BYTES
}

/** What one texel of `format` weighs: four channels of one, two or four bytes. */
export function texelBytes(format: SurfaceFormat): number {
  if (format === 'rgba16float') return 8
  if (format === 'rgba32float') return 16
  return 4
}

/** Whether `format` holds floats, in linear light. */
export const isFloatFormat = (format: SurfaceFormat): boolean => format !== BYTES

/**
 * The format `texture`'s pixels are held in: a surface's, or bytes for anything else — a texture
 * of another format (a font's, a gradient's) is drawn INTO a surface, never copied as one.
 */
export function formatOf(texture: Texture): SurfaceFormat {
  const format = texture.source?.format
  return format === 'rgba16float' || format === 'rgba32float' ? format : BYTES
}

/** What `texture` weighs on the card, in its own format. */
export const weightOf = (texture: Texture): number =>
  texture.width * texture.height * texelBytes(formatOf(texture))

/**
 * A texture of `size` in `format`, a texel a pixel: where a picture's pixels, or a copy of them,
 * are carried — a surface, an undo tile, what a stroke or a pass reads while it writes.
 */
export const textureIn = (size: Size, format: SurfaceFormat): RenderTexture =>
  RenderTexture.create({ width: size.width, height: size.height, resolution: 1, format })

/** A texture of `texture`'s format, at its size or at `size`: where its pixels are carried. */
export const textureLike = (texture: Texture, size: Size = texture): RenderTexture =>
  textureIn(size, formatOf(texture))

/**
 * `pixels` of `size` as a texture to draw with or to pour into a surface — a copy read off the
 * card, a selection's cells, a gradient's, a float picture's light — in `format`, a texel a
 * pixel, red first. `alphaMode` says whether they come multiplied by their alpha already
 * (`premultiplied-alpha`: multiplied again on their way up, a half-covered pixel would lay a
 * quarter) or straight. Full floats are sampled texel for texel: such a texture is filtered only
 * where the page allows it, and a pour at the same size never needs it. The pixels are the
 * texture's from then on; its caller lets it go, source and all.
 */
export function textureOfPixels(
  pixels: Uint8Array | Uint8ClampedArray | Float32Array,
  { width, height }: Size,
  format: Extract<TEXTURE_FORMATS, 'rgba8unorm' | 'rgba32float'>,
  alphaMode: Extract<ALPHA_MODES, 'premultiplied-alpha' | 'premultiply-alpha-on-upload'>,
): Texture {
  const source = new BufferImageSource({ resource: pixels, width, height, format, alphaMode })
  if (format === 'rgba32float') source.style.scaleMode = 'nearest'
  return new Texture({ source })
}
