import {
  servesStudioCapability,
  studioCapability,
  type ModelDescriptor,
  type ModelPage,
  type ModelQuery,
  type ModelSummary,
} from '@shared/domain/model'
import type { CloudProviderId } from '@shared/domain/aiCloud'
import { familyOf, type ProviderInput } from './schema'

/**
 * A model as the API returns it, reduced to what the studio reads. Narrower than the SDK
 * type on purpose: it is the whole contract with the outside world, and it is what lets the
 * registry be tested without a network.
 */
type RemoteModel = {
  id: string
  name?: string
  capabilities?: readonly string[]
  tags?: readonly string[]
  thumbnail?: { url?: string }
  /** Pictures the model's owner published. Measured: 628 of the 640 public models have some. */
  exampleAssetIds?: readonly string[]
  /**
   * The plan grade below which the API refuses this model. Widened from the SDK's union on
   * purpose — see `ModelSummary.requiredPlanLevel`, which two models already contradict.
   *
   * `null` is a real answer, not a missing one: measured, `GET /models` always grades a model
   * with a number, while `POST /search/models` answers `null` for every hit — the search index
   * does not carry the field. That is why the search path is graded from `grades` below.
   */
  accessRestrictions?: number | null
  inputs?: readonly ProviderInput[]
}

type RemoteAsset = {
  id: string
  url?: string
  /** `video/mp4`, `model/gltf-binary`, `audio/mpeg`… — `url` is only showable when it is an image. */
  mimeType?: string
  /** A still the API renders for what cannot be shown directly: video, 3D and audio all have one. */
  thumbnail?: { url?: string }
}

export type CatalogPage = {
  models: readonly RemoteModel[]
  /** Continuation for the same listing, or `null` when it is exhausted. */
  token: string | null
}

export type ListRequest = {
  privacy: 'private' | 'public'
  pageSize: number
  token?: string
}

export type SearchRequest = {
  query: string
  limit: number
  offset: number
}

export type ModelCatalog = {
  list: (request: ListRequest) => Promise<CatalogPage>
  search: (request: SearchRequest) => Promise<CatalogPage>
  retrieve: (modelId: string) => Promise<{ model: RemoteModel }>
  /** Signed URLs for asset ids, in one request. */
  assetUrls: (assetIds: readonly string[]) => Promise<readonly RemoteAsset[]>
}

export type ModelRegistry = {
  search: (query: ModelQuery) => Promise<ModelPage>
  describe: (modelId: string) => Promise<ModelDescriptor>
  /** Signed picture URL per asset id, absent for the ones the API has nothing for. */
  previews: (assetIds: readonly string[]) => Promise<Record<string, string>>
}

export type RegistryOptions = {
  /** The cloud whose catalogue this is: what every summary says it runs on. */
  cloud: CloudProviderId
  catalog: () => ModelCatalog
  /** Told every refused call, for the Output Log; the page itself only carries the code. */
  note: (failure: unknown) => void
}

export const DEFAULT_TTL_MS = 10 * 60 * 1000
export const MODEL_REGISTRY_DEFAULT_LIMIT = 24
export const PAGE_SIZE = 100
/** Stale entries used to sit in these maps for the life of the process. */
export const MAX_CACHED = 64

/**
 * Filters the API cannot apply — family, capability — are applied here, so a selective one can
 * empty several pages in a row. The walk stops anyway and hands back its cursor: an infinite
 * list asks again on its own, and a request that walks the whole catalogue before answering is
 * exactly the freeze this pagination exists to avoid.
 */
export const MAX_PAGES_PER_REQUEST = 5

/** One round trip per screenful of cards; the endpoint takes the ids in a single body. */
export const PREVIEW_BATCH = 50

/**
 * Every plan grade the catalogue has answered so far, by model id.
 *
 * MEASURED: `GET /models` grades every model with a number, while `POST /search/models` answers
 * `null` on every hit — the search index does not carry the field. Without this, a model found
 * by name came back ungraded and was offered as runnable, while the very same model in the
 * listing was greyed out. Grades do not change under a model, so remembering what the listings
 * said is enough to grade most search hits too.
 *
 * Never expires, unlike every other cache here: a grade is a property of the model, not of when
 * it was asked. It lives as long as the registry, which is one account's.
 */
export type Grades = Map<string, number>

function decorateRemoteSummary(summary: ModelSummary, model: RemoteModel, grades: Grades): void {
  const [preview] = model.exampleAssetIds ?? []
  if (preview) summary.previewAssetId = preview
  if (model.thumbnail?.url) summary.thumbnail = model.thumbnail.url
  const grade =
    typeof model.accessRestrictions === 'number' ? model.accessRestrictions : grades.get(model.id)
  if (grade !== undefined) {
    summary.requiredPlanLevel = grade
    grades.set(model.id, grade)
  }
}

