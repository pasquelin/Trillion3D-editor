import { create } from 'zustand'
import type { LogEntry, LogLevel, LogTopic } from '@/stores/editor'

/** What the Output Log narrows by. Empty lists mean "no filter", not "nothing". */
type LogFilter = { levels: LogLevel[]; topics: LogTopic[] }

type LogFilterState = LogFilter & {
  /**
   * The Output Log's search, held here because it is typed in the panel's title row and read by
   * its body. The status line's flyout has no search, and reads none.
   */
  query: string
  setFilters: (filters: Partial<LogFilter & { query: string }>) => void
}

/**
 * The filters, outside the list: ADS keeps them in its journal store because the panel is
 * unmounted whenever its flyout is closed, and filters that reset on every open are filters
 * nobody would set twice. The Output Log and the status line's flyout share them.
 */
export const useLogFilters = create<LogFilterState>()(set => ({
  levels: [],
  topics: [],
  query: '',
  // One write for both axes: one click, one render.
  setFilters: filters => set(filters),
}))

/**
 * What the list draws once its filters and the Output Log's search have had their say.
 *
 * NOT a zustand selector: it derives a fresh array, and zustand compares snapshots by identity —
 * passed to the hook it renders, derives again, and renders again, until React gives up. The
 * list reads the raw slices and memoises this itself.
 */
export function visibleLog(
  entries: readonly LogEntry[],
  { levels, topics }: LogFilter,
  query: string,
): LogEntry[] {
  const lower = query.trim().toLowerCase()
  return entries.filter(
    entry =>
      (levels.length === 0 || levels.includes(entry.level)) &&
      (topics.length === 0 || topics.includes(entry.topic)) &&
      (lower === '' ||
        entry.text.toLowerCase().includes(lower) ||
        (entry.detail?.toLowerCase().includes(lower) ?? false)),
  )
}
