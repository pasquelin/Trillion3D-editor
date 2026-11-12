import { mdiAlertCircle, mdiTextureBox } from '@mdi/js'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { EmptyState } from '@/components/EmptyState'
import { UiIcon } from '@/components/UiIcon'
import { useMaterialNodeTable } from '@/engine/materialNodes'
import { DocumentsMessage } from '@/features/shell/Documents/DocumentsMessage'
import { useFrontPath } from '@/features/shell/documents'
import { isShownIn, panelsStore } from '@/features/shell/panels'
import { HINT_TOP } from '@/helpers/tooltip'
import { useFileDocument } from '@/hooks/useFileDocument'
import { shownGraph } from '@/model/materialDrawn'
import { materialDocuments } from '../materialDocuments'
import { dropReadout, publishReadout } from '../materialReadout'
import { graphViewOf, useMaterialViews } from '../materialView'
import { useNodePreviews } from '../useNodePreviews'
import { useDrawnMaterial, useGraphCheck } from '../useDrawnMaterial'
import { MaterialGraphCanvas } from './MaterialGraphCanvas'
import { MaterialPreviewStage } from './MaterialPreviewStage'

/**
 * A material file in the centre — the material editor. A material or a function is its node
 * graph, the whole centre: one without a graph yet shows the starting graph its first graph edit
 * gives it (`shownGraph`). The preview, Details, the Palette and the Statistiques stand round it
 * as panels (`panels.ts`). An instance has no graph: its centre is its preview, everything it
 * changes is in Details.
 */
export function MaterialDocument({ path }: { path: string }) {
  const { t } = useTranslation()
  const table = useMaterialNodeTable()
  const file = useFileDocument({
    path,
    documents: materialDocuments,
    kind: 'material',
    messages: {
      loadFailed: t('material.loadFailed'),
      invalid: t('material.invalid'),
      writeFailed: t('material.writeFailed'),
    },
  })
  const asset = file.value
  const drawn = useDrawnMaterial(asset ? path : null)
  // Its previews switch alone: a pan or a zoom of the graph is the canvas's, not this document's.
  const showPreviews = useMaterialViews(state => graphViewOf(state, path).previews)
  const previews = useNodePreviews(asset, showPreviews)
  // The engine counts the cost with a second pass: asked only while Statistiques shows it, and
  // for the document in front (the panel reads that one).
  const statsShown = useStore(panelsStore, state => isShownIn(state, 'stats'))
  const inFront = useFrontPath('material') === path
  const costShown = statsShown && inFront
  const { faults, cost } = useGraphCheck(path, drawn, costShown)
  const problem = drawn.problem ?? file.error
  // What Details and Statistiques read: the graph compiled once, here. `shownGraph` keeps one
  // object per file read, so an unchanged readout is not published again.
  const counted = drawn.file && table ? shownGraph(drawn.file, table) : drawn.file
  useEffect(() => publishReadout(path, { file: counted, faults, problem, cost }))
  useEffect(() => () => dropReadout(path), [path])

  if (!asset) return <DocumentsMessage message={file.error ?? t('material.loading')} />

  if (asset.type === 'instance') {
    const shown = problem ?? faults.find(fault => !fault.node && !fault.output)?.message
    return (
      <MaterialPreviewStage
        path={path}
        preview={asset.preview}
        domain={drawn.file?.domain ?? 'surface'}
      >
        {shown && (
          <div
            role="status"
            className="bg-panel/90 text-error absolute inset-x-2 bottom-2 flex items-center gap-1.5 rounded-(--radius-sc-sm) px-2 py-1 text-xs"
          >
            <UiIcon path={mdiAlertCircle} size={14} className="shrink-0" />
            <span className="min-w-0 truncate" {...HINT_TOP(shown)}>
              {shown}
            </span>
          </div>
        )}
        {!asset.parent && (
          <div className="pointer-events-none absolute inset-0">
            <EmptyState icon={mdiTextureBox} message={t('material.noParent')} />
          </div>
        )}
      </MaterialPreviewStage>
    )
  }

  if (!table) return <DocumentsMessage message={t('material.loading')} />
  return (
    <MaterialGraphCanvas
      path={path}
      file={shownGraph(asset, table)}
      table={table}
      faults={faults}
      inFunction={asset.type === 'function'}
      previews={previews}
    />
  )
}
