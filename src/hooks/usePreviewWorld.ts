import { useEffect, useState, type DependencyList, type RefObject } from 'react'
import { messageOf } from '@shared/guards'
import { loadEngine, type Engine } from '@/engine/loadEngine'
import { writeLog } from '@/stores/editor'
import { useLatest } from './useLatest'

export type PreviewStatus = 'starting' | 'ready' | 'unsupported' | 'failed'

/** What a preview tab's world answers to: drawn at its canvas's new size, and let go. */
type PreviewWorld = { resize(): void; dispose(): void }

/**
 * How long a tab put behind another keeps its world: a glance at the other tab and back finds it
 * as it was, and past that its allocations (sessions, shadow maps, targets) are given back.
 */
const BEHIND_MS = 10_000

/**
 * A preview tab's world on its canvas — a particle system's, a character's, a material's. Opened
 * once WebGPU and the engine are there and the canvas has a size: the engine refuses to open a
 * world on a canvas still being laid out, and never tries again. Drawn at the canvas's size as
 * the layout changes it. Let go when the tab closes or has stayed behind a while, since every
 * world allocates its own on the engine's one device; the tab shown again opens another. `deps`
 * are what makes it another world.
 */
export function usePreviewWorld<P extends PreviewWorld>(
  canvas: RefObject<HTMLCanvasElement | null>,
  open: (engine: Engine, canvas: HTMLCanvasElement) => P,
  deps: DependencyList,
): { preview: P | null; status: PreviewStatus } {
  const [preview, setPreview] = useState<P | null>(null)
  const [status, setStatus] = useState<PreviewStatus>('starting')
  const opener = useLatest(open)

  useEffect(() => {
    const target = canvas.current
    if (!target) return
    if (!('gpu' in navigator)) {
      setStatus('unsupported')
      return
    }
    let engine: Engine | null = null
    let made: P | null = null
    let gone = false
    let behind: ReturnType<typeof setTimeout> | null = null
    const letGo = () => {
      behind = null
      made?.dispose()
      made = null
      setPreview(null)
      setStatus('starting')
    }
    const follow = () => {
      if (gone || !engine) return
      // A tab behind another holds its canvas out of the page, or at no size.
      if (!target.isConnected || target.clientWidth === 0 || target.clientHeight === 0) {
        if (made && !behind) behind = setTimeout(letGo, BEHIND_MS)
        return
      }
      if (behind) clearTimeout(behind)
      behind = null
      if (made) return made.resize()
      made = opener.current(engine, target)
      made.resize()
      setPreview(made)
      setStatus('ready')
    }
    const observer = new ResizeObserver(follow)
    observer.observe(target)
    loadEngine()
      .then(loaded => {
        engine = loaded
        follow()
      })
      .catch(error => {
        writeLog('error', 'engine', messageOf(error))
        if (!gone) setStatus('failed')
      })
    return () => {
      gone = true
      observer.disconnect()
      if (behind) clearTimeout(behind)
      made?.dispose()
      setPreview(null)
      setStatus('starting')
    }
  }, [canvas, opener, ...deps])

  return { preview, status }
}
