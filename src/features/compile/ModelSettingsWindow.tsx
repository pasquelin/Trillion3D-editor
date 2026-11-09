import { mdiAlertCircleOutline } from '@mdi/js'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { act } from '@/core/actions/registry'
import { ModalWindow, type WindowSize } from '@/components/ModalWindow'
import { Spinner } from '@/components/Spinner'
import { UiIcon } from '@/components/UiIcon'
import { WindowButton } from '@/components/WindowButton'
import { WindowFailure } from '@/components/WindowFailure'
import { WindowNote } from '@/components/WindowNote'
import { CLICKABLE } from '@/helpers/appRegion'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { basename, joinPath } from '@/vfs/types'
import { inspectModel } from './compileStore'
import { BLOCKED } from './compileUi'
import {
  NO_OPTIONS,
  objectRulesOf,
  type ObjectSettings,
  type Options,
  type SettingFields,
} from './hlodModel'
import { gridCountsOf } from './loadingDistances'
import { useModelObjects, type ModelObject } from './sourceObjects'
import { useGridNames } from './useGridNames'
import { compileBlock } from './compileAvailability'
import { HlodLayers, type HlodEdits } from './HlodLayers'
import { ModelObjects } from './ModelObjects'
import { PartitionGrids, type GridEdits } from './PartitionGrids'
import { COMPILE_FILE, useModelSettings } from './modelSettings'
import { RebuildButton } from './RebuildButton'
import { useModelRef } from './useModelRef'
import { usePageBlock } from './usePageBlock'

/**
 * The Compilation window's size, one notch wider for the objects' tree beside their details —
 * ADS's journal window, which the Compilation window follows, has no wider sibling to copy.
 */
const SIZE: WindowSize = { width: 960, height: 760, minWidth: 560, minHeight: 360 }

export type ModelSettingsWindowProps = {
  /** The model's folder. */
  model: string
}

/** Where an object loads: the two settings a count reads. */
const LOADING: SettingFields = ['spatiallyLoaded', 'runtimeGrid']

/**
 * How many of a model's objects load on each of its grids, each as the compiler resolves its rules;
 * none known while its source is not listed, nor while a rule names objects by what a listing
 * does not give (a mesh's or a material's name, `extras`) and moves them.
 */
function gridCounts(
  names: readonly string[],
  objectSettings: Options['objectSettings'],
  nodes: readonly ModelObject[] | null,
): (at: number) => number | null {
  const unknown = () => null
  if (!nodes) return unknown
  const rules = objectRulesOf(objectSettings)
  const loading: ObjectSettings[] = []
  for (const node of nodes) {
    if (!node.mesh) continue
    const read = rules.of(node, LOADING)
    if (read.unsure) return unknown
    loading.push(read.settings)
  }
  const counts = gridCountsOf(names, loading)
  return at => counts[at] ?? 0
}

/**
 * One model's compile settings: its HLOD layers, its streaming grids and each object's HLOD and
 * streaming settings (an actor's Details), with the rebuild of its HLODs — « Recompiler ».
 */
export function ModelSettingsWindow({ model }: ModelSettingsWindowProps) {
  const { t } = useTranslation()
  // The bridge's state re-renders the window when it comes or goes; the reason is read fresh.
  useEditorStore(state => state.bridge)
  const blocked = compileBlock(usePageBlock())
  const ref = useModelRef(model)
  const loaded = useModelSettings(model)
  const defaults = useProjectStore(state => state.project?.compiler) ?? NO_OPTIONS
  const own = loaded?.settings.options
  const effective = useMemo(() => (own ? { ...defaults, ...own } : null), [defaults, own])
  const objects = useModelObjects(effective ? (ref?.source ?? null) : null, effective ?? NO_OPTIONS)
  // Counted again when the grids' names, the objects' rules or the source's objects change: an
  // index of the rules makes it one pass over the objects.
  const counted = effective ?? NO_OPTIONS
  const names = useGridNames(counted)
  const countOf = useMemo(
    () => gridCounts(names, counted.objectSettings, objects.nodes),
    [names, counted.objectSettings, objects.nodes],
  )
  const layerEdits: HlodEdits = {
    setLayers: (layers, fallback) =>
      act('compile.setHlodLayers', {
        model,
        layers,
        ...(fallback === undefined ? {} : { default: fallback }),
      }),
    renameLayer: (from, to) => act('compile.renameHlodLayer', { model, from, to }),
  }
  const gridEdits: GridEdits = {
    setGrids: grids => act('compile.setPartitionGrids', { model, grids }),
    renameGrid: (from, to) => act('compile.renameGrid', { model, from, to }),
  }

  return (
    <ModalWindow
      title={t('compile.inspector.title', { name: basename(model) })}
      size={SIZE}
      onClose={() => inspectModel(null)}
      headerActions={
        <div style={CLICKABLE} className="ml-auto flex gap-1">
          <WindowButton
            variant="secondary"
            disabled={!ref?.source}
            {...HINT_BOTTOM(
              t(ref?.source ? 'compile.inspector.allOptionsHint' : 'compile.inspector.sourceLost'),
            )}
            onClick={() => {
              inspectModel(null)
              act('compile.showWindow', { source: ref?.source ?? undefined })
            }}
          >
            {t('compile.inspector.allOptions')}
          </WindowButton>
          <RebuildButton model={ref} blocked={blocked !== null} />
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {blocked && (
          <p className="alert alert-warning alert-soft m-0">
            <UiIcon path={mdiAlertCircleOutline} />
            {t(BLOCKED[blocked])}
          </p>
        )}
        <WindowNote>
          {ref?.source
            ? t('compile.inspector.sourceIs', { source: ref.source })
            : t('compile.inspector.noSource')}
        </WindowNote>
        <WindowNote>
          {t('compile.inspector.savedIn', { file: joinPath(model, COMPILE_FILE) })}
        </WindowNote>
        {loaded?.error && <WindowFailure>{loaded.error}</WindowFailure>}
        {effective && loaded ? (
          <>
            <HlodLayers effective={effective} edits={layerEdits} />
            <PartitionGrids
              effective={effective}
              edits={gridEdits}
              surface="window"
              countOf={countOf}
            />
            <ModelObjects
              model={model}
              source={ref?.source ?? null}
              read={objects}
              effective={effective}
            />
          </>
        ) : (
          <Spinner label={t('common.loading')} />
        )}
      </div>
    </ModalWindow>
  )
}
