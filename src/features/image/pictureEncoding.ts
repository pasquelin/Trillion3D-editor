/**
 * A new picture's PNG, one colour edge to edge — or nothing at all: filled and encoded by the
 * browser, where building it in script cost half a gigabyte and seconds at 8192².
 */
export async function filledPng(
  width: number,
  height: number,
  color: string | null,
): Promise<Uint8Array<ArrayBuffer>> {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The picture could not be drawn')
  if (color !== null) {
    context.fillStyle = color
    context.fillRect(0, 0, width, height)
  }
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

/** The quality a JPEG or a WebP is encoded at when none is asked: an export's, a model image's. */
export const LOSSY_QUALITY = 0.9
