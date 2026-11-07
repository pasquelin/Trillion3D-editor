import type { ModelDescriptor, ModelPage, ModelQuery, ModelSummary } from '@shared/domain/model'
import type { ApiFailure } from '@shared/domain/failure'
import { chunk } from '@shared/collections'
import { apiFailureOf } from './client'
import { translateSchema } from './schema'
import {
  MODEL_REGISTRY_DEFAULT_LIMIT,
  DEFAULT_TTL_MS,
  MAX_CACHED,
  MAX_PAGES_PER_REQUEST,
  PAGE_SIZE,
  PREVIEW_BATCH,
  deserialize,
  firstCursor,
  matches,
  serialize,
  showable,
  summaryOf,
  type Cached,
  type CatalogPage,
  type Cursor,
  type Grades,
  type ModelRegistry,
  type RegistryOptions,
} from './modelRegistryContract'

type SearchState = {
  items: ModelSummary[]
  seen: Set<string>
  cursor: Cursor | null
  refused: ApiFailure | null
}

type RegistryState = {
  pages: Map<string, Cached<ModelPage>>
  fetched: Map<string, Cached<CatalogPage>>
  descriptors: Map<string, Cached<ModelDescriptor>>
  previews: Map<string, Cached<string | null>>
  grades: Grades
  /** Whether the account trained models of its own: when not, the private walk is skipped. */
  ownsModels: { at: number; value: boolean } | null
}

/**
 * A cloud's catalogue, searched, described and cached — ported from AI Desktop Studio's
 * `modelRegistryFactory.ts`, without the models of the machine (the editor runs none).
 *
 * A search walks pages until it fills the asked limit — private models first, then public —
 * because the families the editor filters by locally (skybox, texture…) are sparse in the
 * API's order. Everything is cached ten minutes, for the account the registry was built for.
 */
