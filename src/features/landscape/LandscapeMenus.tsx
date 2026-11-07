import {
  mdiLayersOffOutline,
  mdiLayersOutline,
  mdiPaletteOutline,
  mdiPineTree,
  mdiTerrain,
  mdiTrashCanOutline,
} from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { closingRow } from '@/components/closingRow'
import type { MenuRowSpec } from '@/components/menuRows'
import { act } from '@/core/actions/registry'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { activeGround, addGround, canAddGround, removeGround } from './groundMaterials'
import { useLandscapeStore } from './landscapeStore'
import { useArmed, useWorldLayers } from './worldLayers'

/**
 * The Add and Remove menus of the Landscape mode, hung from the viewport's tool column: AI
 * Desktop Studio's `WorldActions` (a terrain, a scatter, an edit layer), plus a paint layer.
 * Each row runs one action.
 */

export function useLandscapeAddRows(): MenuRowSpec[] {
  const { t } = useTranslation()
  const layers = useWorldLayers()
  const { terrain, scatter } = useArmed()
  const channel = useLandscapeStore(state => state.armedWorld?.materialChannel)
  // An edit layer goes on the armed terrain, else on the first one: the menu acts without a
  // trip to the layer list, as the column's brushes do.
  const host = terrain ?? (scatter ? undefined : layers.find(layer => layer.kind === 'relief'))

  return [
    closingRow(
      {
        key: 'terrain',
        label: t('world.addTerrain'),
        icon: mdiTerrain,
        tip: HINT_RIGHT(t('world.addTerrainHint')),
      },
      () => act('terrain.create'),
    ),
    closingRow(
      {
        key: 'edit',
        label: t('world.addEditRow'),
        icon: mdiLayersOutline,
        disabled: host?.kind !== 'relief',
        tip: HINT_RIGHT(t(host?.kind === 'relief' ? 'world.addEditHint' : 'world.needTerrain')),
      },
      () => host && act('terrain.addEdit', { id: host.id }),
    ),
    closingRow(
      {
        key: 'scatter',
        label: t('world.addScatter'),
        icon: mdiPineTree,
        tip: HINT_RIGHT(t('world.addScatterHint')),
      },
      () => act('terrain.addScatter'),
    ),
    closingRow(
      {
        key: 'paint',
        label: t('world.paintLayer'),
        icon: mdiPaletteOutline,
        disabled: !terrain || !canAddGround(terrain),
        tip: HINT_RIGHT(
          t(
            !terrain
              ? 'world.needTerrain'
              : terrain.groundMaterials.length === 0
                ? 'world.needFirstAlbedo'
                : canAddGround(terrain)
                  ? 'world.addPaintLayerHint'
                  : 'world.paintLayersFull',
          ),
        ),
      },
      () => terrain && addGround(terrain, channel),
    ),
  ]
}

export function useLandscapeRemoveRows(): MenuRowSpec[] {
  const { t } = useTranslation()
  const { terrain, edit, scatter } = useArmed()
  const channel = useLandscapeStore(state => state.armedWorld?.materialChannel)
  const layer = scatter ?? terrain

  return [
    closingRow(
      {
        key: 'edit',
        label: t('world.addEditRow'),
        icon: mdiLayersOffOutline,
        disabled: !terrain || !edit,
        tip: HINT_RIGHT(t(terrain && edit ? 'world.removeEditHint' : 'world.needEdit')),
      },
      () => terrain && edit && act('terrain.removeEdit', { id: terrain.id, editId: edit.id }),
    ),
    closingRow(
      {
        key: 'paint',
        label: t('world.paintLayer'),
        icon: mdiPaletteOutline,
        disabled: !terrain || !activeGround(terrain, channel),
        tip: HINT_RIGHT(
          t(
            !terrain
              ? 'world.needTerrain'
              : activeGround(terrain, channel)
                ? 'world.removePaintLayerHint'
                : 'world.needPaintLayer',
          ),
        ),
      },
      () => terrain && removeGround(terrain, channel),
    ),
    // Last: the whole layer, the one row that takes more than a part away.
    closingRow(
      {
        key: 'layer',
        label: t('world.removeLayer'),
        icon: mdiTrashCanOutline,
        disabled: !layer,
        tip: HINT_RIGHT(t(layer ? 'world.removeLayerHint' : 'world.needLayer')),
      },
      () => layer && act('terrain.remove', { id: layer.id }),
    ),
  ]
}
