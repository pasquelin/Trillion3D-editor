import type { ApiFailure, JobFailure } from '@shared/domain/failure'
import { familyOfCloudAsset } from '@shared/domain/cloudAsset'
import type { ModelFamily } from '@shared/domain/model'
import { defined } from '@shared/guards'
import type { AssetKind } from '@/model/project'
import { isOpenProject, ProjectChanged, writableWhileOpen, type ProjectAim } from '@/stores/project'
import { joinPath, type FileSystem } from '@/vfs/types'
import type { LandableAsset } from './assetLibrary'
import { apiFailureOf, landingFailureOf } from './client'
import { generatedName, type RemoteLanding, type RemoteOutput } from './collector'

/**
 * Bringing assets of the library into the project: what AI Desktop Studio's `cloud:pull` does,
 * filed by the same rule as a generation — `generatedFolder`, `generatedName`, a free path, nothing
 * ever replaced. One asset at a time, each with its own outcome: one that fails leaves the rest.
 */

/**
 * - `landed`: written at `path`.
 * - `held`: the project holds it already, at `path`: nothing was written.
 * - `stopped`: its row was stopped while it waited, or `projectChanged`: the project closed or
 *   changed before it was written, or before its line of the index was (its file then landed with
 *   nothing to know it by), which a pull says once for all of them.
 * - `failed`: the API's code, or `storage` for a write the project refused.
 */
export type PullOutcome =
  | { assetId: string; status: 'landed' | 'held'; path: string }
  | { assetId: string; status: 'stopped'; projectChanged?: boolean }
  | { assetId: string; status: 'failed'; error: JobFailure; name?: string }

/** Who follows a pull along: a panel's rows, nothing for a test. */
export type PullWatch = {
  /** Those about to come down, by the name they will be shown under. */
  read: (assets: readonly { id: string; name: string }[]) => void
  /** This one's turn: `false` when it was stopped while it waited. */
  started: (assetId: string) => boolean
  settled: (outcome: PullOutcome) => void
}

type LibraryPullDeps = {
  /** The assets that can land, read afresh: a listing's URL may not last the download. */
  landable: (assetIds: readonly string[]) => Promise<readonly LandableAsset[]>
  download: (url: string) => Promise<Uint8Array>
  /** Where a file of this kind lands among the role folders of `fs` (`folderFor`'s). */
  folderOf: (fs: FileSystem, kind: AssetKind, family?: ModelFamily) => Promise<string>
  freePath: (fs: FileSystem, path: string, claimed: Set<string>) => Promise<string>
  /** Which of these the project already holds, and where (`remoteAssets.ts`). */
  held: (fs: FileSystem, assetIds: readonly string[]) => Promise<ReadonlyMap<string, string>>
  /**
   * Keeps which file holds which asset; refused only once the project is no longer the open one
   * (`ProjectChanged`), as the writes are.
   */
  remember: (fs: FileSystem, landed: readonly RemoteLanding[]) => Promise<void>
  /** Told what a refused call says, which the outcome reduces to a code. */
  note: (error: unknown) => void
  /** The name of the model that made an asset, `null` when it cannot be read. */
  modelName: (modelId: string) => Promise<string | null>
}

export function createLibraryPull(deps: LibraryPullDeps) {
  /**
   * What the file is called, as a generation's is (`createCollector`): the asset's own words (an
   * upload's name, else the prompt it was made from), else the model that made it, the id last.
   */
  const nameOf = async ({ asset }: LandableAsset, { words }: RemoteOutput): Promise<string> => {
    const modelId = asset.generation?.modelId
    const model = words || !modelId ? null : await deps.modelName(modelId)
    return generatedName({
      ...defined({ prompt: words }),
      label: model ?? asset.id,
      index: 0,
      total: 1,
    })
  }

  /**
   * Downloads one asset and writes it in `into`, else where its kind lands; answers the path. `out`
   * refuses the write once its project is no longer the open one (`writableWhileOpen`).
   */
  const land = async (
    out: FileSystem,
    landable: LandableAsset,
    claimed: Set<string>,
    into: string | undefined,
  ) => {
    const { asset } = landable
    const output = await landable.source()
    const bytes = await deps.download(output.url)
    const folder = into ?? (await deps.folderOf(out, output.kind, familyOfCloudAsset(asset)))
    const name = await nameOf(landable, output)
    const path = await deps.freePath(out, joinPath(folder, `${name}${output.extension}`), claimed)
    await out.write(path, bytes)
    return path
  }

  /**
   * Into the project `aim` names, while it is the open one, opened again since or not: the files
   * and their lines of the index land there, or nowhere. `folder`: where a gesture asked the files
   * to land — ADS's `landAssetIn` — else their kind's.
   */
  return async (
    aim: ProjectAim,
    assetIds: readonly string[],
    watch: PullWatch,
    folder?: string,
  ): Promise<PullOutcome[]> => {
    const out = writableWhileOpen(aim)
    const asked = [...new Set(assetIds)]
    const outcomes: PullOutcome[] = []
    const say = (outcome: PullOutcome) => {
      outcomes.push(outcome)
      watch.settled(outcome)
    }
    const stopped = (assetId: string) => say({ assetId, status: 'stopped', projectChanged: true })
    /**
     * Its line of the index, right after its file: a pull that ends after the project left loses
     * no line of what landed before. Not waited for before the next download, so the lines that
     * wait for the index's turn go in one write; landed once its line is written.
     */
    const remembered = (assetId: string, path: string): Promise<void> =>
      deps.remember(out, [{ assetId, path }]).then(
        () => say({ assetId, status: 'landed', path }),
        () => stopped(assetId),
      )

    let held: ReadonlyMap<string, string>
    try {
      held = await deps.held(out, asked)
    } catch (error) {
      // Left before its turn came: none of it is read, nor written.
      if (!(error instanceof ProjectChanged)) throw error
      for (const assetId of asked) stopped(assetId)
      return outcomes
    }
    for (const [assetId, path] of held) say({ assetId, status: 'held', path })
    const wanted = asked.filter(id => !held.has(id))

    let found: readonly LandableAsset[]
    try {
      found = wanted.length > 0 ? await deps.landable(wanted) : []
    } catch (error) {
      deps.note(error)
      const failure: ApiFailure = apiFailureOf(error)
      for (const assetId of wanted) say({ assetId, status: 'failed', error: failure })
      return outcomes
    }

    const known = new Set(found.map(({ asset }) => asset.id))
    // Gone from the account, or a record that is no file: nothing to bring in.
    for (const assetId of wanted) {
      if (!known.has(assetId)) say({ assetId, status: 'failed', error: 'not-found' })
    }
    watch.read(found.map(({ asset }) => ({ id: asset.id, name: asset.name })))

    const claimed = new Set<string>()
    const remembering: Promise<void>[] = []
    for (const landable of found) {
      const assetId = landable.asset.id
      // The project closed or changed: none of the rest is downloaded for it, each stopped as the
      // download that saw it go was.
      if (!isOpenProject(aim)) {
        stopped(assetId)
        continue
      }
      if (!watch.started(assetId)) {
        say({ assetId, status: 'stopped' })
        continue
      }
      try {
        remembering.push(remembered(assetId, await land(out, landable, claimed, folder)))
      } catch (error) {
        if (error instanceof ProjectChanged) {
          stopped(assetId)
          continue
        }
        deps.note(error)
        say({
          assetId,
          status: 'failed',
          error: landingFailureOf(error),
          name: landable.asset.name,
        })
      }
    }
    await Promise.all(remembering)
    return outcomes
  }
}
