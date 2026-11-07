import { mdiSphere } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { EmptyState } from '@/components/EmptyState'
import { useFrontPath } from '@/features/shell/documents'
import type { MaterialDomain } from '@/model/materialAsset'
import { materialDocuments } from '../materialDocuments'
import { MaterialPreviewStage } from './MaterialPreviewStage'

/**
 * Aperçu: the material in front, lit on its shape, in the corner beside its graph — the centre is
 * the graph's. Offered while a material or a function is in front (`panels.ts`). One world for
 * every material brought forward, kept a while once the panel goes (`MaterialPreviewStage`).
 */
export function MaterialPreviewPanel() {
  const { t } = useTranslation()
  const path = useFrontPath('material')
  // What the preview draws from, alone: an edit of the graph redraws neither the stage nor its bar.
  const shown = materialDocuments.useEntries(
    useShallow(state => {
      const asset = path ? state.entries[path]?.value : undefined
      if (!asset) return null
      // A function's preview shows its first output as the glow of a surface.
      const domain: MaterialDomain = asset.type === 'material' ? asset.domain : 'surface'
      const { shape, background, spin } = asset.preview
      return { domain, shape, background, spin }
    }),
  )
  if (!path || !shown) return <EmptyState icon={mdiSphere} message={t('material.loading')} />
  const { domain, ...preview } = shown
  return <MaterialPreviewStage kept path={path} preview={preview} domain={domain} />
}
