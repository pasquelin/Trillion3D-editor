import { aiRoleId, type AiRoleId } from '@shared/domain/aiRole'
import type { RgbaImage } from '@shared/domain/png'
import type { CanvasSelection } from '@/engines/canvas/canvasSelection'
import type { Rect } from '@/engines/canvas/canvasState'
import { cellsOfSelection, cellsOver } from '@/engines/canvas/selectionOps'
import type { Size } from '@/engines/core/geometry'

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

/** An opaque grey picture of `size`, each pixel's grey `level(x, y)`: what a model reads a mask as. */
function greyPicture(size: Size, level: (x: number, y: number) => number): RgbaImage {
  const { width, height } = size
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const grey = level(x, y)
      const at = (y * width + x) * 4
      pixels[at] = grey
      pixels[at + 1] = grey
      pixels[at + 2] = grey
      pixels[at + 3] = 255
    }
  }
  return { width, height, pixels }
}

/**
 * Regenerate's mask: the selection over the whole picture, white where it takes a pixel whole,
 * black where it leaves it out, and the greys of a feathered or anti-aliased edge in between — the
 * model blends there as a stroke fades along it. Read off the selection's cells (`cellsOfSelection`),
 * one per pixel up to their cap, past which each cell covers a few pixels.
 */
export function selectionMask(selection: CanvasSelection, size: Size): RgbaImage {
  const cells = cellsOfSelection(selection, size)
  const grid = cellsOver(size)
  if (!cells || !grid) return greyPicture(size, () => 0)
  const columnOf = (x: number) =>
    Math.min(grid.width - 1, Math.floor((x * grid.width) / size.width))
  const rowOf = (y: number) =>
    Math.min(grid.height - 1, Math.floor((y * grid.height) / size.height))
  return greyPicture(size, (x, y) => cells[rowOf(y) * grid.width + columnOf(x)] ?? 0)
}

/**
 * Extend's mask over the grown picture (`grownSize`): white over the border the margins added,
 * which the model paints, black over the picture as it was, which it keeps.
 */
export function borderMask(size: Size, margins: Margins): RgbaImage {
  const inside = (x: number, y: number): boolean =>
    x >= margins.left &&
    y >= margins.top &&
    x < margins.left + size.width &&
    y < margins.top + size.height
  return greyPicture(grownSize(size, margins), (x, y) => (inside(x, y) ? 0 : 255))
}
