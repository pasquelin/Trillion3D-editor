import { fileFamily } from '@/features/document/fileDocumentFamily'
import { PHYSICS_ASSET_EXTENSION, PhysicsAsset } from '@/model/physicsAsset'
import { physicsAssetDocuments } from './physicsAssetDocuments'

/** Physics assets as one family of files: held, edited a step at a time, saved, listed. */
export const physicsAssetFamily = fileFamily({
  kind: 'physicsAsset',
  documents: physicsAssetDocuments,
  schema: PhysicsAsset,
  extension: PHYSICS_ASSET_EXTENSION,
  noun: 'physics asset',
})
