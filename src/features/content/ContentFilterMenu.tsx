import { mdiFilterRemoveOutline, mdiFilterVariant } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { MenuButton } from '@/components/MenuButton'
import { closingRow } from '@/components/closingRow'
import { renderMenuRows, type MenuRowSpec } from '@/components/menuRows'
import { Separator } from '@/components/Separator'
import { HINT_RIGHT, TIP_BOTTOM } from '@/helpers/tooltip'
import { viewContent } from './contentCommands'
import { FILTER_KINDS, kindFilters, toggledFilters } from './contentFilters'
import { useContentStore } from './contentStore'
import { KIND_ICON, KIND_INK } from './kindStyle'

/**
 * The « Filtres » menu: one row per kind of asset, any number on at once.
 * A row toggles without closing the menu — several kinds are often picked in a
 * row — and the last one takes every filter off again.
 */
export function ContentFilterMenu() {
  const { t } = useTranslation()
  const kinds = useContentStore(state => kindFilters(state.collection).join(','))
  const kept = kinds ? kinds.split(',') : []

  const rows: MenuRowSpec[] = FILTER_KINDS.map(kind => ({
    key: kind,
    icon: KIND_ICON[kind],
    ink: KIND_INK[kind],
    label: t(`content.filters.kinds.${kind}`),
    tip: HINT_RIGHT(t('content.filters.kindHint')),
    tick: 'on-off',
    checked: kept.includes(kind),
    onSelect: () => viewContent({ filters: toggledFilters(kind) }),
  }))
  const reset = closingRow(
    {
      key: 'reset',
      icon: mdiFilterRemoveOutline,
      label: t('content.filters.reset'),
      tip: HINT_RIGHT(t('content.filters.resetHint')),
      disabled: kept.length === 0,
    },
    () => viewContent({ filters: [] }),
  )

  return (
    <MenuButton
      icon={mdiFilterVariant}
      label={t('content.filters.button')}
      description={t('content.filters.buttonHint')}
      tooltip={TIP_BOTTOM}
      variant="header"
      active={kept.length > 0}
      rowCount={rows.length + 1}
      opensOnClick
      rows={close => (
        <>
          {renderMenuRows(rows, close)}
          <Separator orientation="horizontal" className="self-center" />
          {renderMenuRows([reset], close)}
        </>
      )}
    />
  )
}
