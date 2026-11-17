import { useTranslation } from 'react-i18next'
import { useFileDocument } from '@/hooks/useFileDocument'
import { sequenceDocuments } from './sequenceDocuments'

/**
 * The Level Sequence `path` as the editor holds it, read if it is not yet, and what keeps it
 * unread: its tab and the Sequence editor below it read it alike. `hears`: whether this reader hears ⌘Z
 * for it while its tab is in front — the tab does, the Sequence editor only reads it.
 */
export function useHeldSequence(path: string, hears: boolean) {
  const { t } = useTranslation()
  return useFileDocument({
    path,
    documents: sequenceDocuments,
    kind: 'levelSequence',
    messages: {
      loadFailed: t('sequenceEditor.loadFailed'),
      invalid: t('sequenceEditor.invalid'),
      writeFailed: t('sequenceEditor.writeFailed'),
    },
    hears,
  })
}
