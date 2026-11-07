import { useLayoutEffect, useState, type RefObject } from 'react'

/**
 * What the width of `host` gives (`read`), read again as it is resized.
 *
 * Measured in a LAYOUT effect, and read off the element rather than waited for: a resize observer
 * delivers on the frame after `observe`, which is one paint laid out for the wrong width. A reading
 * `same` as the one held keeps it, so a resize that changes nothing re-renders nothing.
 *
 * A new `read` or `same` reads again: keep them stable, `read` on what it depends on.
 */
export function useWidthReading<T>(
  host: RefObject<HTMLElement | null>,
  enabled: boolean,
  initial: () => T,
  read: (width: number) => T,
  same: (held: T, next: T) => boolean,
): T {
  const [reading, setReading] = useState(initial)

  useLayoutEffect(() => {
    const element = host.current
    if (!element || !enabled) return

    const apply = (width: number): void => {
      const next = read(width)
      setReading(held => (same(held, next) ? held : next))
    }

    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width
      if (width !== undefined) apply(width)
    })

    observer.observe(element)
    apply(element.clientWidth)

    return () => observer.disconnect()
  }, [host, enabled, read, same])

  return reading
}
