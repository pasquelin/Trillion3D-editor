import { vi } from 'vitest'
import { decodePng, encodePng } from '@shared/domain/png'

/**
 * The browser's off-screen canvas as far as the editor draws with one — fills, pixels put, a
 * picture drawn (at its size, or scaled to the nearest pixel, as smoothing off draws), a PNG
 * encoded, a PNG decoded into a bitmap, resized or not —, in software, for node and jsdom, which
 * have none. `stubOffscreenCanvas` puts it on the global scope; `vi.unstubAllGlobals` takes it
 * back.
 */

/** What a 2D context draws from, or puts: its size and straight RGBA pixels. */
type Drawn = { width: number; height: number; data: Uint8ClampedArray }

class FakeImageData implements Drawn {
  constructor(
    readonly data: Uint8ClampedArray,
    readonly width: number,
    readonly height: number,
  ) {}
}

/** A CSS colour as RGBA: `#rrggbb`, or black or white by name. */
function rgbaOf(style: string): [number, number, number, number] {
  if (style === 'white') return [255, 255, 255, 255]
  if (style === 'black') return [0, 0, 0, 255]
  const hex = /^#([0-9a-f]{6})$/i.exec(style)?.[1]
  if (!hex) throw new Error(`The fake canvas fills with #rrggbb, black or white, not ${style}`)
  const [r, g, b] = [0, 2, 4].map(at => parseInt(hex.slice(at, at + 2), 16))
  return [r ?? 0, g ?? 0, b ?? 0, 255]
}

class FakeContext {
  fillStyle = '#000000'
  imageSmoothingEnabled = true

  constructor(private readonly canvas: FakeOffscreenCanvas) {}

  /** The rows and columns of the canvas inside `x, y, width, height`, cut to its edges. */
  private clipped(x: number, y: number, width: number, height: number) {
    const { canvas } = this
    return {
      left: Math.max(0, x),
      right: Math.min(canvas.width, x + width),
      top: Math.max(0, y),
      bottom: Math.min(canvas.height, y + height),
    }
  }

  fillRect(x: number, y: number, width: number, height: number): void {
    const colour = new Uint32Array(Uint8ClampedArray.from(rgbaOf(this.fillStyle)).buffer)[0] ?? 0
    const words = new Uint32Array(this.canvas.data.buffer)
    const { left, right, top, bottom } = this.clipped(x, y, width, height)
    for (let row = top; row < bottom; row += 1)
      words.fill(colour, row * this.canvas.width + left, row * this.canvas.width + right)
  }

  /** Laid as it is, transparency included: what `putImageData` does. */
  putImageData(image: Drawn, x: number, y: number): void {
    const { left, right, top, bottom } = this.clipped(x, y, image.width, image.height)
    if (right <= left) return
    for (let row = top; row < bottom; row += 1) {
      const from = ((row - y) * image.width + (left - x)) * 4
      const to = (row * this.canvas.width + left) * 4
      this.canvas.data.set(image.data.subarray(from, from + (right - left) * 4), to)
    }
  }

  /** Over what is there (`source-over`), scaled to the nearest pixel. */
  drawImage(source: Drawn, x: number, y: number, width = source.width, height = source.height) {
    const { data, width: across } = this.canvas
    const { left, right, top, bottom } = this.clipped(x, y, width, height)
    for (let row = top; row < bottom; row += 1) {
      const sy = Math.min(source.height - 1, Math.floor(((row - y) * source.height) / height))
      for (let column = left; column < right; column += 1) {
        const sx = Math.min(source.width - 1, Math.floor(((column - x) * source.width) / width))
        const from = (sy * source.width + sx) * 4
        const at = (row * across + column) * 4
        const alpha = (source.data[from + 3] ?? 0) / 255
        for (let channel = 0; channel < 3; channel += 1)
          data[at + channel] =
            (source.data[from + channel] ?? 0) * alpha + (data[at + channel] ?? 0) * (1 - alpha)
        data[at + 3] = 255 * (alpha + ((data[at + 3] ?? 0) / 255) * (1 - alpha))
      }
    }
  }
}

class FakeOffscreenCanvas implements Drawn {
  readonly data: Uint8ClampedArray

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8ClampedArray(width * height * 4)
  }

  getContext(kind: string): FakeContext | null {
    return kind === '2d' ? new FakeContext(this) : null
  }

  async convertToBlob(): Promise<Blob> {
    const { width, height, data } = this
    return new Blob([encodePng({ width, height, pixels: data }).slice()], { type: 'image/png' })
  }
}

/**
 * A PNG's bitmap, decoded in script: what `drawImage` takes from `createImageBitmap` — resized to
 * the nearest pixel when the options ask for a size, as a picture decoded already reduced is.
 */
async function fakeImageBitmap(
  blob: Blob,
  { resizeWidth, resizeHeight }: ImageBitmapOptions = {},
): Promise<Drawn & { close: () => void }> {
  const { width, height, pixels } = decodePng(new Uint8Array(await blob.arrayBuffer()))
  const close = () => undefined
  if (!resizeWidth || !resizeHeight) return { width, height, data: pixels, close }
  const resized = new FakeOffscreenCanvas(resizeWidth, resizeHeight)
  resized
    .getContext('2d')
    ?.drawImage({ width, height, data: pixels }, 0, 0, resizeWidth, resizeHeight)
  return { width: resizeWidth, height: resizeHeight, data: resized.data, close }
}

export function stubOffscreenCanvas(): void {
  vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
  vi.stubGlobal('ImageData', FakeImageData)
  vi.stubGlobal('createImageBitmap', fakeImageBitmap)
}
