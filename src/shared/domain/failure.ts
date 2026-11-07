/**
 * Closed unions rather than free strings: an SDK error message embeds the request that produced
 * it, headers included, so the API key. Every failure is reduced to a code where the key lives
 * (`services/provider/client.ts`) and turned into text on screen — never a message.
 */
export type ApiFailure =
  | 'missing'
  | 'invalid-credentials'
  | 'forbidden'
  /**
   * A 403 the plan caused, not the key — the API names it `ModelAccessRestrictedError`. Split from
   * `forbidden` because one is a key to fix and the other a subscription.
   */
  | 'plan-restricted'
  /**
   * A download link refused (401 or 403 from the CDN, which is sent no key): signed for a time that
   * has passed. Asked again, the cloud signs a fresh one. Never the key's fault.
   */
  | 'link-expired'
  | 'not-found'
  | 'rate-limited'
  | 'server'
  | 'network'
  | 'unexpected'

/** What a generation can fail on, beyond the API itself. */
export type JobFailure = ApiFailure | 'rejected' | 'storage'

/**
 * A page that says why and lists nothing is a refusal, as a throw is; one that still lists
 * something is a listing, and reads as one. `drawn`: how many it lists.
 */
export const refusalOfPage = (
  page: { refused?: ApiFailure } | undefined,
  drawn: number,
): ApiFailure | null => (drawn === 0 && page?.refused ? page.refused : null)
