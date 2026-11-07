import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

/**
 * How many groups of a one-line bar have folded into its « ⋯ » menu: one more each time the bar
 * overflows once everything flexible has shrunk, one fewer once it has the room it overflowed by.
 *
 * Measured rather than set at a width: the words change with the language, and the width a bar
 * needs is only known once it has been laid out. Each fold remembers the width it needed, so the
 * bar does not unfold into an overflow and fold again on the next frame.
 */
export function useBarFolding(bar: RefObject<HTMLElement | null>, most: number): number {
  const [folded, setFolded] = useState(0)
  const needed = useRef<number[]>([])

  const measure = useCallback(() => {
    const node = bar.current
    if (!node) return
    setFolded(current => {
      if (node.scrollWidth > node.clientWidth + 1 && current < most) {
        needed.current[current] = node.scrollWidth
        return current + 1
      }
      const room = needed.current[current - 1]
      return current > 0 && room !== undefined && node.clientWidth >= room ? current - 1 : current
    })
  }, [bar, most])

  // After every render too: a longer path or a hidden zoom changes what the bar holds, not its
  // size, and the observer only hears the size.
  useLayoutEffect(measure)

  useEffect(() => {
    const node = bar.current
    if (!node) return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [bar, measure])

  return folded
}
