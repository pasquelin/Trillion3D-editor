import { openEntry } from '@/features/content/contentCommands'
import { endImport, queueImports, startImport } from '@/features/content/ImportProgress/importQueue'
import { compileModels } from '@/features/generation/landing'
import { fetchOne, pullThroughAction } from '@/helpers/assetDrag'
import { keyedQueue } from '@/helpers/keyedQueue'
import { i18n } from '@/i18n/i18n'
import { generation } from '@/services/generation'
import { failureMessageKey } from '@/services/failureMessage'
import type { PullOutcome } from '@/services/provider/libraryPull'
import { writeLog } from '@/stores/editor'
import { isOpenProject, type ProjectAim } from '@/stores/project'
import { dirname } from '@/vfs/types'
import { markMoving, unmarkMoving } from './cloudStore'

/**
 * A download, from the press to the last byte: the tile's mark, the band above the browser while it
 * runs and for what failed, the line in the Output Log, a model's compilation — everything
 * `cloud.pull` does beside the bytes. Nothing joins the scene. What happens next is the gesture's:
 * `openFetched`, `askPull`.
 */

/** One transfer at a time, as ADS's `useCloud` holds it; a second press waits its turn. */
const turns = keyedQueue()

type Failed = Extract<PullOutcome, { status: 'failed' }>

/**
 * Into the project `aim` names, taken when the pull was asked: one queued behind another lands
 * there, or nowhere, whatever opened meanwhile. `folder`: where a drop on a folder asked them to
 * land, else where their kind lands.
 */
export function pullAssets(
  aim: ProjectAim,
  assetIds: readonly string[],
  folder?: string,
): Promise<PullOutcome[]> {
  const started = Date.now()
  markMoving(assetIds)
  return turns('pull', async () => {
    const rows = new Map<string, string>()
    const unread: Failed[] = []
    const outcomes = await generation.library.pull(
      aim,
      assetIds,
      {
        read: assets => {
          const ids = queueImports(assets.map(asset => asset.name))
          assets.forEach((asset, at) => rows.set(asset.id, ids[at] ?? ''))
        },
        started: id => startImport(rows.get(id) ?? '', 'fetching'),
        settled: outcome => {
          const row = rows.get(outcome.assetId)
          // Refused before its file was read, it has no row: such refusals are said together.
          if (row === undefined && outcome.status === 'failed') unread.push(outcome)
          else settleRow(outcome, row)
        },
      },
      folder,
    )
    sayUnread(unread)
    const back = isOpenProject(aim)
    // The assets it stopped are said in one line, not one each, their rows gone as a success's:
    // also when the project, left meanwhile, is open again at the end.
    const left = outcomes.some(one => one.status === 'stopped' && one.projectChanged === true)
    if (!back || left)
      writeLog(
        'warning',
        'cloud',
        i18n.t(back ? 'content.log.pullProjectBack' : 'content.log.pullProjectChanged'),
      )
    // What landed is in the project it left: nothing is compiled or offered against the one open.
    if (!back) return outcomes
    await compileModels(outcomes.flatMap(one => (one.status === 'landed' ? [one.path] : [])))
    return outcomes
  }).finally(() => unmarkMoving(assetIds, started))
}

/** A row goes as its file lands; what failed stays, saying why, until it is dismissed. */
function settleRow(outcome: PullOutcome, row: string | undefined): void {
  const t = i18n.t.bind(i18n)
  if (outcome.status === 'landed')
    writeLog('info', 'cloud', t('content.log.imported', { path: outcome.path }))
  if (outcome.status === 'failed') {
    const reason = failureMessageKey(outcome.error)
    const name = outcome.name ?? outcome.assetId
    writeLog('error', 'cloud', t('content.log.failed', { name, error: t(reason) }))
    if (row !== undefined) endImport(row, true, reason)
    return
  }
  if (row !== undefined) endImport(row, false)
}

/**
 * The refusals that came before any file was read — a key refused for fifty assets is one thing
 * gone wrong, and one row and one line say it, not fifty.
 */
function sayUnread(unread: readonly Failed[]): void {
  const t = i18n.t.bind(i18n)
  const byReason = new Map<string, string[]>()
  // By id: refused before the listing was read, none of them has a name yet.
  for (const { error, assetId } of unread) {
    const reason = failureMessageKey(error)
    const ids = byReason.get(reason)
    if (ids) ids.push(assetId)
    else byReason.set(reason, [assetId])
  }
  for (const [reason, names] of byReason) {
    const [only] = names
    const name = names.length === 1 && only ? only : t('assets.count', { count: names.length })
    writeLog('error', 'cloud', t('content.log.failed', { name, error: t(reason) }))
    const [row = ''] = queueImports([name])
    endImport(row, true, reason)
  }
}

/**
 * A tile double-clicked: it comes down, then opens, as ADS's `openFetched`. A model is shown in its
 * folder (`files.open`), never placed. Nothing opens when it did not come: its row says why.
 */
export async function openFetched(remoteAssetId: string): Promise<void> {
  const asset = await fetchOne(remoteAssetId)
  if (asset) await openEntry({ path: asset.id, asset: asset.type })
}

/**
 * The bar's button or the menu's row, on any number of assets: they come down and nothing opens,
 * so a notification says where they went and shows them on a press. One per folder and per answer:
 * twelve pictures are one thing, not twelve to close.
 */
export async function askPull(assetIds: readonly string[]): Promise<void> {
  const groups = new Map<string, { held: boolean; paths: string[] }>()
  for (const { path, alreadyHere = false } of await pullThroughAction(assetIds)) {
    if (path === undefined) continue
    const key = `${alreadyHere}|${dirname(path)}`
    const group = groups.get(key) ?? { held: alreadyHere, paths: [] }
    group.paths.push(path)
    groups.set(key, group)
  }
  for (const { held, paths } of groups.values()) {
    const [first = ''] = paths
    const text = held
      ? i18n.t('assets.heldIn', { folder: dirname(first) || '/' })
      : i18n.t('jobs.filed', { count: paths.length, path: first })
    writeLog('info', 'cloud', text, { reveal: first, announce: true })
  }
}
