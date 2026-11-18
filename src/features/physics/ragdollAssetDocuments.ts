import { ragdollAssetFileOf, type RagdollAssetFile } from '@/model/ragdollAsset'
import { createFileDocuments } from '@/stores/fileDocuments'

/** The ragdoll assets the editor holds, by path: what the tab shows and `ragdollAsset.*` edits. */
export const ragdollAssetDocuments = createFileDocuments<RagdollAssetFile>({
  parse: ragdollAssetFileOf,
})
