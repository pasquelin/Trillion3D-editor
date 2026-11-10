import { useMemo, useState } from 'react'
import { orElse } from '@shared/promises'
import type { AssetType } from '@shared/domain/asset'
import { useContentStore } from '@/features/content/contentStore'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { ofKinds, type AssetListing } from '@/hooks/useProjectAssets'
import { useProjectPaths } from '@/hooks/useProjectPaths'
import { isCompiledManifest, modelFolderOfManifest } from '@/model/compiledModel'
import { assetBytes, assetOf, projectAssetsNow } from '@/project/references'
import { fileChoiceOf, type AssetChoice } from './assetChoice'

const NOTHING: readonly string[] = []

type AssetChoicesInput = {
  accepts: readonly AssetType[]
  /** Of the project's files, those offered, where it is not every file of the kinds taken. */
  only?: AssetListing
  /** The files offered, where the host lists them itself: of a material type, a sky's pictures. */
  files?: readonly string[]
  /** Choices of no file, listed before the files. */
  extras?: readonly AssetChoice[]
  /** Files never offered: a material's own file, a layer whose chain comes back to it. */
  without?: readonly string[]
  value: string | null
}

/**
 * What a field offers, from the project's one listing (`useProjectPaths`, shared by every field of
 * the same kinds and filtered once per change): its choices, the one it holds, and the files alone
 * for the picker window. The file held stays offered, even one the field would leave out: what is
 * to change is seen.
 */
export function useAssetChoices({
  accepts,
  only,
  files,
  extras,
  without = NOTHING,
  value,
}: AssetChoicesInput) {
  const listing = only ?? ofKinds(accepts)
  const indexed = useProjectPaths(listing.keep, listing.key)
  const listed = files ?? indexed
  const offered = useMemo(
    () =>
      without.length ? listed.filter(path => path === value || !without.includes(path)) : listed,
    [listed, value, without],
  )
  const choices = useMemo(
    () => [...(extras ?? []), ...offered.map(fileChoiceOf)],
    [extras, offered],
  )
  const byId = useMemo(() => new Map(choices.map(choice => [choice.id, choice])), [choices])
  // The files alone, the host's own among its choices included: what the picker window shows.
  const paths = useMemo(
    () => choices.flatMap(choice => (choice.file ? [choice.id] : [])),
    [choices],
  )
  const held = value === null ? undefined : byId.get(value)
  return { choices, byId, held, paths }
}

/**
 * The file picked in the Content Browser, as this field would hold it: a compiled model picked as
 * its folder is held by its manifest. Undefined when nothing is picked; null when what is picked
 * is not something the field offers.
 */
export function usePickedInBrowser(
  byId: ReadonlyMap<string, AssetChoice>,
): string | null | undefined {
  const picked = useContentStore(state => state.selection.at(-1))
  return useMemo(() => {
    if (picked === undefined) return undefined
    if (byId.get(picked)?.file) return picked
    for (const choice of byId.values())
      if (
        choice.file &&
        isCompiledManifest(choice.id) &&
        modelFolderOfManifest(choice.id) === picked
      )
        return choice.id
    return null
  }, [byId, picked])
}

/** An asset's weight on disk — a model's whole folder — read again when the files settle. */
export function useAssetBytes(path: string | null): number {
  const [bytes, setBytes] = useState(0)
  useFilesSettled(
    async (fs, alive) => {
      if (!path) return setBytes(0)
      const assets = await orElse(projectAssetsNow(fs), null)
      const asset = assets && assetOf(assets, path)
      if (alive()) setBytes(assets && asset ? assetBytes(assets, asset) : 0)
    },
    [path],
  )
  return bytes
}
