import { BufferImageSource, Texture } from 'pixi.js'
import type { FloatImage } from '@shared/domain/floatPicture'
import type { RgbaImage } from '@shared/domain/png'

/**
 * A float picture's light, decoded premultiplied as its file holds it (`decodeFloatPicture`), as a
 * texture to pour into a surface: full floats, whatever the surface holds — the GPU writes them
 * into a half float surface itself, exactly for what a half holds — sampled texel for texel: a full
 * float texture is filtered only where the page allows it, and a pour at the same size never needs
 * it. Its pixels are the texture's from then on.
 */
export function floatTextureOf({ width, height, pixels }: FloatImage): Texture {
  const source = new BufferImageSource({
    resource: pixels,
    width,
    height,
    format: 'rgba32float',
    alphaMode: 'premultiplied-alpha',
  })
  source.style.scaleMode = 'nearest'
  return new Texture({ source })
}

/**
 * A float picture's light as a page holding it in bytes shows it (`bytesOfLight`), as a texture to
 * pour into a surface of bytes: straight bytes, multiplied by their alpha as they are uploaded, as
 * every picture of bytes is.
 */
export function byteTextureOf({ width, height, pixels }: RgbaImage): Texture {
  const source = new BufferImageSource({
    resource: pixels,
    width,
    height,
    format: 'rgba8unorm',
    alphaMode: 'premultiply-alpha-on-upload',
  })
  source.style.scaleMode = 'nearest'
  return new Texture({ source })
}
