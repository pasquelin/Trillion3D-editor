import type Scenario from '@scenario-labs/sdk'
import { SCENARIO_CLOUD, type CloudProviderId } from '@shared/domain/aiCloud'
import { FILE_KIND_OF_TYPE, type CloudAsset } from '@shared/domain/cloudAsset'
import type { ModelFamily } from '@shared/domain/model'
import { defined } from '@shared/guards'
import { orElse } from '@shared/promises'
import { chunk } from '@shared/collections'
import type { FileSystem } from '@/vfs/types'
import { extname } from '@/vfs/types'
import type { AssetKind } from '@/model/project'
import { assetBackendOf, assetCatalogOf } from './assetCatalog'
import { createAssetInputResolver } from './assetInputs'
import {
  browseLibrary,
  type CloudLibrary,
  type LandableAsset,
  type RemoteSource,
} from './assetLibrary'
import { cloudAssetOfListing, fileWordsOf } from './assetNormalizer'
import { clientFor, type Transport } from './client'
import { createCollector } from './collector'
import { costEstimatorOf, type CostEstimator } from './cost'
import type { JobAccount } from './jobManagerContract'
import { GET_BULK_MAX } from './limits'
import { catalogOf } from './modelCatalog'
import type { ModelRegistry } from './modelRegistryContract'
import { createModelRegistry } from './modelRegistryFactory'
import { createPlanReader, type PlanReader, type RemoteTeams } from './plan'
import { runnerOf } from './runner'
import type { StoredAccount } from './accounts'

/**
 * What one cloud offers once a key of it is held — every door the generator goes through. Built
 * once per account and dropped with it, so its caches belong to that key and nothing purges them.
 * `runner`, `collect` and `resolveInputs` are what a job binds at submission (`JobAccount`).
 */
export type CloudServices = JobAccount & {
  registry: ModelRegistry
  /** The account's plan, against which a model's grade is read; absent for a cloud with none. */
  plan?: PlanReader
  estimate: CostEstimator
  /** The cheapest authenticated call: rejects when the key is refused. */
  probe: () => Promise<void>
  /** What the account already made, to browse and bring in; absent for a cloud with none. */
  library?: CloudLibrary
}

/** What a cloud is built with: the editor's side of things, the same for every cloud. */
type CloudDeps = {
  transport: Transport
  note: (scope: string, error: unknown) => void
  /** How many times the editor wrote a file: a file edited since it went up goes up again. */
  revisionOf: (path: string) => number
  /**
   * Where a file of this kind lands among the role folders of `fs`; `family` is unknown when its
   * model could not be read.
   */
  folderOf: (fs: FileSystem, kind: AssetKind, family?: ModelFamily) => Promise<string>
  freePath: (fs: FileSystem, path: string, claimed: Set<string>) => Promise<string>
  download: (url: string) => Promise<Uint8Array>
}

/**
 * A cloud the generator can run on. The registry of clouds (`aiCloud.ts`) says what each serves;
 * this says how to reach it — its client, catalogue, runner and media vocabulary.
 */
type CloudAdapter = {
  id: CloudProviderId
  /** Whether a model id is one of this cloud's — how a job, a form and a price find their cloud. */
  owns: (modelId: string) => boolean
  build: (account: StoredAccount, deps: CloudDeps) => CloudServices
}

/**
 * The extension a Scenario file other than a model is written under, from its type, else its URL,
 * else its kind. A model has none to read: it always comes down as glb.
 */
const SCENARIO_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  // A vectorizer's drawing: brought back as pixels where it lands in a picture (`aiLanding.ts`).
  'image/svg+xml': '.svg',
  'image/vnd.radiance': '.hdr',
  'image/x-exr': '.exr',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'video/mp4': '.mp4',
  image: '.png',
  'image-hdr': '.hdr',
  audio: '.mp3',
  video: '.mp4',
}

const GLB = '.glb'

type ScenarioAsset = {
  id: string
  url?: string
  kind?: string
  mimeType?: string
  metadata?: unknown
}

function extensionOf(raw: ScenarioAsset, url: string): string {
  const fromUrl = extname(URL.parse(url)?.pathname ?? '')
  return (
    SCENARIO_EXTENSIONS[raw.mimeType?.split(';')[0] ?? ''] ??
    (fromUrl || (SCENARIO_EXTENSIONS[raw.kind ?? ''] ?? '.bin'))
  )
}

