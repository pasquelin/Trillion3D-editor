import { useEffect, useState } from 'react'
import { currentViewport, watchViewport } from '@/engine/viewportRegistry'

/** How often the chain is asked again while frames are drawn: the built world lands after a scene. */
const ASKED_EVERY_MS = 500

/**
 * The HLOD levels the actor `id` has a stand-in at in the chain the edit view draws now
 * (`hlodLevelsOf`), asked again as the view draws, at most every half second; none without a view
 * or an actor.
 */
export function useStandIns(id: string | null): readonly number[] {
  const [levels, setLevels] = useState<readonly number[]>([])

  useEffect(() => {
    if (id === null) return
    let asked = 0
    let stopFrames = () => {}
    const ask = () => {
      const found = currentViewport()?.hlodLevelsOf(id) ?? []
      setLevels(held => (held.join() === found.join() ? held : found))
    }
    const follow = () => {
      stopFrames()
      ask()
      stopFrames =
        currentViewport()?.world.onFrame(() => {
          const now = performance.now()
          if (now - asked < ASKED_EVERY_MS) return
          asked = now
          ask()
        }) ?? (() => {})
    }
    follow()
    const stopViewport = watchViewport(follow)
    return () => {
      stopViewport()
      stopFrames()
    }
  }, [id])

  return id === null ? [] : levels
}
