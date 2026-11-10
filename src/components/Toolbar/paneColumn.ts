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
export function useColumnWidth(): { holder: Holder; width: number | undefined } {
  const { holder, box } = useBarBox()
  return { holder, width: box?.width }
}

/** A ref callback for a `contents` box whose first child is the bar measured. */
type Holder = (node: HTMLElement | null) => (() => void) | undefined

/** A bar as drawn: its width, and how far down its pane it ends, CSS pixels. */
type BarBox = { width: number; bottom: number }

/**
 * A bar's box, followed as it wraps: the column's width (`useColumnWidth`), or the snap bar's
 * bottom edge, which the quad layout's top names start under. `holder` as above; the box is
 * undefined until the bar mounts.
 */
export function useBarBox(): { holder: Holder; box: BarBox | undefined } {
  const [box, setBox] = useState<BarBox | undefined>(undefined)
  const holder = useCallback((node: HTMLElement | null) => {
    const bar = node?.firstElementChild
    if (!(bar instanceof HTMLElement)) return undefined
    const observer = new ResizeObserver(() => {
      const { width, height } = bar.getBoundingClientRect()
      setBox({ width, bottom: bar.offsetTop + height })
    })
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])
  return { holder, box }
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
