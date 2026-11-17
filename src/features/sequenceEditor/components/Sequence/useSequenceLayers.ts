import { useCallback, useEffect, useRef } from 'react'
import { paintOn } from '@/engines/core/canvas2d'
import { createFrameCoalesce } from '@/engines/core/frameCoalesce'
import type { Size } from '@/engines/core/geometry'
import { paintSequenceHead } from '@/engines/timeline/sequenceBandPainter'
import { useRepaintOnResize } from '@/hooks/useRepaintOnResize'
import { sequenceEditorViewOf, useSequenceEditor } from '@/stores/sequenceEditor'

/**
 * The two canvases of the band or of the curves (`SequenceLayers`). What they show goes on `under`,
 * through the `paint` this answers; the head has its own layer above, painted straight from the
 * store: it moves every frame of play, and neither the rows nor the curves under it are drawn again
 * for it, nor is any component rendered. `paintUnder` must be stable (`useRepaintOnResize`).
 */
export function useSequenceLayers(
  path: string,
  paintUnder: (context: CanvasRenderingContext2D, box: Size) => void,
) {
  const under = useRef<HTMLCanvasElement>(null)
  const head = useRef<HTMLCanvasElement>(null)
  /** What a gesture asks for, once a frame. */
  const frame = useRef(createFrameCoalesce())

  const paint = useCallback(() => paintOn(under.current, paintUnder), [paintUnder])
  const paintHead = useCallback(
    () =>
      paintOn(head.current, (context, box) => {
        const { playhead, viewport } = sequenceEditorViewOf(path)
        paintSequenceHead(context, playhead, viewport, box)
      }),
    [path],
  )
  const paintBoth = useCallback(() => {
    paint()
    paintHead()
  }, [paint, paintHead])

  useEffect(() => {
    paintHead()
    return useSequenceEditor.subscribe((state, before) => {
      const now = state.views[path]
      const was = before.views[path]
      if (now?.playhead !== was?.playhead || now?.viewport !== was?.viewport) paintHead()
    })
  }, [path, paintHead])

  // A gesture cut short by an unmount must not drop the head it ended on.
  useEffect(() => {
    const coalesce = frame.current
    return () => coalesce.flush()
  }, [])

  useRepaintOnResize(under, paintBoth)

  return { under, head, frame, paint }
}
