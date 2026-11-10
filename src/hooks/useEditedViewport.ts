import { useSyncExternalStore } from 'react'
import type { Viewport } from '@/engine/viewport'
import { currentViewport, watchViewport } from '@/engine/viewportRegistry'

/**
 * The view of the level document `key` while it is the one the actions reach — its tab the edited
 * one —, null otherwise: what a mode builds on, never another tab's view taking its place.
 */
export function useEditedViewport(key: string): Viewport | null {
  const viewport = useSyncExternalStore(watchViewport, currentViewport)
  return viewport?.document === key ? viewport : null
}
