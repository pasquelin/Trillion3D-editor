import { fileFamily } from '@/features/document/fileDocumentFamily'
import { RAGDOLL_ASSET_EXTENSION, RagdollAssetFile } from '@/model/ragdollAsset'
import { ragdollAssetDocuments } from './ragdollAssetDocuments'

/** Ragdoll assets as one family of files: held, edited a step at a time, saved, listed. */
export const ragdollAssetFamily = fileFamily({
  kind: 'ragdollAsset',
  documents: ragdollAssetDocuments,
  schema: RagdollAssetFile,
  extension: RAGDOLL_ASSET_EXTENSION,
  noun: 'ragdoll asset',
})
