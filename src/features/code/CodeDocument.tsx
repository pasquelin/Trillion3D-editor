import { mdiCodeBraces } from '@mdi/js'
import type { IDockviewPanelProps } from 'dockview-react'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import type { DocumentParams } from '@/features/shell/documents'
import { DocumentsMessage } from '@/features/shell/Documents/DocumentsMessage'
import { useCodeEditor } from './useCodeEditor'

/**
 * A text file of the project in Monaco — ADS's `ScriptDocument`: the editor and nothing around
 * it. Unsaved work is the tab's mark, problems are the Problems panel's.
 */
export function CodeDocument({ params }: IDockviewPanelProps<DocumentParams>) {
  const { t } = useTranslation()
  const host = useRef<HTMLDivElement>(null)
  const phase = useCodeEditor(host, params.path)

  if (phase === 'missing') return <DocumentsMessage message={t('documents.missing')} />
  if (phase === 'failed') return <EmptyState icon={mdiCodeBraces} message={t('code.unavailable')} />
  return <div ref={host} className="relative h-full min-h-0 w-full" data-sc="section:code.editor" />
}
