import type { AccountSummary, AccountsResult } from '@shared/domain/account'
import type { CloudPage, CloudQuery } from '@shared/domain/cloudAsset'
import { CLOUD_PROVIDERS, SCENARIO_CLOUD, type CloudProviderId } from '@shared/domain/aiCloud'
import type { ApiFailure } from '@shared/domain/failure'
import type { CostEstimate, Job, JobProgress, JobTarget } from '@shared/domain/job'
import type { FolderRole } from '@shared/domain/folderRole'
import type { ModelDescriptor, ModelFamily, ModelPage, ModelQuery } from '@shared/domain/model'
import type { PlanAccess } from '@shared/domain/plan'
import { isPlainRecord } from '@shared/guards'
import { orElse } from '@shared/promises'
import { parsedJson } from '@shared/text'
import { kept } from '@/helpers/format'
import { listeners } from '@/helpers/listeners'
import { newId } from '@/helpers/ids'
import { sameValues } from '@/helpers/objects'
import { i18n } from '@/i18n/i18n'
import { fetchBytes } from '@/runtime/assetRead'
import { writeLog } from '@/stores/editor'
import { currentProject, fileRevision, useProjectStore, type ProjectAim } from '@/stores/project'
import { freePathAmong, landingFolder } from '@/features/content/fileOps'
import type { AssetKind } from '@/model/project'
import type { FileSystem } from '@/vfs/types'
import { onDisk } from '@/project/fileOps'
import { heldRemoteAssets, rememberRemoteAssets } from '@/project/remoteAssets'
import { folderFor } from '@/project/roleFolders'
import {
  accountFingerprint,
  activateAccount,
  activeAccountFor,
  addAccount,
  createAccountStore,
  removeAccount,
  renameAccount,
  type StoredAccount,
} from './provider/accounts'
import { apiFailureOf, describeFailure, reduced } from './provider/client'
import { adapterOf, adapterOfModel, type CloudServices } from './provider/clouds'
import { rememberLanded } from './provider/collector'
import type { LandableAsset } from './provider/assetLibrary'
import { createJobManager } from './provider/jobManagerFactory'
import { createJobStore } from './provider/jobStore'
import { createLibraryPull, type PullOutcome, type PullWatch } from './provider/libraryPull'
import { createRateLimiters, limitedTransport } from './provider/rateLimiter'
import { createRetry } from './provider/retry'

/**
 * The generation service, in the page: what AI Desktop Studio's main process runs behind its
 * `accounts` and `provider` bridges (`serviceProvider.ts`, `serviceJobs.ts`), with the same
 * calls, so the panels ported from it keep their shape. The keys, the rate limit, the job loop
 * and the downloads all live here; panels and actions only call through `generation`.
 */

/** Jobs run at once — ADS's default `generation.concurrentJobs`. */
const CONCURRENT_JOBS = 2
/** Retries of a refused call — ADS's default `generation.maxRetries`. */
const MAX_RETRIES = 3

const delay = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })

/** Logged without the request: the status and the body the API answered, never the key. */
function note(scope: string, error: unknown): void {
  writeLog('warning', scope, describeFailure(error))
}

const store = createAccountStore()
const limiters = createRateLimiters({ now: () => performance.now(), delay })

/**
 * The families filed by what they make rather than by their file's kind — AI Desktop Studio's
 * `roleForAsset`: a picture serving a material stands with the materials, a panorama with the
 * skyboxes. Every other file goes where its kind lands (`KIND_ROLES`).
 */
const FAMILY_ROLES: Partial<Record<ModelFamily, FolderRole>> = {
  texture: 'materials',
  skybox: 'skyboxes',
}

async function generatedFolder(
  fs: FileSystem,
  kind: AssetKind,
  family?: ModelFamily,
): Promise<string> {
  const role = family && FAMILY_ROLES[family]
  return role ? folderFor(role, fs) : landingFolder(kind, fs)
}

const cloudDeps = {
  transport: limitedTransport(limiters, (input, init) => fetch(input, init)),
  note,
  revisionOf: fileRevision,
  folderOf: generatedFolder,
  freePath: (fs: FileSystem, path: string, claimed: Set<string>) =>
    freePathAmong(onDisk(fs), path, claimed),
  // Signed URLs served with CORS, read without credentials as `COEP: credentialless` asks.
  download: (url: string) => fetchBytes(url, { credentials: 'omit' }),
}

/**
 * The services of each account, built once per key: a key's credentials never change, so only
 * removing the account drops them — and with them the caches that belonged to that key.
 */
const built = new Map<string, CloudServices>()

