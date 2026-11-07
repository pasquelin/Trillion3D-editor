import {
  mdiEyeOffOutline,
  mdiFilterRemoveOutline,
  mdiFilterVariant,
  mdiIdentifier,
  mdiSelection,
  mdiShapeOutline,
} from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { MenuButton } from '@/components/MenuButton'
import { closingRow } from '@/components/closingRow'
import { renderMenuRows, type MenuRowSpec } from '@/components/menuRows'
import { Separator } from '@/components/Separator'
import { HINT_RIGHT, TIP_BOTTOM } from '@/helpers/tooltip'
import type { ActorKind } from '@/model/level'
import { KIND_ICONS } from './actorIcons'
import {
  DEFAULT_OUTLINER_VIEW,
  narrows,
  toggledKind,
  useOutlinerView,
  type OutlinerView,
} from './outlinerView'

/** Every kind of actor, in the order Place Actors and the Actor menu list them. */
const KINDS = Object.keys(KIND_ICONS).filter((kind): kind is ActorKind => kind in KIND_ICONS)

const set = (patch: Partial<OutlinerView> | ((state: OutlinerView) => Partial<OutlinerView>)) =>
  useOutlinerView.setState(patch)

/**
 * The Outliner's filter menu, left of the search: a row per kind of actor, any number on at once,
 * then « Only selected », what is out of sight, and the optional columns. A row toggles without
 * closing the menu, as the Content Browser's filters do, and the last row takes every filter off
 * again.
 */
export function OutlinerFilterMenu() {
  const { t } = useTranslation()
  const view = useOutlinerView(
    useShallow(state => ({
      kinds: state.kinds,
      selectedOnly: state.selectedOnly,
      hiddenOnly: state.hiddenOnly,
      columns: state.columns,
    })),
  )
  const kindRows: MenuRowSpec[] = KINDS.map(kind => ({
    key: kind,
    icon: KIND_ICONS[kind],
    label: t(`details.kinds.${kind}`),
    tip: HINT_RIGHT(t('outliner.filterKindHint')),
    tick: 'on-off',
    checked: view.kinds.includes(kind),
    onSelect: () => set(state => toggledKind(state, kind)),
  }))
  const stateRows: MenuRowSpec[] = [
    {
      key: 'selected',
      icon: mdiSelection,
      label: t('outliner.filterSelected'),
      tip: HINT_RIGHT(t('outliner.filterSelectedHint')),
      tick: 'on-off',
      checked: view.selectedOnly,
      onSelect: () => set(state => ({ selectedOnly: !state.selectedOnly })),
    },
    {
      key: 'hidden',
      icon: mdiEyeOffOutline,
      label: t('outliner.filterHidden'),
      tip: HINT_RIGHT(t('outliner.filterHiddenHint')),
      tick: 'on-off',
      checked: view.hiddenOnly,
      onSelect: () => set(state => ({ hiddenOnly: !state.hiddenOnly })),
    },
  ]
  // The optional columns, drawn between the name and the eye: how the tree reads, as the
  // filters are, so they share the one menu a narrow panel has room for.
  const columnRows: MenuRowSpec[] = [
    {
      key: 'type',
      icon: mdiShapeOutline,
      label: t('outliner.columnType'),
      tip: HINT_RIGHT(t('outliner.columnTypeHint')),
      tick: 'on-off',
      checked: view.columns.type,
      onSelect: () => set(state => ({ columns: { ...state.columns, type: !state.columns.type } })),
    },
    {
      key: 'id',
      icon: mdiIdentifier,
      label: t('outliner.columnId'),
      tip: HINT_RIGHT(t('outliner.columnIdHint')),
      tick: 'on-off',
      checked: view.columns.id,
      onSelect: () => set(state => ({ columns: { ...state.columns, id: !state.columns.id } })),
    },
  ]
  const reset = closingRow(
    {
      key: 'reset',
      icon: mdiFilterRemoveOutline,
      label: t('outliner.filterReset'),
      tip: HINT_RIGHT(t('outliner.filterResetHint')),
      disabled: !narrows({ ...DEFAULT_OUTLINER_VIEW, ...view }),
    },
    () => set({ kinds: [], selectedOnly: false, hiddenOnly: false }),
  )

  return (
    <MenuButton
      icon={mdiFilterVariant}
      label={t('outliner.filters')}
      description={t('outliner.filtersHint')}
      tooltip={TIP_BOTTOM}
      variant="header"
      active={narrows({ ...DEFAULT_OUTLINER_VIEW, ...view })}
      rowCount={kindRows.length + stateRows.length + columnRows.length + 1}
      opensOnClick
      rows={close => (
        <>
          {renderMenuRows(kindRows, close)}
          <Separator orientation="horizontal" className="self-center" />
          {renderMenuRows(stateRows, close)}
          <Separator orientation="horizontal" className="self-center" />
          {renderMenuRows(columnRows, close)}
          <Separator orientation="horizontal" className="self-center" />
          {renderMenuRows([reset], close)}
        </>
      )}
    />
  )
}
