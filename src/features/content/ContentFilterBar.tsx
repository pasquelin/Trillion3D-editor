import { mdiFilterRemoveOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { Chip } from '@/components/Chip'
import { PANEL_BAR } from '@/components/panelStyles'
import { ToolButton } from '@/components/ToolButton'
import { cn } from '@/helpers/cn'
import { HINT_BOTTOM, TIP_BOTTOM } from '@/helpers/tooltip'
import { viewContent } from './contentCommands'
import { FILTER_KINDS, kindFilters, toggledFilters } from './contentFilters'
import { useContentStore } from './contentStore'
import { KIND_ICON, KIND_INK } from './kindStyle'

/**
 * The filter bar: the filters on, one chip each, under the browser's bar — and only while
 * one is on, since an empty bar is a row of files nobody sees. A chip pressed takes its filter
 * off; the end button takes them all off.
 */
export function ContentFilterBar() {
  const { t } = useTranslation()
  const kinds = useContentStore(state => kindFilters(state.collection).join(','))
  if (!kinds) return null
  const kept = kinds.split(',')

  return (
    <div
      role="group"
      aria-label={t('content.filters.bar')}
      className={cn(PANEL_BAR, 'shrink-0 flex-wrap gap-1 px-2 py-1')}
    >
      {FILTER_KINDS.filter(kind => kept.includes(kind)).map(kind => (
        <Chip
          key={kind}
          label={t(`content.filters.kinds.${kind}`)}
          icon={KIND_ICON[kind]}
          ink={KIND_INK[kind]}
          hint={t('content.filters.removeHint')}
          selected
          tip={HINT_BOTTOM}
          onClick={() => viewContent({ filters: toggledFilters(kind) })}
        />
      ))}
      <ToolButton
        icon={mdiFilterRemoveOutline}
        label={t('content.filters.reset')}
        description={t('content.filters.resetHint')}
        tooltip={TIP_BOTTOM}
        variant="header"
        className="ms-auto"
        onClick={() => viewContent({ filters: [] })}
      />
    </div>
  )
}
