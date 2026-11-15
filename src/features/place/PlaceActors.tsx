import { mdiShapePlusOutline } from '@mdi/js'
import { useCallback, useMemo, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { CategoryPanel, type CategorySection } from '@/components/CategoryPanel/CategoryPanel'
import { EmptyState } from '@/components/EmptyState'
import { PanelFoldButton } from '@/components/TreeFoldButton'
import { act } from '@/core/actions/registry'
import { useProjectModules } from '@/engine/openProjectModules'
import { KIND_TINTS } from '@/features/outliner/actorIcons'
import { useLevelStore } from '@/stores/level'
import { placementOf, usePlacedIn } from './placement'
import {
  CATEGORIES,
  ITEMS_BY_CATEGORY,
  PLACE_MIME,
  recentItems,
  rememberPlaced,
  type PlaceItem,
  placeableIn,
} from './placeItems'

/** The panel's title row. */
export function PlaceActorsActions() {
  return <PanelFoldButton panel="place" />
}

const dragActor = (item: PlaceItem, event: DragEvent) => {
  event.dataTransfer.setData(PLACE_MIME, JSON.stringify(item.input))
  event.dataTransfer.effectAllowed = 'copy'
  rememberPlaced(item)
}

const keyOfItem = (item: PlaceItem) => item.key

/**
 * Place Actors: a double-click (or Enter) adds the actor, a drag drops it in the view — on a Level
 * Sequence's own stage, as an actor of that sequence (`placementOf`), no scene needed, and nothing
 * only a scene holds is offered there.
 */
export function PlaceActors() {
  const { t } = useTranslation()
  const open = useLevelStore(state => state.level !== null)
  const where = usePlacedIn()
  const modules = useProjectModules()
  const sections = useMemo(
    (): readonly CategorySection<PlaceItem>[] =>
      CATEGORIES.map(one => ({
        id: one.id,
        title: t(one.label),
        items: (ITEMS_BY_CATEGORY[one.id] ?? []).filter(placeableIn(where, modules)),
      })).filter(one => one.items.length > 0),
    [t, where, modules],
  )
  const recents = useMemo(
    () => ({
      title: t('place.categories.recent'),
      read: () => recentItems().filter(placeableIn(where, modules)),
    }),
    [t, where, modules],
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
  if (!open && where !== 'stage')
    return <EmptyState icon={mdiShapePlusOutline} message={t('place.noLevel')} />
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
        const { action, input } = placementOf(item.input)
        act(action, input, 'ui')
      }}
      onDragStart={dragActor}
    />
  )
}