function servicesOf(account: StoredAccount): CloudServices | null {
  const adapter = adapterOf(account.providerId)
  return adapter ? kept(built, account.id, () => adapter.build(account, cloudDeps)) : null
}

/** The active key of a cloud and its services, or `null` when none is held. */
function activeOf(cloud: CloudProviderId) {
  const account = activeAccountFor(store.book(), cloud)
  const services = account ? servicesOf(account) : null
  return account && services ? { account, services } : null
}

/** The active key of the cloud a model belongs to. */
function activeForModel(modelId: string) {
  const adapter = adapterOfModel(modelId)
  return adapter ? activeOf(adapter.id) : null
}

/** The services that answer for a model, once the keys are read: its cloud's active key. */
async function servicesForModel(modelId: string): Promise<CloudServices> {
  await store.ready
  const held = activeForModel(modelId)
  // `missing` reads « no key for this » wherever the code is translated.
  if (!held) throw new Error('missing')
  return held.services
}

const progress = listeners<JobProgress>()
const jobsChanged = listeners<readonly Job[]>()
const accountsChanged = listeners<AccountSummary[]>()
/** The key in force of some cloud changed, once the keys were read. */
const activeChanged = listeners()

/**
 * One tab follows a job: each holds a Web Lock per job it follows, until it settles or waits for
 * its project. A tab opened beside it does not resume what the first one is following — it would
 * poll it twice and write its output twice.
 */
const heldJobs = new Map<string, () => void>()

function claimJob(id: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('locks' in navigator)) return Promise.resolve(true)
  return new Promise(answer => {
    navigator.locks
      .request(`t3d-editor:job:${id}`, { ifAvailable: true }, lock => {
        answer(lock !== null)
        return lock === null ? undefined : new Promise<void>(release => heldJobs.set(id, release))
      })
      // A page that may not take locks (a sandboxed frame) follows its jobs as one with none does.
      .catch(() => answer(true))
  })
}

function releaseJob(id: string): void {
  heldJobs.get(id)?.()
  heldJobs.delete(id)
}

const jobStore = createJobStore()

const jobs = createJobManager({
  accounts: {
    active: targetId => {
      const held = activeForModel(targetId)
      return held
        ? { id: accountFingerprint(held.account.credentials), account: held.services }
        : null
    },
    of: fingerprint => {
      const account = store
        .book()
        .accounts.find(one => accountFingerprint(one.credentials) === fingerprint)
      return account ? servicesOf(account) : null
    },
  },
  project: currentProject,
  index: rememberLanded,
  claim: claimJob,
  release: releaseJob,
  persist: async (unfinished, handled) => {
    try {
      await jobStore.write(unfinished, handled)
    } catch (error) {
      note('jobs', error)
    }
  },
  concurrency: CONCURRENT_JOBS,
  maxRetries: MAX_RETRIES,
  onProgress: progress.emit,
  onListChanged: jobsChanged.emit,
  record: report => writeLog(report.level, 'generator', i18n.t(report.messageKey, report.params)),
  now: () => new Date().toISOString(),
  newId: () => `job_${newId()}`,
  sleep: delay,
})

/** The key in force per cloud, as last told: what a cache of answers is dropped on. */
let lastActive = store.book().activeByProvider

store.onChange(book => {
  for (const id of built.keys()) {
    if (!book.accounts.some(account => account.id === id)) built.delete(id)
  }
  accountsChanged.emit(store.summaries())
  if (sameValues(book.activeByProvider, lastActive)) return
  lastActive = book.activeByProvider
  activeChanged.emit()
})

/**
 * Picks up the generations of a project no tab is following, once the keys they run on are read —
 * as ADS does, on opening the project: a job of a project closed waits for it, rather than taking
 * a slot of the open one's.
 */
async function resumeStored(projectPath: string): Promise<void> {
  const [stored] = await Promise.all([jobStore.read(), store.ready])
  await jobs.resume(stored.filter(job => job.projectPath === projectPath))
}

const resumeOpen = (record: { id: string } | null): void => {
  if (record) void resumeStored(record.id).catch((error: unknown) => note('jobs', error))
}

// The keys read are the baseline, not a change: every call below waits for them too, so nothing
// asked before them needs asking again.
void store.ready.then(() => {
  lastActive = store.book().activeByProvider
})

// The project open at start, then each one opened — which collects what finished for it
// meanwhile, the promise the line « its result waits for you in that project » makes.
resumeOpen(useProjectStore.getState().record)
useProjectStore.subscribe(({ record }, previous) => {
  if (record?.id !== previous.record?.id) resumeOpen(record)
})

