import { useTranslation } from 'react-i18next'
import { useFileDocument } from '@/hooks/useFileDocument'
import { ragdollAssetDocuments } from './ragdollAssetDocuments'

/** The ragdoll asset at `path` as a file document, read the same way by its tab and its Details. */
export function useRagdollAssetFile(path: string) {
  const { t } = useTranslation()
  return useFileDocument({
    path,
    documents: ragdollAssetDocuments,
    kind: 'ragdollAsset',
    messages: {
      loadFailed: t('physics.document.loadFailed'),
      invalid: t('physics.document.invalid'),
      writeFailed: t('physics.document.writeFailed'),
    },
  })
}
