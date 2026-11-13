import { useTranslation } from 'react-i18next'
import { useFileDocument } from '@/hooks/useFileDocument'
import { physicsAssetDocuments } from './physicsAssetDocuments'

/** The physics asset at `path` as a file document, read the same way by its tab and its Details. */
export function usePhysicsAssetFile(path: string) {
  const { t } = useTranslation()
  return useFileDocument({
    path,
    documents: physicsAssetDocuments,
    kind: 'physicsAsset',
    messages: {
      loadFailed: t('physics.document.loadFailed'),
      invalid: t('physics.document.invalid'),
      writeFailed: t('physics.document.writeFailed'),
    },
  })
}