/** The cursor of each cloud a cross-cloud cursor holds, as `joinedCursor` wrote it. */
const cursorsOf = (value: string | undefined): Record<string, string> | null => {
  const parsed = value ? parsedJson(value) : undefined
  if (!isPlainRecord(parsed)) return null
  return Object.fromEntries(
    Object.entries(parsed).flatMap(([cloud, cursor]) =>
      typeof cursor === 'string' ? [[cloud, cursor]] : [],
    ),
  )
}

/**
 * What a page across clouds answers beside its items: each cloud's own cursor in one (`null` once
 * none has more), and the first refusal, which leaves the others' items on the page.
 */
function joinedCursor(
  pages: readonly { cloud: string; page: { cursor: string | null; refused?: ApiFailure } }[],
): { cursor: string | null; refused?: ApiFailure } {
  const next = Object.fromEntries(
    pages.flatMap(({ cloud, page }) => (page.cursor === null ? [] : [[cloud, page.cursor]])),
  )
  const refused = pages.find(({ page }) => page.refused)?.page.refused
  return {
    cursor: Object.keys(next).length > 0 ? JSON.stringify(next) : null,
    ...(refused ? { refused } : {}),
  }
}

/**
 * A search across the clouds serving the query, together. The cursor holds each cloud's own
 * cursor (`{"scenario":"…"}`): the next page asks every cloud that still has one, and a cloud
 * that refuses leaves the others' models on the page.
 */
async function searchModels(query: ModelQuery = {}): Promise<ModelPage> {
  await store.ready
  const following = cursorsOf(query.cursor)
  const clouds = CLOUD_PROVIDERS.filter(
    cloud =>
      (query.family === undefined || cloud.families.includes(query.family)) &&
      (following === null || following[cloud.id] !== undefined),
  ).flatMap(cloud => {
    const held = activeOf(cloud.id)
    return held ? [{ id: cloud.id, registry: held.services.registry }] : []
  })
  if (clouds.length === 0) return { items: [], cursor: null, refused: 'missing' }

  const { cursor: _, ...rest } = query
  const pages = await Promise.all(
    clouds.map(async cloud => ({
      cloud: cloud.id,
      page: await cloud.registry.search({
        ...rest,
        ...(following?.[cloud.id] ? { cursor: following[cloud.id] } : {}),
      }),
    })),
  )
  return { items: pages.flatMap(({ page }) => page.items), ...joinedCursor(pages) }
}

const askAgain = createRetry({ maxRetries: MAX_RETRIES, sleep: delay })

/** A read of the library: asked again while the API is only busy, then reduced to a code. */
const libraryRead = <T>(scope: string, read: () => Promise<T>): Promise<T> =>
  reduced(
    () => askAgain(read),
    error => note(scope, error),
  )

/** The clouds offering a library, whose key is held. */
function heldLibraries() {
  return CLOUD_PROVIDERS.flatMap(cloud => {
    const library = activeOf(cloud.id)?.services.library
    return library ? [{ id: cloud.id, library }] : []
  })
}

/**
 * One page of what the accounts already made, across the clouds that keep one, as `searchModels`
 * pages across its clouds: the cursor holds each cloud's own, and a cloud that refuses leaves the
 * others' assets on the page. No key at all answers `missing`, never an empty library.
 */
async function browseLibrary(query: CloudQuery = {}): Promise<CloudPage> {
  await store.ready
  const following = cursorsOf(query.cursor)
  const clouds = heldLibraries().filter(
    cloud => following === null || following[cloud.id] !== undefined,
  )
  if (clouds.length === 0) return { assets: [], cursor: null, refused: 'missing' }

  const { cursor: _, ...rest } = query
  const pages = await Promise.all(
    clouds.map(async ({ id, library }): Promise<{ cloud: string; page: CloudPage }> => {
      const asked = { ...rest, ...(following?.[id] ? { cursor: following[id] } : {}) }
      try {
        return { cloud: id, page: await libraryRead('library.browse', () => library.browse(asked)) }
      } catch (error) {
        return { cloud: id, page: { assets: [], cursor: null, refused: apiFailureOf(error) } }
      }
    }),
  )
  return {
    assets: pages.flatMap(({ page }) => page.assets),
    ...joinedCursor(pages),
    seen: pages.flatMap(({ page }) => page.seen ?? page.assets.map(asset => asset.id)),
  }
}

