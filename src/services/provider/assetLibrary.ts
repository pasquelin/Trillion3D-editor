import type { CloudAsset, CloudAssetType, CloudPage, CloudQuery } from '@shared/domain/cloudAsset'
import { defined } from '@shared/guards'
import type { RemoteAssetCatalog } from './assetCatalog'
import type { RemoteOutput } from './collector'
import { OFFSET_MAX, PAGE_SIZE_MAX } from './limits'

/**
 * The account's library, as one cloud answers for it — what AI Desktop Studio's `cloud:browse`
 * handler does (`assetCloudHandlers.ts`): the listing at rest, the search index once words or tags
 * are asked, each behind an opaque cursor that remembers which of the two it came from.
 */

const DEFAULT_PAGE_SIZE = 50
const TOKEN_CURSOR = 't:'
const OFFSET_CURSOR = 'o:'
const RANKED_CURSOR = 'r:'
const OFFSET_MARKS: readonly string[] = [OFFSET_CURSOR, RANKED_CURSOR]

/**
 * What a listing asks for at rest. `score:desc` reads as the obvious choice for a search; the API
 * refuses it outright (`400 Invalid sort field`, measured by ADS).
 */
const NEWEST_FIRST: readonly string[] = ['createdAt:desc']

/** The API's media class for a kind. It has no sky: a sky is a picture to it. */
const API_KIND_OF_TYPE: Record<CloudAssetType, string> = {
  image: 'image',
  skybox: 'image',
  video: 'video',
  audio: 'audio',
  mesh: '3d',
}

/** A value inside double quotes. Backslashes first, or the quotes' own would be escaped in turn. */
function quoted(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

/**
 * ADS's `filterExpression`: tags joined with AND, since filters narrow; kinds with OR inside their
 * own group, since pictures and takes mean either. `undefined` when nothing narrows: an empty
 * filter means the same to the API, and `""` risks a 400 for nothing.
 */
export function filterExpression({ tags, types }: Pick<CloudQuery, 'tags' | 'types'>) {
  const clauses = (tags ?? []).map(tag => `tags = ${quoted(tag)}`)
  const kinds = [...new Set((types ?? []).map(type => API_KIND_OF_TYPE[type]))]
  if (kinds.length > 0) {
    const group = kinds.map(kind => `kind = ${quoted(kind)}`).join(' OR ')
    clauses.push(kinds.length === 1 ? group : `(${group})`)
  }
  return clauses.length > 0 ? clauses.join(' AND ') : undefined
}

function boundedOffset(value: string | undefined): number {
  const offset = Number(value)
  if (!Number.isFinite(offset) || offset <= 0) return 0
  return Math.min(Math.floor(offset), OFFSET_MAX)
}

function offsetFrom(cursor: string | undefined): number {
  if (cursor === undefined) return 0
  const mark = OFFSET_MARKS.find(prefix => cursor.startsWith(prefix))
  return mark ? boundedOffset(cursor.slice(mark.length)) : 0
}

const marked = (prefix: string, token: string | null): string | null =>
  token === null ? null : `${prefix}${token}`

function ranked(query: CloudQuery): boolean {
  if (query.cursor !== undefined) return query.cursor.startsWith(RANKED_CURSOR)
  return query.order === 'relevance' && Boolean(query.text)
}

async function searchPage(
  remote: RemoteAssetCatalog,
  query: CloudQuery,
  pageSize: number,
): Promise<CloudPage> {
  const byRank = ranked(query)
  const found = await remote.search({
    ...defined({ query: query.text || undefined, filter: filterExpression(query) }),
    ...(byRank ? {} : { sortBy: NEWEST_FIRST }),
    limit: pageSize,
    offset: offsetFrom(query.cursor),
  })
  return {
    assets: found.assets,
    cursor: marked(byRank ? RANKED_CURSOR : OFFSET_CURSOR, found.token),
  }
}

async function listedPage(
  remote: RemoteAssetCatalog,
  query: CloudQuery,
  pageSize: number,
): Promise<CloudPage> {
  const found = await remote.list({
    pageSize,
    ...defined({
      token: query.cursor?.startsWith(TOKEN_CURSOR)
        ? query.cursor.slice(TOKEN_CURSOR.length)
        : undefined,
      types: query.types,
    }),
  })
  return { assets: found.assets, cursor: marked(TOKEN_CURSOR, found.token) }
}

/** One page of the library, in the kinds asked: a filter the API cannot say is applied here. */
export async function browseLibrary(
  remote: RemoteAssetCatalog,
  query: CloudQuery,
): Promise<CloudPage> {
  const pageSize = Math.min(query.pageSize ?? DEFAULT_PAGE_SIZE, PAGE_SIZE_MAX)
  const page =
    Boolean(query.text) || Boolean(query.tags?.length)
      ? await searchPage(remote, query, pageSize)
      : await listedPage(remote, query, pageSize)
  const wanted = query.types
  if (!wanted?.length) return page
  return {
    cursor: page.cursor,
    assets: page.assets.filter(asset => wanted.some(type => type === asset.type)),
    seen: page.assets.map(asset => asset.id),
  }
}

/**
 * The file an asset lands as, asked when it is fetched: a model's signed URL is its conversion to
 * glb, which costs a call of its own.
 */
export type RemoteSource = () => Promise<RemoteOutput>

/** An asset of the library, read afresh to land: a listing's URL may not last the download. */
export type LandableAsset = { asset: CloudAsset; source: RemoteSource }

/** What one cloud's library offers, once a key of it is held. */
export type CloudLibrary = {
  browse: (query: CloudQuery) => Promise<CloudPage>
  /** The assets that can land, in no set order; an id that is no file is left out. */
  landable: (assetIds: readonly string[]) => Promise<readonly LandableAsset[]>
}
