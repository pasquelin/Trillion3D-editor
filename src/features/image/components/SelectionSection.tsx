import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { filteringOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { engineToolOf } from '../imageTools'
import { optionsOf } from '../toolOptions'
import { ToolOptionRows } from './ToolOptionRows'

/**
 * How the armed selection tool takes pixels — the wand's contiguity, edge and sampling, the quick
 * selection's sampling, the radius Image › Modify the selection reaches —, in Details while a
 * selection tool is armed: settings one makes once and leaves, where the options bar keeps what
 * changes while selecting (the mode, the tolerance, the brush). Gone under any other tool, and
 * while a filter is being set: the canvas only pans then. Memoized: Details draws again on every
 * step of a layer's slider, and the path it takes does not change.
 */
export const SelectionSection = memo(function SelectionSection({ path }: { path: string }) {
  const { t } = useTranslation()
  const armed = useCanvasViews(state => toolOf(state, path).armed)
  const filtering = useCanvasViews(state => filteringOf(state, path) !== null)
  const { tool, shape } = engineToolOf(armed)
  const rows = optionsOf(tool, shape).selection
  if (filtering || rows.length === 0) return null

  return (
    <PropertySection title={t('imageDetails.selection')} scId="image.selection">
      <ToolOptionRows path={path} rows={rows} />
    </PropertySection>
  )
})
