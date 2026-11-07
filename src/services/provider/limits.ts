/**
 * What each endpoint of the API accepts in one call, as AI Desktop Studio measured it
 * (`main/provider/limits.ts`). Going over one is not a partial success: the request is refused
 * whole, with a 4xx that says nothing about which limit was crossed.
 */

/** `POST /assets/get-bulk` */
export const GET_BULK_MAX = 200

/** `pageSize` on every cursor-paginated listing. */
export const PAGE_SIZE_MAX = 100

/**
 * How deep into the search index an offset may point. Ours rather than the API's: a cursor is an
 * opaque string, so `o:1e99` would reach the SDK as a number no index can answer for.
 */
export const OFFSET_MAX = 10_000
