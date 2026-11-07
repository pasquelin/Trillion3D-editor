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
import type { Options } from './hlodModel'
import { compileBlock } from './compileAvailability'
import { ModelHlodLayers } from './ModelHlodLayers'
import { ModelObjects } from './ModelObjects'
import { ModelPartitionGrids } from './ModelPartitionGrids'
import { COMPILE_FILE, useModelSettings } from './modelSettings'
import { RebuildButton } from './RebuildButton'
import { useModelRef } from './useModelRef'
import { usePageBlock } from './usePageBlock'

/**
 * The Compilation window's size, one notch wider for the objects' tree beside their details —
 * ADS's journal window, which the Compilation window follows, has no wider sibling to copy.
 */
const SIZE: WindowSize = { width: 960, height: 760, minWidth: 560, minHeight: 360 }

const NO_OPTIONS: Options = {}

export type ModelSettingsWindowProps = {
  /** The model's folder. */
  model: string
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
            <ModelHlodLayers model={model} effective={effective} />
            <ModelPartitionGrids model={model} effective={effective} />
            <ModelObjects model={model} source={ref?.source ?? null} effective={effective} />
          </>
        ) : (
          <Spinner label={t('common.loading')} />
        )}
      </div>
    </ModalWindow>
  )
}
