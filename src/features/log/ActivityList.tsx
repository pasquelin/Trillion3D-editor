import { mdiHistory, mdiOpenInNew } from '@mdi/js'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useCallback, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { kept } from '@/helpers/format'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { useRemeasure } from '@/hooks/useRemeasure'
import { useRowHeight } from '@/hooks/useRowHeight'
import { LOG_LEVELS, LOG_TOPICS, useLogStore } from '@/stores/editor'
import { GLYPHS } from './activityLevels'
import { ActivityListFilterMenu } from './ActivityListFilterMenu'
import { ActivityListRow } from './ActivityListRow'
import { useLogFilters, visibleLog } from './logFilters'

/**
 * Kept, like every `Intl` formatter here: `toLocaleTimeString` with an options object builds a
 * fresh one on every call — 48 µs against 4, which a list of two hundred lines pays on the UI
 * thread.
 */
const FORMATTERS = new Map<string, Intl.DateTimeFormat>()

function timeOf(at: number, language: string): string {
  return kept(
    FORMATTERS,
    language,
    () => new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }),
  ).format(at)
}

/** The journal's two filter menus: its bar in the flyout, the Output Log's title row. */
export function ActivityListFilters() {
  const { t } = useTranslation()
  const levels = useLogFilters(state => state.levels)
  const topics = useLogFilters(state => state.topics)
  const setFilters = useLogFilters(state => state.setFilters)
  return (
    <>
      <ActivityListFilterMenu
        facet={t('activity.filters.levels')}
        values={LOG_LEVELS}
        active={levels}
        label={level => t(`activity.levels.${level}`)}
        icon={level => GLYPHS[level]}
        onChange={next => setFilters({ levels: next })}
      />
      <ActivityListFilterMenu
        facet={t('activity.filters.topics')}
        values={LOG_TOPICS}
        active={topics}
        label={topic => t(`activity.topics.${topic}`)}
        onChange={next => setFilters({ topics: next })}
      />
    </>
  )
}

/**
 * ADS's journal list. `whole` is the Output Log panel, ADS's journal window: details unclamped,
 * read through the search its title row carries (`OutputLogActions`). Without it, the status
 * line's flyout, whose own bar offers the panel instead.
 */
export function ActivityList({ whole }: { whole?: boolean }) {
  const { t, i18n } = useTranslation()
  const entries = useLogStore(state => state.entries)
  const levels = useLogFilters(state => state.levels)
  const topics = useLogFilters(state => state.topics)
  const setFilters = useLogFilters(state => state.setFilters)
  // The search is the Output Log's own: ADS's journal has none, and the flyout reads none.
  const query = useLogFilters(state => (whole ? state.query : ''))
  const scroll = useRef<HTMLDivElement>(null)
  const rowHeight = useRowHeight('control')

  const visible = useMemo(
    () => visibleLog(entries, { levels, topics }, query),
    [entries, levels, topics, query],
  )

  // A height belongs to its line: new lines come on top, and a row already drawn is not measured
  // again for moving down. Filed by position, it would draw over the next one.
  const keyOfRow = useCallback((index: number) => visible[index]?.id ?? index, [visible])
  const virtualizer = useVirtualizer({
    count: visible.length,
    getItemKey: keyOfRow,
    getScrollElement: () => scroll.current,
    estimateSize: () => rowHeight,
    measureElement: element => element.getBoundingClientRect().height,
    overscan: 12,
  })
  useRemeasure(virtualizer, rowHeight)

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* The panel's bar is in its title row, as a band's is; the flyout has no title row. */}
      {!whole && (
        <div className="border-border flex items-center gap-1.5 border-b p-1">
          <ActivityListFilters />
          {/* Not in the panel it opens: a button that raises what one is already reading. */}
          <ToolButton
            icon={mdiOpenInNew}
            label={t('activity.openPanel')}
            description={t('activity.openPanelHint')}
            tooltip={TIP_BOTTOM}
            variant="header"
            className="ms-auto"
            onClick={() => act('editor.showPanel', { panel: 'log' }, 'ui')}
          />
        </div>
      )}

      {visible.length === 0 ? (
        <EmptyState
          icon={mdiHistory}
          message={t(entries.length === 0 ? 'activity.none' : 'activity.noMatch')}
          {...(entries.length > 0 && {
            action: {
              label: t('activity.clearFilters'),
              hint: t('activity.allHint'),
              // The flyout leaves alone a search it neither shows nor reads.
              onClick: () =>
                setFilters(
                  whole ? { levels: [], topics: [], query: '' } : { levels: [], topics: [] },
                ),
            },
          })}
        />
      ) : (
        <div ref={scroll} role="list" className="min-h-0 flex-1 overflow-y-auto pe-2">
          <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map(item => {
              const entry = visible[item.index]
              if (!entry) return null
              return (
                <div
                  // The id alone: the editor numbers its lines once per visit, so two never share
                  // one — ADS keys by the pair because its ids restart with each project.
                  key={entry.id}
                  data-index={item.index}
                  ref={virtualizer.measureElement}
                  className="absolute top-0 left-0 w-full"
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  <ActivityListRow
                    entry={entry}
                    time={timeOf(entry.at, i18n.language)}
                    clamp={!whole}
                  />
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
