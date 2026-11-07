import { useEffect, type RefObject } from 'react'
import { layoutDocuments } from '../documents'

/**
 * Lays the centre's tabs out in the very frame its size changes. Dockview answers a new size a
 * frame later (`requestAnimationFrame` in its `watchElementResize`): meanwhile a column closed
 * shows the centre grown, and the tabs and the canvas still at their old width. Asked from the
 * observer itself, all land together; Dockview's own layout, a frame on, changes nothing.
 */
export function useDockWithSize(host: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = host.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const { width, height } = entry.contentRect
      // A hidden box measures nothing: its groups keep the sizes they were given.
      if (width > 0 && height > 0) layoutDocuments(width, height)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [host])
}
