import { useCallback, useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'
import { greyed } from './fieldDisabled'
import { PropertyLine } from './PropertyLine'
import { ResetButton } from './ResetButton'
import { windowFieldHandle } from './scHandle'
import { beginEditGesture, endEditGesture } from '@/core/gesture'
import { paintOn } from '@/engines/core/canvas2d'
import { memoPalette, rootColour } from '@/engines/core/palette'
import { cn } from '@/helpers/cn'
import { useRepaintOnResize } from '@/hooks/useRepaintOnResize'
import type { CurvePoint } from '@/model/curve'
import {
  hitPoint,
  insertPoint,
  movePoint,
  pointAt,
  removePoint,
  sortedPoints,
  topOf,
  xOf,
  yOf,
  type CurveBox,
} from './curveGeometry'

const PAD = 6

const readPalette = memoPalette(() => ({
  background: rootColour('--color-surface'),
  grid: rootColour('--color-border'),
  curve: rootColour('--color-accent'),
  point: rootColour('--color-text'),
}))

type CurveFieldProps = {
  label: string
  /** Tooltip attributes already resolved, worn by the label. */
  hint?: Record<string, string>
  /** Waiting on another option: greyed as the shared fields are, taking no change. */
  disabled?: boolean
  points: readonly CurvePoint[]
  onChange: (points: CurvePoint[]) => void
  onReset?: () => void
  scId: string
  /** The value at the top edge, for a curve held to 0..top; absent, room above its highest point. */
  top?: number
}

/**
 * A curve, drawn as a curve editor draws a float curve: points joined by straight lines, dragged to
 * change, a double-click on the line adding one and on a point removing it. Shared by the particles
 * (a multiplier over the loop, the line at 1 the value unchanged), the foliage and the image
 * editor's Curves (tones in to tones out, held to the square with `top`).
 */
export function CurveField({
  label,
  hint,
  disabled,
  points,
  onChange,
  onReset,
  scId,
  top,
}: CurveFieldProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const held = useRef(points)
  const dragged = useRef<number | null>(null)
  held.current = points

  const boxOf = useCallback(
    (width: number, height: number): CurveBox => {
      return { width, height, pad: PAD, top: top ?? topOf(held.current) }
    },
    [top],
  )

  const paint = useCallback(() => {
    paintOn(canvas.current, (context, size) => {
      const palette = readPalette()
      const box = boxOf(size.width, size.height)
      const sorted = sortedPoints(held.current)
      context.fillStyle = palette.background
      context.fillRect(0, 0, size.width, size.height)
      context.strokeStyle = palette.grid
      context.lineWidth = 1
      for (const value of [0, 1, box.top]) {
        context.beginPath()
        context.moveTo(box.pad, yOf(value, box))
        context.lineTo(size.width - box.pad, yOf(value, box))
        context.stroke()
      }
      context.strokeStyle = palette.curve
      context.lineWidth = 2
      context.beginPath()
      sorted.forEach((point, at) => {
        const x = xOf(point.t, box)
        const y = yOf(point.value, box)
        if (at === 0) {
          context.moveTo(box.pad, y)
          context.lineTo(x, y)
        } else context.lineTo(x, y)
      })
      const last = sorted[sorted.length - 1]
      if (last) context.lineTo(size.width - box.pad, yOf(last.value, box))
      context.stroke()
      context.fillStyle = palette.point
      for (const point of sorted) {
        context.beginPath()
        context.arc(xOf(point.t, box), yOf(point.value, box), 3.5, 0, Math.PI * 2)
        context.fill()
      }
    })
  }, [boxOf])

  useRepaintOnResize(canvas, paint)
  useEffect(paint, [paint, points])

  const local = (event: MouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      box: boxOf(rect.width, rect.height),
    }
  }

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return
    const { x, y, box } = local(event)
    const at = hitPoint(sortedPoints(held.current), x, y, box)
    if (at < 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragged.current = at
    beginEditGesture()
  }

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const at = dragged.current
    if (at === null) return
    const { x, y, box } = local(event)
    onChange(movePoint(held.current, at, pointAt(x, y, box)))
  }

  const finish = () => {
    if (dragged.current === null) return
    dragged.current = null
    endEditGesture()
  }

  const onDoubleClick = (event: MouseEvent<HTMLCanvasElement>) => {
    if (disabled) return
    const { x, y, box } = local(event)
    const at = hitPoint(sortedPoints(held.current), x, y, box)
    onChange(
      at >= 0 ? removePoint(held.current, at) : insertPoint(held.current, pointAt(x, y, box)),
    )
  }

  const grey = greyed(!!disabled, hint)
  return (
    <PropertyLine
      label={label}
      root="div"
      hint={hint}
      actions={<ResetButton onReset={disabled ? undefined : onReset} />}
    >
      <canvas
        ref={canvas}
        data-sc={windowFieldHandle(scId)}
        aria-label={label}
        {...grey}
        className={cn(
          'border-border h-20 min-w-0 flex-1 rounded-(--radius-sc-sm) border',
          grey.className ?? 'cursor-crosshair',
        )}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onDoubleClick={onDoubleClick}
      />
    </PropertyLine>
  )
}