export function summaryOf(
  model: RemoteModel,
  grades: Grades,
  cloud: CloudProviderId,
): ModelSummary {
  const summary: ModelSummary = {
    id: model.id,
    // An unnamed model is still usable; showing its id beats showing nothing.
    name: model.name ?? model.id,
    family: familyOf(model.capabilities, model.tags ?? []),
    runsOn: cloud,
    capabilities: model.capabilities ?? [],
    tags: model.tags ?? [],
  }
  decorateRemoteSummary(summary, model, grades)
  return summary
}

/**
 * Where the next page resumes. Opaque to the renderer, which only ever hands it back: the two
 * listings paginate differently — a token for the catalogue, an offset for the search index —
 * and the panel has no business knowing which one answered it.
 */
export type Cursor =
  | {
      mode: 'list'
      privacy: 'private' | 'public'
      token?: string
      /**
       * How much of that page was already handed out. A server page holds several screenfuls,
       * and without this the remainder of a half-read page would be skipped outright.
       */
      skip?: number
    }
  | { mode: 'search'; offset: number }

export function serialize(cursor: Cursor): string {
  if (cursor.mode === 'search') return `s:${cursor.offset}`
  // Token last: it comes from the API and may hold colons of its own.
  return `l:${cursor.privacy}:${cursor.skip ?? 0}:${cursor.token ?? ''}`
}

export function deserialize(value: string | undefined): Cursor | null {
  if (!value) return null

  if (value.startsWith('s:')) {
    const offset = Number(value.slice(2))
    return Number.isInteger(offset) && offset >= 0 ? { mode: 'search', offset } : null
  }

  const [, privacy, skipped, ...rest] = value.split(':')
  if (privacy !== 'private' && privacy !== 'public') return null

  const skip = Number(skipped)
  if (!Number.isInteger(skip) || skip < 0) return null

  const token = rest.join(':')
  return { mode: 'list', privacy, ...(skip ? { skip } : {}), ...(token ? { token } : {}) }
}

/** Where a listing starts: the search index for a name, else the account's own models first. */
export function firstCursor(query: ModelQuery): Cursor {
  if (query.search?.trim()) return { mode: 'search', offset: 0 }
  return { mode: 'list', privacy: 'private' }
}

/**
 * The picture that stands for an asset, or nothing showable at all.
 *
 * Measured across families: an image example carries its picture in `url` and nothing in
 * `thumbnail`; a video, a 3D mesh and an audio clip carry an unusable `url` and a still in
 * `thumbnail`. Reading `url` alone left every non-image family without a single card.
 */
export function showable(asset: RemoteAsset): string | null {
  if (asset.thumbnail?.url) return asset.thumbnail.url
  return asset.mimeType?.startsWith('image/') && asset.url ? asset.url : null
}

/**
 * Whether the model serves this capability — the API's own enum, or one the studio names.
 *
 * A studio capability is never in `summary.capabilities`: no model publishes `rig`. It is
 * decided by the rule `STUDIO_CAPABILITIES` carries, against the family the summary was filed
 * under, so a filter on one answers the same models the employment offers.
 */
function serves(summary: ModelSummary, capability: string): boolean {
  // A capability of the API's enum is published as is; only a studio one needs its rule.
  if (summary.capabilities.includes(capability)) return true

  const studio = studioCapability(capability)
  return (
    studio !== undefined &&
    summary.family === studio.family &&
    servesStudioCapability(studio, summary)
  )
}

/**
 * A model of Scenario's retired generation endpoints, which name their capabilities `…_texture`:
 * it publishes no inputs, so no form can run it. Measured 2026-11-06 on the forty texture and
 * style models carrying them — not one publishes an input — while every current model answers
 * the plain ones.
 */
const retired = (summary: ModelSummary): boolean =>
  summary.capabilities.some(capability => capability.endsWith('_texture'))

/**
 * The whole narrowing, applied to every model whichever pass it came from.
 *
 * The API narrows nothing for it: the families are read off the records, so every listed model
 * passes here.
 */
export function matches(summary: ModelSummary, query: ModelQuery): boolean {
  if (retired(summary)) return false
  if (query.family && summary.family !== query.family) return false
  return !query.capabilities?.length || query.capabilities.some(one => serves(summary, one))
}

export type Cached<T> = { at: number; value: T }