/** The assets that can land, each cloud asked for what the one before did not know. */
async function landableAssets(assetIds: readonly string[]): Promise<LandableAsset[]> {
  const found: LandableAsset[] = []
  for (const { library } of heldLibraries()) {
    const known = new Set(found.map(({ asset }) => asset.id))
    const left = assetIds.filter(id => !known.has(id))
    if (left.length > 0) {
      found.push(...(await libraryRead('library.read', () => library.landable(left))))
    }
  }
  return found
}

const pullAssets = createLibraryPull({
  landable: landableAssets,
  download: cloudDeps.download,
  folderOf: cloudDeps.folderOf,
  freePath: cloudDeps.freePath,
  held: heldRemoteAssets,
  remember: rememberRemoteAssets,
  note: error => cloudDeps.note('library.pull', error),
  // Read through the catalogue's cache: a library of one model asks for it once.
  modelName: async modelId => {
    const described = servicesForModel(modelId).then(held => held.registry.describe(modelId))
    return (await orElse(described, null))?.name ?? null
  },
})

/** What the accounts already made: to browse, and to bring into the project `aim` names. */
const library = {
  browse: browseLibrary,
  pull: async (
    aim: ProjectAim,
    assetIds: readonly string[],
    watch: PullWatch,
    folder?: string,
  ): Promise<PullOutcome[]> => {
    await store.ready
    return await pullAssets(aim, assetIds, watch, folder)
  },
}

/** The calls of ADS's `accounts` bridge. */
const accounts = {
  list: async (): Promise<AccountSummary[]> => {
    await store.ready
    return store.summaries()
  },
  add: async (
    name: string,
    key: string,
    secret: string,
    providerId: CloudProviderId,
  ): Promise<AccountsResult> =>
    await store.change(book =>
      addAccount(book, {
        id: newId(),
        name,
        credentials: { key: key.trim(), secret: secret.trim() },
        providerId,
      }),
    ),
  rename: async (id: string, name: string) =>
    await store.change(book => renameAccount(book, id, name)),
  remove: async (id: string) => await store.change(book => removeAccount(book, id)),
  activate: async (id: string) => await store.change(book => activateAccount(book, id)),
  onChange: accountsChanged.on,
  /** The key in force of a cloud changed, here or in another tab: what a cache of answers drops. */
  onActiveChange: activeChanged.on,
}

/** Whether the active key of a cloud answers — ADS's `settings.authState`. */
export type AuthState = { authenticated: true } | { authenticated: false; reason: ApiFailure }

/** The calls of ADS's `provider` bridge. */
const provider = {
  authState: async (cloud: CloudProviderId = SCENARIO_CLOUD): Promise<AuthState> => {
    await store.ready
    const held = activeOf(cloud)
    if (!held) return { authenticated: false, reason: 'missing' }
    try {
      await held.services.probe()
      return { authenticated: true }
    } catch (error) {
      note('accounts.probe', error)
      return { authenticated: false, reason: apiFailureOf(error) }
    }
  },
  searchModels,
  /** Signed pictures of a cloud's example assets (`ModelSummary.previewAssetId`). */
  modelPreviews: async (
    assetIds: readonly string[],
    cloud: CloudProviderId = SCENARIO_CLOUD,
  ): Promise<Record<string, string>> => {
    await store.ready
    return (await activeOf(cloud)?.services.registry.previews(assetIds)) ?? {}
  },
  describeModel: async (modelId: string): Promise<ModelDescriptor> =>
    await reduced(
      async () => await (await servicesForModel(modelId)).registry.describe(modelId),
      error => note('models.describe', error),
    ),
  plan: async (cloud: CloudProviderId = SCENARIO_CLOUD): Promise<PlanAccess | null> => {
    await store.ready
    return (await activeOf(cloud)?.services.plan?.access()) ?? null
  },
  /**
   * Queues a generation, named after its model as ADS names a job. The panel hands the name it
   * already holds; an agent's call has the model described first (from cache when it can).
   */
  generate: async (modelId: string, body: Record<string, unknown>, label?: string) => {
    await store.ready
    const described = async () =>
      (await (await servicesForModel(modelId)).registry.describe(modelId)).name
    const name = label ?? (await orElse(described(), modelId))
    return jobs.submit({ id: modelId }, name, body)
  },
  estimateCost: async (target: JobTarget, body: Record<string, unknown>): Promise<CostEstimate> =>
    await reduced(
      async () => await (await servicesForModel(target.id)).estimate(target, body),
      error => note('models.estimate', error),
    ),
  cancelJob: async (jobId: string) => await jobs.cancel(jobId),
  listJobs: async (): Promise<Job[]> => jobs.list(),
  onProgress: progress.on,
  onJobsChanged: jobsChanged.on,
}

export const generation = { accounts, provider, library }
