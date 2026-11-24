import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

/** How far past the edge a row counts as seen: its picture is ready as it scrolls in. */
const AHEAD = '120px'

/** How far past the edge of what scrolls them property lines count as seen: a whole view above
 *  and below, so that no scroll short of a jump reaches one still empty. */
const LINES_AHEAD = '100% 0px'

/** The marker to put in the box, and whether the box has been seen. */
type Seen = [marker: RefObject<HTMLSpanElement | null>, seen: boolean]

/** The overflows that make a box scroll what it holds. */
const SCROLLS: ReadonlySet<string> = new Set(['auto', 'scroll'])

/**
 * The nearest box above `box` that scrolls it, null for the page's own: looked up once into
 * `kept` (undefined till then), since it does not change while the box is mounted, and the walk
 * reads the style of every box above — at each draw while unseen, some 72 groups at a letter typed
 * in the search.
 */
function scrollerOf(box: Element, kept: RefObject<Element | null | undefined>): Element | null {
  if (kept.current !== undefined) return kept.current
  let at = box.parentElement
  while (at && !SCROLLS.has(getComputedStyle(at).overflowY)) at = at.parentElement
  kept.current = at
  return at
}

/**
 * Whether `box` stands within one view of `scroller`, what scrolls it (the window's, for null),
 * above or below it. Never for a box with no size: no layout has placed it, and the observer tells
 * once one has.
 */
function withinAView(box: Element, scroller: Element | null): boolean {
  const { top, bottom, width, height } = box.getBoundingClientRect()
  if (width === 0 && height === 0) return false
  const view = scroller?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight }
  const reach = view.bottom - view.top
  return bottom >= view.top - reach && top <= view.bottom + reach
}

/**
 * Whether the box holding a marker has been on screen yet, and the marker to put inside it. The
 * marker is hidden, so it takes no room and moves nothing; the box it sits in is what is watched,
 * clipped by whatever scrolls it. It stays seen once it has been: a picture drawn is kept. Where
 * the browser has no `IntersectionObserver` it counts as seen at once.
 *
 * `lines`, for property lines, whose room must never show empty: watched within the box that
 * scrolls them, a whole view ahead (a margin of the window's own stops at that box's edge), and,
 * at each draw of its own while unseen — a search's every letter draws them all —, one standing
 * there already is seen before the browser paints; moved there by what does not draw it (a section
 * folded above, the panel resized), it is seen at the observer's report, a frame later.
 */
export function useSeenParent({ lines = false }: { lines?: boolean } = {}): Seen {
  const marker = useRef<HTMLSpanElement | null>(null)
  // Looked up by `lines` alone: the other boxes are watched within the window's view.
  const scroller = useRef<Element | null | undefined>(undefined)
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')
  // At every draw, not on a change of its own: what moves the box is drawn elsewhere.
  useLayoutEffect(() => {
    const box = marker.current?.parentElement
    if (lines && !seen && box && withinAView(box, scrollerOf(box, scroller))) setSeen(true)
  })
  useEffect(() => {
    const box = marker.current?.parentElement
    if (seen || !box) return
    const watcher = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) setSeen(true)
      },
      lines ? { root: scrollerOf(box, scroller), rootMargin: LINES_AHEAD } : { rootMargin: AHEAD },
    )
    watcher.observe(box)
    return () => {
      watcher.disconnect()
      // Let go of with the watcher: of no use once seen, nor once the box is gone.
      scroller.current = undefined
    }
  }, [lines, seen])
  return [marker, seen]
}
