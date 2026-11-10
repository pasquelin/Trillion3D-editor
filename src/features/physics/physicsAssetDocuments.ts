import { physicsAssetOf, type PhysicsAsset } from '@/model/physicsAsset'
import { createFileDocuments } from '@/stores/fileDocuments'

/** The physics assets the editor holds, by path: what the tab shows and `physicsAsset.*` edits. */
export const physicsAssetDocuments = createFileDocuments<PhysicsAsset>({ parse: physicsAssetOf })
