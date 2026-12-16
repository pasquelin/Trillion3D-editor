import { useEffect, useLayoutEffect, type RefObject } from 'react'
import { layoutDocuments } from '../documents'

/**
 * Lays the centre's tabs out in the very frame its size changes. Dockview answers a new size a
 * frame later (`requestAnimationFrame` in its `watchElementResize`): meanwhile a column closed
 * shows the centre grown, and the tabs and the canvas still at their old width. Asked from the
 * observer itself, all land together; Dockview's own layout, a frame on, changes nothing.
 *
 * `arrangement` is what of the panels round the centre sizes it, changed by a commit of the
 * chassis — its panels declared, a view settled: laid out again after that commit, before the
 * frame is drawn. The observer alone came too late at the editor's start: Dockview, made in the
 * chassis' first commit, took the centre's height before its band was declared, and the empty
 * centre's message drew a frame at that height, then moved up — a layout shift.
 */
export function useDockWithSize(host: RefObject<HTMLElement | null>, arrangement?: unknown): void {
  useEffect(() => {
    const element = host.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) layOut(entry.contentRect.width, entry.contentRect.height)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [host])

  useLayoutEffect(() => {
    const element = host.current
    if (element) layOut(element.clientWidth, element.clientHeight)
  }, [host, arrangement])
}

/** A hidden box measures nothing: its groups keep the sizes they were given. */
function layOut(width: number, height: number): void {
  if (width > 0 && height > 0) layoutDocuments(width, height)
}
