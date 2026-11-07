import { useCallback, type RefObject } from 'react'
import { sameOrder } from '@shared/collections'
import { useSettings } from '@/stores/appearance'
import { useWidthReading } from './useWidthReading'

/**
 * The columns a list `width` rem wide shows beside its names (`TreeColumns.tsx`): as many as leave
 * the name `nameRem`, taken in the order they give way last (`keptLongest`, only those wanted),
 * drawn in `order`.
 */
export function columnsThatFit<K extends string>(
  width: number,
  nameRem: number,
  keptLongest: readonly K[],
  remOf: Readonly<Record<K, number>>,
  order: readonly K[],
): K[] {
  let room = width - nameRem
  const kept = new Set<K>()
  for (const column of keptLongest) {
    if (room < remOf[column]) break
    room -= remOf[column]
    kept.add(column)
  }
  return order.filter(column => kept.has(column))
}

/** One rem at the reading size `scale`, in pixels: the unit column widths are drawn in. */
const remPixels = (scale: number): number =>
  (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) * scale

/**
 * The columns the list in `host` has room for, `fit` reading its width in rem — measured again as
 * the panel is resized (a dock dragged down to a strip) and as the reading size changes, read off
 * the setting rather than the style it publishes, which no resize announces. No frame is drawn
 * with columns that do not fit (`useWidthReading`); the same columns keep the same array, so a
 * drag of the dock's edge redraws the rows only when one comes or goes. Keep `fit` stable.
 */
export function useColumnsThatFit<K extends string>(
  host: RefObject<HTMLElement | null>,
  enabled: boolean,
  fit: (width: number) => readonly K[],
): readonly K[] {
  const fontScale = useSettings(state => state.settings.appearance.fontScale)
  const read = useCallback((pixels: number) => fit(pixels / remPixels(fontScale)), [fit, fontScale])
  return useWidthReading(host, enabled, () => fit(Number.POSITIVE_INFINITY), read, sameOrder)
}
