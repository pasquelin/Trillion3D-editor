import { aiRoleId, type AiRoleId } from '@shared/domain/aiRole'
import type { RgbaImage } from '@shared/domain/png'
import type { CanvasSelection } from '@/engines/canvas/canvasSelection'
import type { Rect } from '@/engines/canvas/canvasState'
import { cellsOfSelection, cellsOver } from '@/engines/canvas/selectionOps'
import type { Size } from '@/engines/core/geometry'
import { drawingOf, imageDataOf, pngOf } from '@/helpers/pictureEncoding'

/**
 * The image editor's model edits — AI Desktop Studio's `AI_EDITS`: what each one asks a model to
 * do with the open picture, and what it hands it besides the picture. Declared rather than
 * branched, and no model named: the operation reaches for the one chosen for it in the Generator.
 */
export type AiEdit = 'regenerate' | 'extend' | 'cutout' | 'upscale' | 'vectorize'

/** In the order the Image menu lists them. */
export const AI_EDIT_IDS: readonly AiEdit[] = [
  'regenerate',
  'extend',
  'cutout',
  'upscale',
  'vectorize',
]

type AiEditSpec = {
  /** The operation it runs, whose chosen model it reaches for. */
  role: AiRoleId
  /**
   * What its mask is drawn from — white where the model repaints: the selection (Regenerate), the
   * border the canvas grew by (Extend); none for an edit of the whole picture.
   */
  mask: 'selection' | 'border' | null
  /**
   * Whether the picture is resampled to the result's size as the result lands: an upscale's more
   * pixels would otherwise be shrunk back into the picture they came from.
   */
  grows: boolean
}

export const AI_EDITS: Readonly<Record<AiEdit, AiEditSpec>> = {
  regenerate: { role: aiRoleId('image', 'inpaint'), mask: 'selection', grows: false },
  extend: { role: aiRoleId('image', 'outpaint'), mask: 'border', grows: false },
  cutout: { role: aiRoleId('retouch', 'cutout'), mask: null, grows: false },
  upscale: { role: aiRoleId('retouch', 'upscale'), mask: null, grows: true },
  vectorize: { role: aiRoleId('retouch', 'vectorize'), mask: null, grows: false },
}

/** How far Extend grows each side of the picture, in its pixels. */
export type Margins = { top: number; right: number; bottom: number; left: number }

/** The size of the picture grown by `margins`. */
export const grownSize = (size: Size, margins: Margins): Size => ({
  width: size.width + margins.left + margins.right,
  height: size.height + margins.top + margins.bottom,
})

/**
 * The frame the picture is cut to so it grows by `margins` — a rectangle of the picture as it
 * stands, reaching past its edges: the crop's own move (`cropKeeping`), which keeps every layer
 * where it is seen and gives the frame back on ⌘Z.
 */
export const grownFrame = (size: Size, margins: Margins): Rect => ({
  x: -margins.left,
  y: -margins.top,
  ...grownSize(size, margins),
})

/**
 * Regenerate's mask, as a PNG: the selection over the whole picture, white where it takes a pixel
 * whole, black where it leaves it out, and the greys of a feathered or anti-aliased edge in
 * between — the model blends there as a stroke fades along it. Its cells (`cellsOfSelection`, one
 * per pixel up to their cap, past which each cell covers a few pixels) laid as a picture of their
 * grid, drawn over the whole picture by the browser, unsmoothed.
 */
export async function selectionMaskPng(
  selection: CanvasSelection,
  size: Size,
): Promise<Uint8Array<ArrayBuffer>> {
  const { canvas, context } = drawingOf(size.width, size.height)
  context.fillStyle = '#000000'
  context.fillRect(0, 0, size.width, size.height)
  const cells = cellsOfSelection(selection, size)
  const grid = cellsOver(size)
  if (cells && grid) {
    const pixels = new Uint8ClampedArray(grid.width * grid.height * 4)
    for (let at = 0; at < cells.length; at += 1) {
      const grey = cells[at] ?? 0
      pixels[at * 4] = grey
      pixels[at * 4 + 1] = grey
      pixels[at * 4 + 2] = grey
      pixels[at * 4 + 3] = 255
    }
    const laid = drawingOf(grid.width, grid.height)
    laid.context.putImageData(new ImageData(pixels, grid.width, grid.height), 0, 0)
    context.imageSmoothingEnabled = false
    context.drawImage(laid.canvas, 0, 0, size.width, size.height)
  }
  return pngOf(canvas)
}

/**
 * Extend's mask over the grown picture (`grownSize`), as a PNG: white over the border the margins
 * added, which the model paints, black over the picture as it was, which it keeps — two fills.
 */
export async function borderMaskPng(
  size: Size,
  margins: Margins,
): Promise<Uint8Array<ArrayBuffer>> {
  const grown = grownSize(size, margins)
  const { canvas, context } = drawingOf(grown.width, grown.height)
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, grown.width, grown.height)
  context.fillStyle = '#000000'
  context.fillRect(margins.left, margins.top, size.width, size.height)
  return pngOf(canvas)
}

/**
 * The picture Extend hands the model, as a PNG: its flattened pixels `flat` laid on a transparent
 * picture grown by `margins`, encoded once — composed off the canvas, which grows only once
 * everything else is done.
 */
export function grownPng(flat: RgbaImage, margins: Margins): Promise<Uint8Array<ArrayBuffer>> {
  const grown = grownSize(flat, margins)
  const { canvas, context } = drawingOf(grown.width, grown.height)
  context.putImageData(imageDataOf(flat), margins.left, margins.top)
  return pngOf(canvas)
}
