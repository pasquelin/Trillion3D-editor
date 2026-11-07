import type { AssetKind } from '@/model/project'
import { safeFileName } from '@/model/project'
import { rememberRemoteAssets } from '@/project/remoteAssets'
import { writableWhileOpen, type ProjectAim } from '@/stores/project'
import type { FileSystem } from '@/vfs/types'
import { joinPath } from '@/vfs/types'
import type { Job } from '@shared/domain/job'
import { kept } from '@/helpers/format'
import type { AssetCollector } from './jobManagerContract'

/** A finished output, in the editor's words — its cloud's adapter translated the medium. */
export type RemoteOutput = {
  url: string
  kind: AssetKind
  /** `.glb`, `.png`… */
  extension: string
  /** What the asset itself says it is, when it says: what names the file when nobody else does. */
  words?: string
}

type CollectorDeps = {
  /** Every output of a job, in order; `null` for one that is data about an asset, not a file. */
  retrieveAll: (remoteAssetIds: readonly string[]) => Promise<readonly (RemoteOutput | null)[]>
  download: (url: string) => Promise<Uint8Array>
  /** The folder a job's file of this kind lands in (the role folders of `fs`, `folderFor`'s). */
  folderOf: (fs: FileSystem, kind: AssetKind, job: Job) => Promise<string>
  /**
   * A path no file holds yet, nor one of the `claimed` names the same batch is about to write: a
   * generation never replaces a file. The name found joins `claimed`.
   */
  freePath: (fs: FileSystem, path: string, claimed: Set<string>) => Promise<string>
}

/** A file of the project and the cloud's asset it holds. */
export type RemoteLanding = { assetId: string; path: string }

/** As AI Desktop Studio names a generated asset: its prompt, cut on a word, numbered in a series. */
const NAME_LENGTH = 60

export function generatedName(source: {
  prompt?: string
  label: string
  index: number
  total: number
}): string {
  const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim()
  const written = collapse(source.prompt ?? '') || collapse(source.label)
  const points = [...written]
  const head = points.slice(0, NAME_LENGTH).join('')
  const lastSpace = head.lastIndexOf(' ')
  const cut =
    points.length <= NAME_LENGTH ? written : lastSpace > 0 ? head.slice(0, lastSpace) : head
  const safe = safeFileName(cut)
  return source.total > 1 ? `${safe} ${source.index + 1}` : safe
}

/**
 * Brings a finished job's outputs into the project `aim` names, in the folder `folderOf` says — as
 * AI Desktop Studio files them on its shelves. The downloads and the writes run together; the names
 * are reserved first, so two outputs never claim the same one. Answers which file holds which
 * asset: the lines of the index are the job manager's to write, after these files. Once that
 * project closed or changed, nothing more is written, there nor in the one now open:
 * `ProjectChanged`, until it is open again, when the job is collected anew.
 */
export function createCollector(deps: CollectorDeps): AssetCollector {
  return async (aim, job, remoteAssetIds) => {
    const out = writableWhileOpen(aim)
    const outputs = await deps.retrieveAll(remoteAssetIds)
    // Numbered among the files alone: a model answered with its data is one file, not « 1 ».
    const wanted = outputs.flatMap((output, at) =>
      output ? [{ output, assetId: remoteAssetIds[at] ?? '' }] : [],
    )
    const files = await Promise.all(
      wanted.map(async one => ({ ...one, bytes: await deps.download(one.output.url) })),
    )
    const folders = new Map<string, Promise<string>>()
    const claimed = new Set<string>()
    const placed: (RemoteLanding & { bytes: Uint8Array })[] = []
    for (const [index, { output, assetId, bytes }] of files.entries()) {
      // The person's words first, as ADS's `authored`: the API does not always say them back.
      const prompt = job.prompt ?? output.words
      const name = generatedName({
        ...(prompt ? { prompt } : {}),
        label: job.label,
        index,
        total: files.length,
      })
      const { kind, extension } = output
      const folder = await kept(folders, kind, () => deps.folderOf(out, kind, job))
      const path = await deps.freePath(out, joinPath(folder, `${name}${extension}`), claimed)
      placed.push({ assetId, path, bytes })
    }
    // Every write asks the guard in the same turn: the project leaving refuses all of them, or none.
    const writes = await Promise.allSettled(placed.map(({ path, bytes }) => out.write(path, bytes)))
    const refused = writes.find(write => write.status === 'rejected')
    if (refused) {
      // A write failing otherwise (a full disk, a folder's permission withdrawn) takes back what this
      // batch wrote, best effort: left with no line nor note, those files would sit beside the
      // retry's as « prompt 2 ». The first refusal is what the job fails with.
      const written = placed.filter((_, at) => writes[at]?.status === 'fulfilled')
      await Promise.allSettled(written.map(({ path }) => out.remove(path)))
      throw refused.reason
    }
    return placed.map(({ assetId, path }) => ({ assetId, path }))
  }
}

/**
 * The lines of the index for the files a job landed, in the project `aim` names, for those still
 * where they landed alone: a job that waited for its project closed may find one moved or removed
 * by another tab, and a line never names a path no file holds. Answers those files. Refused
 * (`ProjectChanged`), as the collect is, once that project is no longer the open one.
 */
export async function rememberLanded(
  aim: ProjectAim,
  landed: readonly RemoteLanding[],
): Promise<RemoteLanding[]> {
  const out = writableWhileOpen(aim)
  const found = await Promise.all(
    landed.map(async one => ((await out.stat(one.path)) ? one : null)),
  )
  const there = found.flatMap(one => (one ? [one] : []))
  await rememberRemoteAssets(out, there)
  return there
}
