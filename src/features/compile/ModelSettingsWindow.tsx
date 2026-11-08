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
  gridName,
  gridsOf,
  isRecord,
  NO_OPTIONS,
  objectSettingsOf,
  sameGrid,
  sceneFlag,
  type Options,
} from './hlodModel'
import { gridOf, ruleGrids } from './loadingDistances'
import { objectKeyOf, useModelObjects, type ModelObject } from './sourceObjects'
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

/**
 * How many of a model's objects load on each of its grids: each object of its source by its own
 * rule, else the model's own setting for every object. While the source is not listed, the rules
 * alone are counted, and the first grid's objects — every one naming none — are not known.
 */
function gridCounts(options: Options, nodes: readonly ModelObject[] | null) {
  if (!nodes)
    return (at: number): number | null => {
      if (at === 0) return null
      const name = gridName(gridsOf(options)[at] ?? {}, at)
      return ruleGrids(options).filter(grid => sameGrid(grid, name)).length
    }
  const every = isRecord(options.objectSettings) ? options.objectSettings : {}
  const counts = gridsOf(options).map(() => 0)
  if (!counts.length) counts.push(0)
  for (const node of nodes) {
    if (!node.mesh) continue
    const own = objectSettingsOf(options, objectKeyOf(node))
    const at = gridOf(
      {
        ...own,
        spatiallyLoaded: own.spatiallyLoaded ?? sceneFlag(options, 'spatiallyLoaded'),
        runtimeGrid:
          own.runtimeGrid ?? (typeof every.runtimeGrid === 'string' ? every.runtimeGrid : null),
      },
      options,
    )
    if (at !== null) counts[at] = (counts[at] ?? 0) + 1
  }
  return (at: number): number | null => counts[at] ?? 0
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
  const countOf = useMemo(
    () => gridCounts(effective ?? NO_OPTIONS, objects.nodes),
    [effective, objects.nodes],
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
            <ModelObjects model={model} source={ref?.source ?? null} effective={effective} />
          </>
        ) : (
          <Spinner label={t('common.loading')} />
        )}
      </div>
    </ModalWindow>
  )
}
