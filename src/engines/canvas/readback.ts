import {
  type Container,
  defaultFilterVert,
  DOMAdapter,
  Filter,
  type ICanvas,
  type Rectangle,
  type Renderer,
  RendererType,
  RenderTexture,
  Texture,
} from 'pixi.js'
import type { FloatImage } from '@shared/domain/floatPicture'
import type { RgbaImage } from '@shared/domain/png'
import { pour } from './canvasEngineSupport2'
import { FRAGMENT_PRELUDE, isWebGL2 } from './shaderPrelude'
import { BYTES, type SurfaceFormat } from './surfaceFormat'
import type { Rect } from './canvasState'

/** What is read back: a texture whole, or a container drawn over a frame of it. */
export type ReadOptions = { target: Container | Texture; frame?: Rectangle; resolution?: number }

/**
 * Each pixel made straight: its colour taken back out of its alpha — a half-transparent red held
 * as 127, 0, 0, 127 comes out 255, 0, 0, 127 — a transparent one left all nought. A channel past
 * its alpha, which no blend writes but a filter can, is clamped when the pass writes it.
 */
const STRAIGHTENING = /* glsl */ `${FRAGMENT_PRELUDE}
void main(void) {
  vec4 colour = texture(uTexture, vTextureCoord);
  finalColor = colour.a > 0.0 ? vec4(colour.rgb / colour.a, colour.a) : vec4(0.0);
}
`

/** The pass that makes a read straight (`STRAIGHTENING`): one an engine, held as its softener is. */
export const straighteningPass = (): Filter =>
  Filter.from({ gl: { vertex: defaultFilterVert, fragment: STRAIGHTENING } })

/**
 * What `options` draws, laid into a texture of its own made straight on the GPU through `pass`:
 * laid onto a cleared texture, the straight colour lands as it is, nothing blended. On the GPU
 * because a loop over every byte on the page's thread took twice the pass and its read together at
 * each save of a layer of 2048² (28 ms against 15). Both textures in `format`: a float picture's
 * light is read in its own floats (`readFloat`). What it drew is let go, unless it is the target
 * itself.
 */
function straightened(
  renderer: Renderer,
  options: ReadOptions,
  pass: Filter,
  format: SurfaceFormat = BYTES,
): RenderTexture {
  const { target } = options
  // As Pixi's own `extract.texture`, a texture read as it is — but drawn in `format`.
  const drawn =
    target instanceof Texture
      ? target
      : renderer.textureGenerator.generateTexture({
          ...options,
          target,
          textureSourceOptions: { format },
        })
  const { width, height } = drawn
  const straight = RenderTexture.create({
    width,
    height,
    resolution: drawn.source.resolution,
    format,
  })
  pour(renderer, drawn, straight, carried => {
    carried.filters = [pass]
  })
  if (drawn !== options.target) drawn.destroy(true)
  return straight
}

/**
 * Each pixel's colour taken back out of its alpha on the page — a transparent one left all nought:
 * what a WebGL 1 read needs, the GPU pass being GLSL ES 3.00, which WebGL 1 does not compile.
 */
function unpremultiply(pixels: Uint8ClampedArray): void {
  for (let at = 0; at < pixels.length; at += 4) {
    const alpha = pixels[at + 3] ?? 0
    if (alpha === 255) continue
    for (let channel = at; channel < at + 3; channel += 1) {
      pixels[channel] = alpha === 0 ? 0 : Math.round(((pixels[channel] ?? 0) * 255) / alpha)
    }
  }
}

/**
 * What `options` draws, read back straight — what a file, a picker and the wand all mean by a
 * colour. Pixi's WebGL read hands back the framebuffer as it holds it, premultiplied: on WebGL 2
 * it reads a copy made straight through `pass` (`straightened`), on WebGL 1 it straightens the
 * bytes on the page. Its WebGPU read goes through a canvas that already made them straight. Taken
 * as premultiplied, a half-transparent red would be saved as a half-transparent dark red, darker
 * at every save.
 */
