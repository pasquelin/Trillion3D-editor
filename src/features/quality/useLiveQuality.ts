import { useCallback, useEffect, useRef, useState } from 'react'
import { runQuietly } from '@/core/actions/registry'
import type { QualityState } from '@/engine/engineSettings'
import { watchViewport } from '@/engine/viewportRegistry'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { sameValues } from '@/helpers/objects'

/** Every group's levels with each setting they write: the same for the life of the engine. */
export type QualityLevels = NonNullable<QualityState['levels']>

/**
 * What the viewport draws now, read through `engine.quality` as an agent reads it: on mount, a
 * tick after every settings change (the viewport writes them on the world first), and whenever
 * the viewport comes or the size its image is drawn at moves with the frame budget. `null` while
 * no viewport answers.
 */
export function useLiveQuality(): { state: QualityState | null; levels: QualityLevels | null } {
  const [state, setState] = useState<QualityState | null>(null)
  const [levels, setLevels] = useState<QualityLevels | null>(null)
  const levelOpen = useLevelStore(store => store.level !== null)
  const reading = useRef(false)
  /** A change heard during a read: nothing polls any more, so it is read right after. */
  const again = useRef(false)
  /** Whether a level is open in a page that shows this: a read that ends later writes nothing. */
  const live = useRef(false)
  const shown = useRef('')
  const known = useRef(false)

  const read = useCallback(async () => {
    if (!live.current) return
    if (reading.current) {
      again.current = true
      return
    }
    reading.current = true
    try {
      // Refused with no world to read: the panel draws its empty state, at every refresh.
      const result = await runQuietly('engine.quality', { levels: !known.current })
      if (!live.current) return
      if (!result.ok) {
        shown.current = ''
        setState(null)
        return
      }
      const { levels: table, ...next } = result.data as QualityState // engine.quality answers `qualityState`
      if (table) {
        known.current = true
        setLevels(table)
      }
      const key = JSON.stringify(next)
      if (key === shown.current) return
      shown.current = key
      // The benchmark's answer stays the same object while it says the same: what reads it alone is
      // not worked out again each time the resolution drawn moves.
      setState(before =>
        before && sameValues(before.hardware, next.hardware)
          ? { ...next, hardware: before.hardware }
          : next,
      )
    } finally {
      reading.current = false
      if (again.current) {
        again.current = false
        void read()
      }
    }
  }, [])

  useEffect(() => {
    if (!levelOpen) {
      shown.current = ''
      setState(null)
      return
    }
    live.current = true
    void read()
    const soon = () => void setTimeout(() => void read(), 0)
    const offViewport = watchViewport(() => void read())
    const offLevel = useLevelStore.subscribe((next, before) => {
      if (next.level?.settings !== before.level?.settings) soon()
    })
    const offProject = useProjectStore.subscribe((next, before) => {
      if (next.project?.engine !== before.project?.engine) soon()
    })
    return () => {
      live.current = false
      offViewport()
      offLevel()
      offProject()
    }
  }, [levelOpen, read])

  return { state, levels }
}
