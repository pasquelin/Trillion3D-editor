import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { SLIDER_TRACK, type GestureProps } from './styles'

export type SliderTrackProps = GestureProps & {
  children: ReactNode
  className?: string
}

/**
 * The box a slider gesture is opened and closed on — never a handle, whose focus and blur do not
 * bracket a drag. A handle covers this box entirely, so the press reaches here either way, and a
 * range stacks TWO handles on one of these: only the track sees the whole gesture.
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
      onPointerDown={() => {
        onGestureStart?.()
        if (!onGestureEnd) return
        // Closed wherever the press ends, and by the function in hand now: a field greyed
        // meanwhile, or a release over a track that no longer takes pointers, still closes it.
        const close = (): void => {
          window.removeEventListener('pointerup', close, true)
          window.removeEventListener('pointercancel', close, true)
          onGestureEnd()
        }
        window.addEventListener('pointerup', close, true)
        window.addEventListener('pointercancel', close, true)
      }}
    >
      {children}
    </div>
  )
}
