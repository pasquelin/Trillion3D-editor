import { isCloudAssetType, type CloudAssetType } from '@shared/domain/cloudAsset'
import { selectedValues, type CollectionState } from '@/helpers/collectionState'

/**
 * What the library narrows by — ADS's `Asset/Browser/facets.ts`. A second library (« Communauté »,
 * ADS's `published`) is a value of `LIBRARY_SOURCES`, not a branch.
 */
export const TYPE_FACET = 'type'

/** The kinds the library is narrowed to, none for all of them. */
export function libraryTypes(state: CollectionState): CloudAssetType[] {
  return selectedValues(state, TYPE_FACET).filter(isCloudAssetType)
}

/** A library the Content Browser can show in place of a project folder. */
export type LibrarySource = 'mine'

/** The account's own library, `mine`: what its key opens onto. */
export const LIBRARY_SOURCES: readonly LibrarySource[] = ['mine']
