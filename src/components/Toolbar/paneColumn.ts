import { useCallback, useState, type CSSProperties } from 'react'

/**
 * How wide a pane's tool column is drawn, followed as it changes: on a pane shorter than the
 * column it wraps into a second one, and the bar laid beside it (`PANE_TOOLBAR_ASIDE`) has to
 * start past that. Measured rather than computed — how many columns the wrap makes is the layout's
 * answer. The level's viewport and the picture both read it here, so the two cannot drift.
 *
 * `holder` goes on a `contents` box whose first child is the column's bar: a ref callback rather
 * than an object, so a column that mounts after its pane (the viewport waits for the engine) is
 * still measured, and its observer goes with it. The width is undefined until then.
 */
export function useColumnWidth(): {
  holder: (node: HTMLElement | null) => (() => void) | undefined
  width: number | undefined
} {
  const [width, setWidth] = useState<number | undefined>(undefined)
  const holder = useCallback((node: HTMLElement | null) => {
    const bar = node?.firstElementChild
    if (!bar) return undefined
    const observer = new ResizeObserver(() => setWidth(bar.getBoundingClientRect().width))
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])
  return { holder, width }
}

/**
 * Where a bar laid beside the measured column starts, and how wide it may grow: past the column by
 * the pane's own inset (`0.5rem` on each side of it), its far edge keeping that inset too. `inset`
 * is what the picture's rulers take before the column, which the bar's margin already clears: its
 * width gives it up too, measured or not — before the column is, the bar stands on the gauge
 * `PANE_TOOLBAR_ASIDE` gives it, and only its width needs saying.
 */
export function besideColumn(width: number | undefined, inset = 0): CSSProperties | undefined {
  if (width === undefined)
    return inset === 0
      ? undefined
      : { maxWidth: `calc(100% - var(--sc-pane-aside) - ${inset}px - 0.5rem)` }
  return {
    insetInlineStart: `calc(${width}px + 1rem)`,
    maxWidth: `calc(100% - ${width + inset}px - 1.5rem)`,
  }
}