export function straightPixels(renderer: Renderer, options: ReadOptions, pass: Filter): RgbaImage {
  if (!isWebGL2(renderer)) {
    const read = renderer.extract.pixels(options)
    if (renderer.type === RendererType.WEBGL) unpremultiply(read.pixels)
    return { pixels: read.pixels, width: read.width, height: read.height }
  }
  const straight = straightened(renderer, options, pass)
  try {
    const read = renderer.extract.pixels({ target: straight })
    return { pixels: read.pixels, width: read.width, height: read.height }
  } finally {
    straight.destroy(true)
  }
}

/**
 * What `options` draws, as a canvas the browser encodes, straight (`straightPixels`). Pixi's own
 * `extract.canvas` lays WebGL's premultiplied bytes into the canvas as if they were straight.
 */
export function straightCanvas(renderer: Renderer, options: ReadOptions, pass: Filter): ICanvas {
  if (renderer.type !== RendererType.WEBGL) return renderer.extract.canvas(options)
  const { pixels, width, height } = straightPixels(renderer, options, pass)
  const canvas = DOMAdapter.get().createCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No 2D context to encode the picture with')
  // `as`: Pixi reads the framebuffer into an array of its own, over a plain `ArrayBuffer` — its
  // type names the looser `ArrayBufferLike`, which `ImageData` will not take.
  context.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0)
  return canvas
}

/** What a float read draws: a container — a layer's sprite, the world — over a frame of it. */
export type FloatRead = { target: Container; frame: Rectangle }

/**
 * What `read` draws, read back as full floats, straight — what a save of a float picture writes,
 * and what the eyedropper reads of one: drawn into a texture of the picture's own `format`, made
 * straight on the GPU through `pass` (`straightened`), read with `readPixels` in full floats
 * (`EXT_color_buffer_float` allows it on any float colour buffer). An opaque pixel comes back as
 * it is held; a translucent one in full floats within a unit in the last place, its colour divided
 * by the alpha it was multiplied by. Null without WebGL 2, where no float picture is drawn.
 */
export function readFloat(
  renderer: Renderer,
  read: FloatRead,
  pass: Filter,
  format: SurfaceFormat,
): FloatImage | null {
  if (!isWebGL2(renderer)) return null
  const straight = straightened(renderer, { ...read, resolution: 1 }, pass, format)
  try {
    const { pixelWidth: width, pixelHeight: height } = straight.source
    const pixels = new Float32Array(width * height * 4)
    const target = renderer.renderTarget.getRenderTarget(straight)
    const bound = renderer.renderTarget.getGpuRenderTarget(target)
    renderer.renderTarget.adaptor.bindFramebuffer(bound.resolveTargetFramebuffer)
    const { gl } = renderer
    // The first row read is the one Pixi drew first, at the top: it draws into a texture the
    // right way up.
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, pixels)
    return { width, height, pixels }
  } finally {
    straight.destroy(true)
  }
}

/**
 * The box of what RGBA `pixels`, `width` a row, show — their alpha past 0 — in whole pixels; null
 * when nothing does. The rows are trimmed from the top and the bottom first, then each row's ends
 * read inwards only as far as the box already reaches: a picture in a corner reads little more
 * than its own rows.
 */
export function shownBox(
  pixels: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): Rect | null {
  const shows = (x: number, y: number): boolean => pixels[(y * width + x) * 4 + 3] !== 0
  const rowShows = (y: number): boolean => {
    for (let x = 0; x < width; x += 1) if (shows(x, y)) return true
    return false
  }
  let top = 0
  while (top < height && !rowShows(top)) top += 1
  if (top === height) return null
  let bottom = height - 1
  while (!rowShows(bottom)) bottom -= 1
  let left = width
  let right = -1
  for (let y = top; y <= bottom; y += 1) {
    for (let x = 0; x < left; x += 1)
      if (shows(x, y)) {
        left = x
        break
      }
    for (let x = width - 1; x > right; x -= 1)
      if (shows(x, y)) {
        right = x
        break
      }
  }
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}
