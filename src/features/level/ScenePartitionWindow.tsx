import { useTranslation } from 'react-i18next'
import { ModalWindow, type WindowSize } from '@/components/ModalWindow'
import { WindowButton } from '@/components/WindowButton'
import { WindowNote } from '@/components/WindowNote'
import { act } from '@/core/actions/registry'
import { CLICKABLE } from '@/helpers/appRegion'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { HlodLayers, type HlodEdits } from '@/features/compile/HlodLayers'
import { PartitionGrids, type GridEdits } from '@/features/compile/PartitionGrids'
import { useScenePartition } from './partitionRule'

const SIZE: WindowSize = { width: 960, height: 760, minWidth: 560, minHeight: 360 }

const LAYER_EDITS: HlodEdits = {
  setLayers: (layers, fallback) =>
    act('level.setHlodLayers', {
      layers,
      ...(fallback === undefined ? {} : { default: fallback }),
    }),
  renameLayer: (from, to) => act('level.renameHlodLayer', { from, to }),
}

const GRID_EDITS: GridEdits = {
  setGrids: grids => act('level.setPartitionGrids', { grids }),
  renameGrid: (from, to) => act('level.renamePartitionGrid', { from, to }),
}

/**
 * The scene's HLOD layers and streaming grids, on the screens a compiled model's use: each actor
 * takes its place among them in its Details. Kept with the scene; the engine cannot build a whole
 * scene yet, so the build stays refused, and says so (`ecarts-moteur.md`).
 */
export function ScenePartitionWindow({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const options = useScenePartition()
  return (
    <ModalWindow
      title={t('details.partition.title')}
      size={SIZE}
      onClose={onClose}
      headerActions={
        <div style={CLICKABLE} className="ml-auto flex">
          <WindowButton size="row" aria-disabled {...HINT_BOTTOM(t('details.partition.pending'))}>
            {t('details.partition.build')}
          </WindowButton>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <WindowNote>{t('details.partition.pending')}</WindowNote>
        <HlodLayers effective={options} edits={LAYER_EDITS} />
        <PartitionGrids effective={options} edits={GRID_EDITS} />
      </div>
    </ModalWindow>
  )
}
