import { mdiShapePlusOutline } from '@mdi/js'
import { useCallback, useMemo, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CategoryPanel, type CategorySection } from '@/components/CategoryPanel/CategoryPanel'
import { EmptyState } from '@/components/EmptyState'
import { PanelFoldButton } from '@/components/TreeFoldButton'
import { act } from '@/core/actions/registry'
import { KIND_TINTS } from '@/features/outliner/actorIcons'
import { editsModelFile, useLevelStore } from '@/stores/level'
import {
  CATEGORIES,
  ITEMS_BY_CATEGORY,
  PLACE_MIME,
  recentItems,
  rememberPlaced,
  type PlaceItem,
  placeableIn,
} from './placeItems'

/** The panel's title row: its categories fold, once a scene shows them. */
export function PlaceActorsActions() {
  const { t } = useTranslation()
  return <PanelFoldButton panel="place" folds="categories" absent={t('common.needs.openScene')} />
}

const dragActor = (item: PlaceItem, event: DragEvent) => {
  event.dataTransfer.setData(PLACE_MIME, JSON.stringify(item.input))
  event.dataTransfer.effectAllowed = 'copy'
  rememberPlaced(item)
}

const keyOfItem = (item: PlaceItem) => item.key

/** Place Actors: a double-click (or Enter) adds the actor, a drag drops it in the view. */
export function PlaceActors() {
  const { t } = useTranslation()
  const open = useLevelStore(state => state.level !== null)
  const model = useLevelStore(editsModelFile)
  const sections = useMemo(
    (): readonly CategorySection<PlaceItem>[] =>
      CATEGORIES.map(one => ({
        id: one.id,
        title: t(one.label),
        items: (ITEMS_BY_CATEGORY[one.id] ?? []).filter(placeableIn(model)),
      })).filter(one => one.items.length > 0),
    [t, model],
  )
  const recents = useMemo(
    () => ({
      title: t('place.categories.recent'),
      read: () => recentItems().filter(placeableIn(model)),
    }),
    [t, model],
  )
  const describe = useCallback(
    (item: PlaceItem) => ({
      icon: item.icon,
      ink: KIND_TINTS[item.input.kind].ink,
      tile: KIND_TINTS[item.input.kind].tile,
      title: t(item.label),
      subtitle: t(item.description),
    }),
    [t],
  )
  if (!open) return <EmptyState icon={mdiShapePlusOutline} message={t('place.noLevel')} />
  return (
    <CategoryPanel
      panel="place"
      scId="place"
      sections={sections}
      recents={recents}
      keyOf={keyOfItem}
      describe={describe}
      categoryLabel={t('place.category')}
      categoryHint={t('place.categoryHint')}
      onActivate={item => {
        rememberPlaced(item)
        act('level.addActor', item.input, 'ui')
      }}
      onDragStart={dragActor}
    />
  )
}
