import Scenario, { APIConnectionError, type ClientOptions } from '@scenario-labs/sdk'
import type { ApiFailure, JobFailure } from '@shared/domain/failure'
import { isRecord } from '@shared/guards'
import { DownloadFailed } from '@/runtime/assetRead'

/** A stored key, and the secret beside it for a cloud that takes one (Scenario). */
export type Credentials = {
  key: string
  secret: string
}

/** What the API calls a 403 the subscription caused rather than the key. */
const PLAN_RESTRICTED = 'ModelAccessRestrictedError'

/** Whether a 403 blames the plan, read off the parsed body — which carries no credentials. */
function restrictedByPlan(body: unknown): boolean {
  return isRecord(body) && body.name === PLAN_RESTRICTED
}

/** Every code, as a table the compiler keeps whole: a code added to `ApiFailure` must be here. */
const API_FAILURES: Record<ApiFailure, true> = {
  missing: true,
  'invalid-credentials': true,
  forbidden: true,
  'plan-restricted': true,
  'link-expired': true,
  'not-found': true,
  'rate-limited': true,
  server: true,
  network: true,
  unexpected: true,
}

const isApiFailure = (text: string): text is ApiFailure => Object.hasOwn(API_FAILURES, text)

/**
 * The HTTP status a client's error carries, whichever client threw it — Scenario's SDK answers
 * `APIError.status`, and any other client that keeps the status on its error reads the same.
 */
export function statusOf(error: unknown): number | undefined {
  return isRecord(error) && typeof error.status === 'number' ? error.status : undefined
}

/** The parsed body of a refusal (`APIError.error`), which carries no credentials. */
export function bodyOf(error: unknown): unknown {
  return isRecord(error) ? error.error : undefined
}

/**
 * What a status says, the same from the API and from a download. A 4xx this table does not name
 * (400, 409, 422) is a call refused for a reason of its own: `unexpected`, never the disk's.
 */
function failureOfStatus(status: number): ApiFailure {
  if (status === 401) return 'invalid-credentials'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not-found'
  if (status === 429) return 'rate-limited'
  return status >= 500 ? 'server' : 'unexpected'
}

/**
 * A download's failure (`fetchOk`, `runtime/assetRead.ts`): the status the CDN answered, or none
 * for a request that got no answer at all. The download goes without credentials: a 401 or a 403
 * is the link refused (a signed URL past its time), never the key; a 410 is a file gone.
 */
function downloadFailureOf({ status }: DownloadFailed): ApiFailure {
  if (status === null) return 'network'
  if (status === 401 || status === 403) return 'link-expired'
  if (status === 410) return 'not-found'
  return failureOfStatus(status)
}

/**
 * The code a failure of the API or of a download carries, `null` for anything else. A download
 * first: its status is the CDN's, and a CDN 401 is no word on the key.
 */
function answeredFailureOf(error: unknown): ApiFailure | null {
  if (error instanceof DownloadFailed) return downloadFailureOf(error)
  if (error instanceof APIConnectionError) return 'network'

  const status = statusOf(error)
  if (status === 403 && restrictedByPlan(bodyOf(error))) return 'plan-restricted'
  if (status !== undefined) return failureOfStatus(status)

  // An already reduced failure, rethrown by `reduced` below: its message is the code.
  if (error instanceof Error && isApiFailure(error.message)) return error.message
  return null
}

/**
 * Reduces a client error to a code the screen translates. The reduction is the point: an
 * `APIError` message embeds the request that produced it, headers and key included.
 */
export const apiFailureOf = (error: unknown): ApiFailure => answeredFailureOf(error) ?? 'unexpected'

/**
 * Why a file did not land, a generation's or a download's: the API's code for a refused call (the
 * CDN's conversion to glb is one), the download's own, else `storage` — the project's store
 * refusing the write. A project closed or changed under it (`ProjectChanged`) is no failure: the
 * job waits for its project, the pull stops.
 */
export const landingFailureOf = (error: unknown): JobFailure =>
  answeredFailureOf(error) ?? 'storage'

/**
 * What may be written to the Output Log about a failure: the status and the parsed body are
 * safe — the credentials travel in a header, never in either — where `error.message` is not.
 */
export function describeFailure(error: unknown): string {
  const status = statusOf(error)
  if (status !== undefined) {
    const body = bodyOf(error)
    return `HTTP ${status}${body === undefined ? '' : ` ${JSON.stringify(body)}`}`
  }
  if (error instanceof Error) return `${error.name}: ${error.message}`
  return `non-error thrown: ${String(error)}`
}

/**
 * Runs an API call and lets nothing of it out but a code: the screen and the agents get
 * `invalid-credentials`, never a message holding the request. `note` hears the full error.
 */
export async function reduced<T>(
  action: () => Promise<T>,
  note: (error: unknown) => void,
): Promise<T> {
  try {
    return await action()
  } catch (error) {
    const failure = apiFailureOf(error)
    // No key held is a state, not a refused call: there is no request to describe.
    if (failure !== 'missing') note(error)
    throw new Error(failure, { cause: error })
  }
}

/** What a client is built through, so no client is built without its rate limit. */
export type Transport = (accountId: string) => NonNullable<ClientOptions['fetch']>

/** The one place a Scenario client is constructed. */
export function clientFor(accountId: string, credentials: Credentials, transport: Transport) {
  return new Scenario({
    apiKey: credentials.key,
    apiSecret: credentials.secret,
    fetch: transport(accountId),
    // The SDK retries on its own; the job manager's retry is the one that knows the budget.
    maxRetries: 0,
  })
}
