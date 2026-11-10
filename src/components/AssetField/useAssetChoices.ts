import { useMemo, useState } from 'react'
import { isUnder } from '@shared/domain/folder'
import { orElse } from '@shared/promises'
import type { AssetType } from '@shared/domain/asset'
import { cachedOn } from '@/engines/core/cachedOn'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { ofKinds, type AssetListing } from '@/hooks/useProjectAssets'
import { useProjectPaths } from '@/hooks/useProjectPaths'
import { isCompiledManifest, modelFolderOfManifest } from '@/model/compiledModel'
import { projectFiles } from '@/project/untilFilesChange'
import type { FileEntry } from '@/vfs/types'
import { fileChoiceOf, type AssetChoice } from './assetChoice'

const NOTHING: readonly string[] = []
const NO_EXTRAS: readonly AssetChoice[] = []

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

/** What a field's list offers: its choices, each by its id, and the files alone for the window. */
export type AssetOffer = {
  choices: readonly AssetChoice[]
  byId: ReadonlyMap<string, AssetChoice>
  paths: readonly string[]
}

const offerOf = (choices: readonly AssetChoice[]): AssetOffer => ({
  choices,
  byId: new Map(choices.map(choice => [choice.id, choice])),
  paths: choices.flatMap(choice => (choice.file ? [choice.id] : [])),
})

/** What a closed field reads of a listing, once for every field showing it: its paths as a set,
 *  and each compiled model's manifest by its folder — what a Content Browser pick of a model is. */
type Listed = { has: ReadonlySet<string>; manifests: ReadonlyMap<string, string> }

const derived = new WeakMap<readonly string[], Listed>()
/** A listing's whole offer, built the first time a field showing it opens its list. */
const listedOffers = new WeakMap<readonly string[], AssetOffer>()

const listedOf = (listed: readonly string[]): Listed =>
  cachedOn(derived, listed, () => ({
    has: new Set(listed),
    manifests: new Map(
      listed.flatMap(path =>
        isCompiledManifest(path) ? [[modelFolderOfManifest(path), path]] : [],
      ),
    ),
  }))

/**
 * What a field offers, from the project's one listing (`useProjectPaths`, shared by every field of
 * the same kinds and filtered once per change), or the host's own files — no listing read then.
 * Closed, a field names what it holds from its value alone; its whole list is built when it opens
 * (`open`), and kept per listing where the host adds nothing to it. The file held stays offered,
 * even one the field would leave out: what is to change is seen.
 */
export function useAssetChoices(
  { accepts, only, files, extras = NO_EXTRAS, without = NOTHING, value }: AssetChoicesInput,
  open: boolean,
) {
  const listing = only ?? ofKinds(accepts)
  const indexed = useProjectPaths(files ? null : listing.keep, listing.key)
  const listed = files ?? indexed
  const { has, manifests } = listedOf(listed)

  /** Whether the file `path` is one the field offers: a drop, a Content Browser pick. */
  const offers = (path: string): boolean =>
    (has.has(path) && (path === value || !without.includes(path))) ||
    extras.some(extra => extra.file && extra.id === path)

  const held = useMemo(() => {
    if (value === null) return undefined
    // A file of the listing wins over a choice of the same id, as the list's own index has it.
    return has.has(value) ? fileChoiceOf(value) : extras.find(extra => extra.id === value)
  }, [extras, has, value])

  const offerNow = (): AssetOffer => {
    if (extras.length === 0 && without.length === 0)
      return cachedOn(listedOffers, listed, () => offerOf(listed.map(fileChoiceOf)))
    const kept = without.length
      ? listed.filter(path => path === value || !without.includes(path))
      : listed
    return offerOf([...extras, ...kept.map(fileChoiceOf)])
  }
  // Built while the list is open alone, kept while what it reads holds; the window's press builds
  // its own (`offerNow`).
  const offer = useMemo(() => (open ? offerNow() : null), [open, extras, listed, value, without])

  /**
   * What the field would hold of a Content Browser pick: the file itself, or the manifest of the
   * compiled model picked as its folder; null when it offers neither.
   */
  const takenOf = (picked: string): string | null => {
    if (offers(picked)) return picked
    const manifest =
      manifests.get(picked) ??
      extras.find(
        extra =>
          extra.file && isCompiledManifest(extra.id) && modelFolderOfManifest(extra.id) === picked,
      )?.id
    return manifest !== undefined && offers(manifest) ? manifest : null
  }

  return { held, offer, offerNow, offers, takenOf }
}

/** A listing's files by path: one lookup per field rather than a walk. */
const sizesOf = new WeakMap<readonly FileEntry[], ReadonlyMap<string, number>>()

/** An asset's weight on disk in a listing: a file's own, a compiled model's whole folder's. */
function bytesIn(files: readonly FileEntry[], path: string): number {
  if (!isCompiledManifest(path))
    return (
      cachedOn(sizesOf, files, () => new Map(files.map(file => [file.path, file.size]))).get(
        path,
      ) ?? 0
    )
  const folder = modelFolderOfManifest(path)
  let total = 0
  for (const file of files) if (isUnder(file.path, folder)) total += file.size
  return total
}

/** An asset's weight on disk — a model's whole folder — read again when the files settle. */
export function useAssetBytes(path: string | null): number {
  const [bytes, setBytes] = useState(0)
  useFilesSettled(
    async (fs, alive) => {
      if (!path) return setBytes(0)
      const files = await orElse(projectFiles(fs), null)
      if (alive()) setBytes(files ? bytesIn(files, path) : 0)
    },
    [path],
  )
  return bytes
}
