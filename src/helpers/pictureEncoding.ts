/**
 * A canvas drawn off screen, as the bytes of a PNG — encoded by the browser: a picture built and
 * encoded in script froze the page for seconds at 8192².
 */
export async function pngOf(canvas: OffscreenCanvas): Promise<Uint8Array<ArrayBuffer>> {
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

/** An off-screen canvas of `width` × `height` and its 2D context, transparent. */
export function drawingOf(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The picture could not be drawn')
  return { canvas, context }
}

/** A new picture's PNG, one colour edge to edge — or nothing at all. */
export async function filledPng(
  width: number,
  height: number,
  color: string | null,
): Promise<Uint8Array<ArrayBuffer>> {
  const { canvas, context } = drawingOf(width, height)
  if (color !== null) {
    context.fillStyle = color
    context.fillRect(0, 0, width, height)
  }
  return pngOf(canvas)
}

/** The quality a JPEG or a WebP is encoded at when none is asked: an export's, a model image's. */
export const LOSSY_QUALITY = 0.9
