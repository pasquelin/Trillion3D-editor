import { mdiShapePlusOutline } from '@mdi/js'
import { useCallback, useMemo, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CategoryFoldButton,
  CategoryPanel,
  type CategorySection,
} from '@/components/CategoryPanel/CategoryPanel'
import { EmptyState } from '@/components/EmptyState'
import { act } from '@/core/actions/registry'
import { KIND_TINTS } from '@/features/outliner/actorIcons'
import type { ActorKind } from '@/model/level'
import { editsModelFile, useLevelStore } from '@/stores/level'
import {
  CATEGORIES,
  ITEMS_BY_CATEGORY,
  PLACE_MIME,
  recentItems,
  rememberPlaced,
  type PlaceItem,
} from './placeItems'

/** The panel's title row. */
export function PlaceActorsActions() {
  return <CategoryFoldButton panel="place" />
}

const dragActor = (item: PlaceItem, event: DragEvent) => {
  event.dataTransfer.setData(PLACE_MIME, JSON.stringify(item.input))
  event.dataTransfer.effectAllowed = 'copy'
  rememberPlaced(item)
}

const keyOfItem = (item: PlaceItem) => item.key

/** What a model holds: its parts and the groups gathering them. A game's pieces, its lights,
 *  cameras and sounds are the scene's, where the model is placed. */
const IN_MODEL: ReadonlySet<ActorKind> = new Set(['mesh', 'group'])
const placeableIn = (model: boolean) => (item: PlaceItem) => !model || IN_MODEL.has(item.input.kind)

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