export function createModelRegistry(options: RegistryOptions): ModelRegistry {
  const cache: RegistryState = {
    pages: new Map(),
    fetched: new Map(),
    descriptors: new Map(),
    previews: new Map(),
    grades: new Map(),
    ownsModels: null,
  }
  const now = Date.now
  const ttl = DEFAULT_TTL_MS
  /** Describes in flight, shared by whoever asks the same model at once. */
  const describing = new Map<string, Promise<ModelDescriptor>>()
  /**
   * Searches in flight, by query, shared the same way: StrictMode's double effect, and a list
   * walking again mid-walk on an account signal that left this key in force (the keys being read
   * at start is one), would otherwise ask the same pages twice.
   */
  const searching = new Map<string, Promise<ModelPage>>()

  const fresh = <T>(entry: Cached<T> | null | undefined): T | null =>
    entry && now() - entry.at < ttl ? entry.value : null

  /** A hit moves to the end, so the eviction below drops the least recently used. */
  const take = <T>(map: Map<string, Cached<T>>, key: string): T | null => {
    const entry = map.get(key)
    const value = fresh(entry)
    if (value === null || entry === undefined) return null
    map.delete(key)
    map.set(key, entry)
    return value
  }

  const remember = <T>(map: Map<string, Cached<T>>, key: string, value: T): void => {
    map.delete(key)
    map.set(key, { at: now(), value })
    // Oldest first, as written: the expired ones are at the front, and the walk stops at the first
    // fresh one rather than reading the whole cache on every write.
    for (const [held, entry] of map) {
      if (now() - entry.at < ttl) break
      map.delete(held)
    }
    while (map.size > MAX_CACHED) {
      const oldest = map.keys().next().value
      if (oldest === undefined) break
      map.delete(oldest)
    }
  }

  const described = async (modelId: string): Promise<ModelDescriptor> => {
    const cached = fresh(cache.descriptors.get(modelId))
    if (cached) return cached
    const pending =
      describing.get(modelId) ??
      options
        .catalog()
        .retrieve(modelId)
        .then(({ model }) => {
          const value: ModelDescriptor = {
            ...summaryOf(model, cache.grades, options.cloud),
            fields: translateSchema(model.inputs),
          }
          remember(cache.descriptors, modelId, value)
          return value
        })
        .finally(() => describing.delete(modelId))
    describing.set(modelId, pending)
    return await pending
  }

  const fetchPage = async (cursor: Cursor, query: ModelQuery): Promise<CatalogPage> => {
    const start = serialize({ ...cursor, ...(cursor.mode === 'list' ? { skip: 0 } : {}) })
    const key = `${query.search?.trim() ?? ''}|${start}`
    const cached = fresh(cache.fetched.get(key))
    if (cached) return cached

    const page =
      cursor.mode === 'search'
        ? await options.catalog().search({
            query: query.search?.trim() ?? '',
            limit: PAGE_SIZE,
            offset: cursor.offset,
          })
        : await options.catalog().list({
            privacy: cursor.privacy,
            pageSize: PAGE_SIZE,
            ...(cursor.token ? { token: cursor.token } : {}),
          })

    remember(cache.fetched, key, page)
    return page
  }

  const startOf = (query: ModelQuery): Cursor => {
    const first = firstCursor(query)
    const skipPrivate =
      first.mode === 'list' && first.privacy === 'private' && fresh(cache.ownsModels) === false
    return skipPrivate ? { mode: 'list', privacy: 'public' } : first
  }

  const advance = (cursor: Cursor, token: string | null): Cursor | null => {
    if (cursor.mode === 'search') return token ? { mode: 'search', offset: Number(token) } : null
    if (token) return { mode: 'list', privacy: cursor.privacy, token }
    return cursor.privacy === 'private' ? { mode: 'list', privacy: 'public' } : null
  }

  const stateOf = (query: ModelQuery): SearchState => ({
    items: [],
    seen: new Set(),
    cursor: deserialize(query.cursor) ?? startOf(query),
    refused: null,
  })

  const fetchAvailablePage = async (
    cursor: Cursor,
    query: ModelQuery,
  ): Promise<CatalogPage | ApiFailure> => {
    try {
      return await fetchPage(cursor, query)
    } catch (failure) {
      options.note(failure)
      return apiFailureOf(failure)
    }
  }

  const addPageItems = (
    state: SearchState,
    page: CatalogPage,
    query: ModelQuery,
    limit: number,
    skip: number,
  ): number => {
    let read = 0
    for (const model of page.models.slice(skip)) {
      read += 1
      if (state.seen.has(model.id)) continue
      const summary = summaryOf(model, cache.grades, options.cloud)
      if (matches(summary, query)) {
        state.seen.add(model.id)
        state.items.push(summary)
      }
      if (state.items.length >= limit) break
    }
    return read
  }

  /** Where a page left half read resumes, so its other half is not skipped. */
  const remainderCursor = (cursor: Cursor, read: number): Cursor =>
    cursor.mode === 'search'
      ? { mode: 'search', offset: cursor.offset + read }
      : {
          mode: 'list',
          privacy: cursor.privacy,
          ...(cursor.token ? { token: cursor.token } : {}),
          skip: (cursor.skip ?? 0) + read,
        }

  const walkPage = async (state: SearchState, query: ModelQuery, limit: number) => {
    if (state.cursor === null) return false
    const cursor = state.cursor
    const page = await fetchAvailablePage(cursor, query)
    if (typeof page === 'string') {
      state.refused = page
      state.cursor = null
      return false
    }
    if (cursor.mode === 'list' && cursor.privacy === 'private' && !cursor.token) {
      cache.ownsModels = { at: now(), value: page.models.length > 0 }
    }
    const skip = cursor.mode === 'list' ? (cursor.skip ?? 0) : 0
    const read = addPageItems(state, page, query, limit, skip)
    state.cursor =
      skip + read < page.models.length ? remainderCursor(cursor, read) : advance(cursor, page.token)
    return skip + read >= page.models.length
  }

  const walk = async (query: ModelQuery, key: string): Promise<ModelPage> => {
    const limit = query.limit ?? MODEL_REGISTRY_DEFAULT_LIMIT
    const state = stateOf(query)
    let walked = 0
    while (state.cursor && state.items.length < limit && walked < MAX_PAGES_PER_REQUEST) {
      if (!(await walkPage(state, query, limit))) break
      walked += 1
    }
    const value: ModelPage = {
      items: state.items,
      cursor: state.cursor ? serialize(state.cursor) : null,
      ...(state.refused === null ? {} : { refused: state.refused }),
    }
    // A refusal is not cached: the next ask, once the key is fixed, must reach the API.
    if (state.refused === null) remember(cache.pages, key, value)
    return value
  }

  const search = async (query: ModelQuery): Promise<ModelPage> => {
    const key = JSON.stringify(query)
    const cached = take(cache.pages, key)
    if (cached) return cached
    const pending = searching.get(key) ?? walk(query, key).finally(() => searching.delete(key))
    searching.set(key, pending)
    return await pending
  }

  const previews = async (assetIds: readonly string[]): Promise<Record<string, string>> => {
    const wanted = [...new Set(assetIds)]
    const resolved: Record<string, string> = {}
    for (const id of wanted) {
      const url = fresh(cache.previews.get(id))
      if (url) resolved[id] = url
    }
    // A picture the API had nothing for is cached as `null`, so it is not asked again.
    const missing = wanted.filter(id => {
      const entry = cache.previews.get(id)
      return entry === undefined || now() - entry.at >= ttl
    })
    await Promise.all(
      chunk(missing, PREVIEW_BATCH).map(async batch => {
        const assets = await options.catalog().assetUrls(batch)
        const found = new Map(assets.map(asset => [asset.id, showable(asset)]))
        for (const id of batch) {
          const url = found.get(id) ?? null
          remember(cache.previews, id, url)
          if (url) resolved[id] = url
        }
      }),
    )
    return resolved
  }

  return { search, describe: described, previews }
}
