import { pictureUrlOf, usePictureInputs } from './thumbnails'
import { useProjectUrlsReady } from './useProjectFileUrl'

/**
 * The Content Browser's picture of one file (`pictureUrlOf`), for a surface that shows it outside
 * the browser's lists — the file a slot holds, a row of a menu, a tile of the picker, a foliage
 * palette row and its model: drawn by the same renderer, kept in the same cache, asked again once
 * the file is written. Undefined while it is drawn, or for a file with none.
 */
export function useThumbnail(path: string): string | undefined {
  const ready = useProjectUrlsReady()
  usePictureInputs(path)
  return ready && path ? pictureUrlOf(path) : undefined
}
