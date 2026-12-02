import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { SLIDER_TRACK, type GestureProps } from './styles'

export type SliderTrackProps = GestureProps & {
  children: ReactNode
  className?: string
}

/**
 * Opens a gesture on a press and closes it wherever the press ends, by the function in hand now:
 * a field greyed meanwhile, or a release over a box that no longer takes pointers, still closes
 * it. A bar's track and a row's box (`SliderBox`) open theirs the same way.
 */
export function holdGesture({ onGestureStart, onGestureEnd }: GestureProps): void {
  onGestureStart?.()
  if (!onGestureEnd) return
  const close = (): void => {
    window.removeEventListener('pointerup', close, true)
    window.removeEventListener('pointercancel', close, true)
    onGestureEnd()
  }
  window.addEventListener('pointerup', close, true)
  window.addEventListener('pointercancel', close, true)
}

/**
 * The box a bar slider's gesture is opened and closed on — never a handle, whose focus and blur
 * do not bracket a drag. A handle covers this box entirely, so the press reaches here either way.
 */
export function SliderTrack({
  children,
  className,
  onGestureStart,
  onGestureEnd,
}: SliderTrackProps) {
  return (
    <div
      className={cn(SLIDER_TRACK, className)}
      onPointerDown={() => holdGesture({ onGestureStart, onGestureEnd })}
    >
      {children}
    </div>
  )
}
