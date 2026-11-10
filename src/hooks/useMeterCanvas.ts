import { useCallback, useRef } from 'react'
import { paintOn } from '@/engines/core/canvas2d'
import type { Size } from '@/engines/core/geometry'
import { useFrameLoop } from './useFrameLoop'
import { useRepaintOnResize } from './useRepaintOnResize'

/**
 * The canvas of a live audio reading: it repaints on resize, and on every frame while `playing`
 * after `advance` has taken the new reading. `draw` and `advance` must be stable (`useCallback`),
 * or the frame loop restarts on every render. `paint` is returned for the caller's own repaints.
 */
export function useMeterCanvas(
  playing: boolean,
  draw: (context: CanvasRenderingContext2D, box: Size) => void,
  advance: (seconds: number) => void,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const paint = useCallback((): void => {
    paintOn(canvasRef.current, draw)
  }, [draw])

  useFrameLoop(
    playing,
    useCallback(
      (seconds: number) => {
        advance(seconds)
        paint()
      },
      [advance, paint],
    ),
  )

  useRepaintOnResize(canvasRef, paint)

  return { canvasRef, paint }
}