/**
 * The file a Scenario asset lands as, read when it is fetched — one rule for a generation and a
 * download, as ADS files both. Its kind is the shelf the normaliser put `asset` on; a model always
 * comes down as glb, what the scene loads and the CDN converts (ADS's `downloadFormatOf`), however
 * its record reads: Voxel Crafter answers a MagicaVoxel file with no type, which its kind alone
 * names. `null` for what is no file: data about an asset.
 */
function sourceOf(
  raw: ScenarioAsset,
  asset: CloudAsset,
  glbUrl: (assetId: string) => Promise<string>,
): RemoteSource | null {
  const landed = {
    kind: FILE_KIND_OF_TYPE[asset.type],
    ...defined({ words: fileWordsOf(raw.metadata) }),
  }
  // Before the record's own URL: a mesh comes down through the conversion's, which needs none.
  if (asset.type === 'mesh')
    return async () => ({ ...landed, url: await glbUrl(asset.id), extension: GLB })
  const url = raw.url
  if (!url) return null
  const output = { ...landed, url, extension: extensionOf(raw, url) }
  return async () => output
}

/** Scenario's own paths the SDK has no method for. */
const teamsOf = (client: Scenario) => ({
  teams: () => client.get<RemoteTeams>('/teams'),
})

const scenario: CloudAdapter = {
  id: SCENARIO_CLOUD,
  // Every Scenario model id reads `model_…`.
  owns: modelId => modelId.startsWith('model_'),
  build: (account, deps) => {
    const client = clientFor(account.id, account.credentials, deps.transport)
    const registry = createModelRegistry({
      cloud: SCENARIO_CLOUD,
      catalog: () => catalogOf(client),
      note: error => deps.note('models.search', error),
    })
    const assets = assetCatalogOf(assetBackendOf(client))
    /**
     * The assets of `ids` that are files, read whole: a listing's URL may not last the download.
     * Batched: past the endpoint's limit a call is refused whole.
     */
    const landable = async (ids: readonly string[]): Promise<LandableAsset[]> => {
      const answers = chunk(ids, GET_BULK_MAX).map(batch =>
        client.assets.getBulk({ assetIds: batch }),
      )
      return (await Promise.all(answers)).flatMap(answer =>
        answer.assets.flatMap(raw => {
          const asset = cloudAssetOfListing(raw)
          const source = asset && sourceOf(raw, asset, id => assets.downloadUrl(id, 'glb'))
          return asset && source ? [{ asset, source }] : []
        }),
      )
    }
    return {
      registry,
      plan: createPlanReader({
        catalog: () => teamsOf(client),
        note: error => deps.note('models.plan', error),
      }),
      runner: runnerOf(client),
      // One call for every output, which already carries URL, kind, type and metadata.
      collect: createCollector({
        retrieveAll: async ids => {
          const byId = new Map((await landable(ids)).map(({ asset, source }) => [asset.id, source]))
          return Promise.all(ids.map(id => byId.get(id)?.() ?? null))
        },
        download: deps.download,
        // Read when the files land, so a job a reload resumed is filed the same. A model that
        // cannot be read costs its family, never the files.
        folderOf: async (fs, kind, job) => {
          const described = registry.describe(job.targetId)
          return deps.folderOf(fs, kind, (await orElse(described, null))?.family)
        },
        freePath: deps.freePath,
      }),
      library: {
        browse: query => browseLibrary(assets, query),
        landable,
      },
      estimate: costEstimatorOf((target, body) =>
        client.generate.runModel(target.id, { body, dryRun: true }),
      ),
      // One model is enough to prove the key works.
      probe: async () => {
        await client.models.list({ pageSize: 1 })
      },
      resolveInputs: createAssetInputResolver({
        revisionOf: deps.revisionOf,
        small: async (name, image) => (await client.assets.upload({ name, image })).asset.id,
        multipart: async ({ name, bytes, contentType, kind }) => {
          const { asset } = await client.uploads.uploadFile({
            file: bytes,
            fileName: name,
            contentType,
            kind,
          })
          return asset.id
        },
      }),
    }
  },
}

/** The clouds the editor can reach, one per entry of `CLOUD_PROVIDERS`, in its order. */
const CLOUD_ADAPTERS: readonly CloudAdapter[] = [scenario]

/** The cloud a model id belongs to, or `null` for an id no cloud claims. */
export function adapterOfModel(modelId: string): CloudAdapter | null {
  return CLOUD_ADAPTERS.find(adapter => adapter.owns(modelId)) ?? null
}

/** The adapter of a registered cloud. Every id of `CLOUD_PROVIDERS` has one (`provider.test.ts`). */
export function adapterOf(cloud: CloudProviderId): CloudAdapter | null {
  return CLOUD_ADAPTERS.find(adapter => adapter.id === cloud) ?? null
}
