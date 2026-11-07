import type Scenario from '@scenario-labs/sdk'
import type { CloudAsset, CloudAssetType } from '@shared/domain/cloudAsset'
import { defined } from '@shared/guards'
import { cloudAssetOfHit, cloudAssetOfListing } from './assetNormalizer'
import { offsetAfter, tokenAfter } from './cursor'
import { PAGE_SIZE_MAX } from './limits'

/**
 * Everything the editor asks the API about the account's assets, and nothing more — AI Desktop
 * Studio's `assetCatalog.ts`, the reads alone. The one file where the SDK and the library meet, so
 * a change in the SDK's shape lands here; a test hands in a recorder instead of a client.
 *
 * `metadata.type` is a free string coming back, and narrowing what is READ would drop assets. What
 * is SENT must be a value the API knows, so the SDK's own unions are used.
 */
type ListParams = NonNullable<Parameters<Scenario['assets']['list']>[0]>
type SearchParams = Parameters<Scenario['search']['assetSearch']>[0]

type RemoteAssetType = NonNullable<ListParams['types']>[number]
type DownloadFormat = NonNullable<
  Parameters<Scenario['assets']['download']['request']>[1]['targetFormat']
>

/** The responses stay `unknown`: they are normalised right here. */
export type AssetBackend = {
  list: (params: ListParams) => Promise<{ assets: unknown[]; nextPaginationToken?: string }>
  search: (params: SearchParams) => Promise<{ hits: unknown[]; estimatedTotalHits: number }>
  requestDownload: (
    assetId: string,
    body: { targetFormat?: DownloadFormat },
  ) => Promise<{ url: string }>
}

type RemoteAssetPage = {
  assets: CloudAsset[]
  /** Opaque, and `null` at the end. `/assets` reports neither an offset nor a total. */
  token: string | null
}

type AssetListRequest = {
  pageSize: number
  token?: string
  /** Translated to `metadata.type` values, the only axis `GET /assets` filters on. */
  types?: readonly CloudAssetType[]
}

type AssetSearchRequest = {
  query?: string
  /** The Meilisearch-style expression built by `filterExpression`. */
  filter?: string
  limit: number
  offset: number
  /** `attribute:asc|desc` pairs. `score` is not among them: see `NEWEST_FIRST`. */
  sortBy?: readonly string[]
}

export type RemoteAssetCatalog = {
  list: (request: AssetListRequest) => Promise<RemoteAssetPage>
  search: (request: AssetSearchRequest) => Promise<RemoteAssetPage>
  /** A fresh signed URL, converted when asked: the CDN turns an fbx into a glb on the way down. */
  downloadUrl: (assetId: string, targetFormat?: DownloadFormat) => Promise<string>
}

/** The real SDK, narrowed to the port above. */
export function assetBackendOf(client: Scenario): AssetBackend {
  return {
    list: params => client.assets.list(params),
    search: params => client.search.assetSearch(params),
    requestDownload: (assetId, body) => client.assets.download.request(assetId, body),
  }
}

/**
 * Which `metadata.type` values stand for each kind, for the one filter `GET /assets` offers. `image`
 * is absent on purpose: it is the residue, and listing its forty-odd values would silently drop
 * every new one the API invents. Asking for pictures asks for no filter, told apart once read.
 */
const REMOTE_TYPES: Partial<Record<CloudAssetType, readonly RemoteAssetType[]>> = {
  skybox: ['skybox-base-360', 'skybox-hdri', 'skybox-3d', 'upscale-skybox'],
  mesh: ['img23d', 'txt23d', 'video23d', '3d23d', 'img2splat', 'uploaded-3d'],
  video: ['txt2video', 'img2video', 'video2video', 'upscale-video', 'uploaded-video'],
  audio: ['txt2audio', 'audio2audio', 'voice-clone', 'uploaded-audio'],
}

/** The API-side filter for these kinds, `undefined` for what only reading the answers can tell. */
function remoteTypesFor(
  types: readonly CloudAssetType[] | undefined,
): readonly RemoteAssetType[] | undefined {
  if (!types?.length || types.includes('image')) return undefined
  const wanted = types.flatMap(type => REMOTE_TYPES[type] ?? [])
  return wanted.length > 0 ? wanted : undefined
}

export function assetCatalogOf(backend: AssetBackend): RemoteAssetCatalog {
  return {
    list: async ({ pageSize, token, types }) => {
      const remoteTypes = remoteTypesFor(types)
      const page = await backend.list({
        pageSize: Math.min(pageSize, PAGE_SIZE_MAX),
        // Asked for rather than left to the server, which documents no default order: every
        // caller here wants what was made most recently, first.
        sortBy: 'createdAt',
        sortDirection: 'desc',
        ...(token ? { paginationToken: token } : {}),
        ...(remoteTypes ? { types: [...remoteTypes] } : {}),
      })
      return {
        // A record that cannot be shown is dropped, not turned into a blank cell.
        assets: page.assets.map(cloudAssetOfListing).filter(asset => asset !== null),
        // Counted on the raw page: a page of nothing but captions is not the end of the listing.
        token: tokenAfter(page.nextPaginationToken, page.assets.length),
      }
    },

    /** The only way to narrow one's own assets by word or by tag: `GET /assets?tags=` is public-only. */
    search: async ({ query, filter, limit, offset, sortBy }) => {
      const page = await backend.search({
        ...defined({ query, filter }),
        ...(sortBy?.length ? { sortBy: [...sortBy] } : {}),
        limit: Math.min(limit, PAGE_SIZE_MAX),
        offset,
      })
      return {
        assets: page.hits.map(cloudAssetOfHit).filter(asset => asset !== null),
        token: offsetAfter(offset, page.hits.length, page.estimatedTotalHits),
      }
    },

    downloadUrl: async (assetId, targetFormat) => {
      const { url } = await backend.requestDownload(assetId, targetFormat ? { targetFormat } : {})
      return url
    },
  }
}
