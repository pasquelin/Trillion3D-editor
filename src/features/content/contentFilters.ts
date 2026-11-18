import { AssetKind } from '@shared/domain/assetKind'
import { isUnder } from '@shared/domain/folder'
import { currentNames } from '@shared/legacyNames'
import { selectedValues, type CollectionState } from '@/helpers/collectionState'
import { useContentStore } from './contentStore'
import type { ListedEntry } from './fileOps'
import { KIND_ICON } from './kindStyle'

/**
 * The asset type filters, on the editor's kinds. Held as a
 * facet of ADS's `CollectionState` — `selections.kind` — so the view persists in the shape ADS
 * writes, and no version bump drops anyone's view.
 */
export const KIND_FACET = 'kind'

/** Every kind a filter can keep, in the order the glyph table lists them. */
// `as`: `Object.keys` widens the keys to `string`, and `KIND_ICON` is keyed by every `AssetKind`.
export const FILTER_KINDS = Object.keys(KIND_ICON) as AssetKind[]

const isAssetKind = (value: unknown): value is AssetKind =>
  FILTER_KINDS.some(kind => kind === value)

/** The kinds the browser keeps, none when it keeps everything: a kind a view saved under its
 *  earlier name (`physicsAsset`) read as the one it took (`currentNames`), and kept once. */
export const kindFilters = (state: CollectionState): AssetKind[] => [
  ...new Set(
    selectedValues(state, KIND_FACET)
      .map(value => currentNames(AssetKind, value))
      .filter(isAssetKind),
  ),
]

/** The view keeping exactly these kinds; an empty list drops the facet, which shows everything. */
export function withKindFilters(
  state: CollectionState,
  kinds: readonly AssetKind[],
): CollectionState {
  const selections = { ...state.selections }
  const kept = FILTER_KINDS.filter(kind => kinds.includes(kind))
  if (kept.length) selections[KIND_FACET] = kept
  else delete selections[KIND_FACET]
  return { ...state, selections }
}

/** One kind turned on or off. */
export function toggledKind(state: CollectionState, kind: AssetKind): CollectionState {
  const kinds = kindFilters(state)
  return withKindFilters(
    state,
    kinds.includes(kind) ? kinds.filter(one => one !== kind) : [...kinds, kind],
  )
}

/** The kinds kept once `kind` is turned on or off in the view shown: what a filter row asks for. */
export const toggledFilters = (kind: AssetKind): AssetKind[] =>
  kindFilters(toggledKind(useContentStore.getState().collection, kind))

/**
 * The entries of the kinds kept. A folder is no kind: with a filter on, the browser shows files,
 * found under the folder browsed and those it holds: the filter reaches down recursively.
 */
export const entriesOfKinds = (
  entries: readonly ListedEntry[],
  kinds: readonly AssetKind[],
): ListedEntry[] => entries.filter(entry => entry.asset !== 'folder' && kinds.includes(entry.asset))

/**
 * Whether a collection holds the entry: a file by its path, a compiled model by its manifest — or
 * by any path under its folder, since a model compiled again may name another cache.
 */
export function inCollection(entry: ListedEntry, members: ReadonlySet<string>): boolean {
  if (members.has(entry.path)) return entry.kind === 'file'
  return entry.manifest !== undefined && [...members].some(path => isUnder(path, entry.path))
}
