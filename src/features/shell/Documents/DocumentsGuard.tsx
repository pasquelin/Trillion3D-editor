import { Suspense, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useLevelStore } from '@/stores/level'
import { DocumentsMessage } from './DocumentsMessage'

/**
 * A tab whose document is no longer open says so plainly rather than throwing — ADS's
 * `DocumentsGuard`. The level's tab is the one with a document behind it here: a file's tab
 * reads its file, and says itself when the file is gone.
 */
export function DocumentsGuard({ id, children }: { id: string; children: () => ReactNode }) {
  const { t } = useTranslation()
  const known = useLevelStore(state => id !== 'level' || state.path !== null)

  if (!known) return <DocumentsMessage message={t('documents.missing')} />
  return (
    <Suspense fallback={<DocumentsMessage message={t('collection.loading')} />}>
      {children()}
    </Suspense>
  )
}
