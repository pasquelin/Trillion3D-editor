import { mdiDeleteSweepOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { HEADER_SEARCH } from '@/components/headerSearch'
import { SearchField } from '@/components/SearchField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import { ActivityList, ActivityListFilters } from './ActivityList'
import { useLogFilters } from './logFilters'

/**
 * The Output Log, drawn as AI Desktop Studio's journal in its own window: script logs and errors,
 * every agent action, the editor's warnings — whole, with the search.
 */
export function OutputLog() {
  return <ActivityList whole />
}

/**
 * The Output Log's bar, in its title row as the Content Browser's: a bottom band is wide, and a
 * bar under its title was a row of journal nobody read. The same order as that bar — the filters,
 * the search they narrow with, then what acts on the whole list at the end.
 */
export function OutputLogActions() {
  const { t } = useTranslation()
  const query = useLogFilters(state => state.query)
  const setFilters = useLogFilters(state => state.setFilters)
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
      <ActivityListFilters />
      <SearchField
        label={t('common.search')}
        value={query}
        onChange={text => setFilters({ query: text })}
        scId="log.search"
        className={HEADER_SEARCH}
        hint={TIP_BOTTOM(t('common.search'), undefined, t('activity.searchHint'))}
      />
      <ToolButton
        icon={mdiDeleteSweepOutline}
        label={t('activity.clear')}
        description={t('activity.clearHint')}
        tooltip={TIP_BOTTOM}
        variant="header"
        className="ms-auto"
        onClick={() => act('editor.clearLog', {}, 'ui')}
      />
    </div>
  )
}
