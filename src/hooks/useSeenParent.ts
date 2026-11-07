import { useEffect, useRef, useState, type RefObject } from 'react'

/** How far past the edge a row counts as seen: its picture is ready as it scrolls in. */
const AHEAD = '120px'

/**
 * Whether the box holding a marker has been on screen yet, and the marker to put inside it. The
 * marker is hidden, so it takes no room and moves nothing; the box it sits in is what is watched,
 * clipped by whatever scrolls it. It stays seen once it has been: a picture drawn is kept. Where
 * the browser has no `IntersectionObserver` it counts as seen at once.
 */
export function useSeenParent(): [marker: RefObject<HTMLSpanElement | null>, seen: boolean] {
  const marker = useRef<HTMLSpanElement | null>(null)
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const box = marker.current?.parentElement
    if (seen || !box) return
    const watcher = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) setSeen(true)
      },
      { rootMargin: AHEAD },
    )
    watcher.observe(box)
    return () => watcher.disconnect()
  }, [seen])
  return [marker, seen]
}
