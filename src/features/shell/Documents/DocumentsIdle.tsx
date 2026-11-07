import { mdiFileOutline } from '@mdi/js'
import type { IWatermarkPanelProps } from 'dockview-react'
import { useTranslation } from 'react-i18next'
import { useProjectStore } from '@/stores/project'
import { NoProject } from '../NoProject'
import { DocumentsMessage } from './DocumentsMessage'

/**
 * What the middle of the window holds with no document open: Dockview's watermark, taken down on
 * the first group — so it costs nothing while a document is worked on.
 *
 * ADS puts its assistant's conversation here; the editor has none, so the centre says what it
 * would show — and, with no project at all, the two ways to one.
 */
export function DocumentsIdle({ group }: IWatermarkPanelProps) {
  const { t } = useTranslation()
  const project = useProjectStore(state => state.project)

  // Dockview mounts this factory twice over: once for the empty centre, and once per EMPTY GROUP,
  // which `group` is the only way to tell apart. A split left empty is not a project missing.
  if (group !== undefined || project) return <DocumentsMessage message={t('documents.none')} />
  return <NoProject icon={mdiFileOutline} message={t('documents.noProjectBody')} />
}
