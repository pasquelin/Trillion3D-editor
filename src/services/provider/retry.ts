import { isRecord } from '@shared/guards'
import { apiFailureOf } from './client'

/** What asking again might fix: a busy API, a server error, a dropped connection. */
function isRetryable(error: unknown): boolean {
  const failure = apiFailureOf(error)
  return failure === 'rate-limited' || failure === 'server' || failure === 'network'
}

type RetryOptions = {
  maxRetries: number
  sleep: (ms: number) => Promise<void>
  /** What asking again might fix here, when it is less than a read's `isRetryable`. */
  retryable?: (error: unknown) => boolean
}

const BACKOFF_BASE_MS = 1000

const BACKOFF_CEILING_MS = 30_000

/** Spreads the retries of jobs that failed together, so they do not hit the API together again. */
const JITTER = 0.2

function backoffDelay(attempt: number): number {
  const nominal = Math.min(BACKOFF_BASE_MS * 2 ** attempt, BACKOFF_CEILING_MS)
  return Math.round(nominal * (1 - JITTER + 2 * JITTER * Math.random()))
}

/** A job holds its concurrency slot while it waits: past this it comes back early. */
const ASKED_CEILING_MS = 60_000

/**
 * The delay a refusal names, in milliseconds, or `null` where it names none — the API's headers
 * and the editor's own rate limit alike. Honoured rather than averaged with the backoff: whoever
 * names a delay knows when its window reopens. The SDK would read them itself, but it is built
 * with `maxRetries: 0` so that only this retry spends the budget.
 */
function askedDelay(error: unknown): number | null {
  const headers = isRecord(error) ? error.headers : null
  if (!(headers instanceof Headers)) return null
  const inMs = Number(headers.get('retry-after-ms') ?? Number.NaN)
  if (Number.isFinite(inMs)) return inMs
  const inSeconds = Number(headers.get('retry-after') ?? Number.NaN)
  return Number.isFinite(inSeconds) ? inSeconds * 1000 : null
}

type Retry = <T>(action: () => Promise<T>) => Promise<T>

/** Exponential backoff with jitter, ported from AI Desktop Studio. */
export function createRetry({ maxRetries, sleep, retryable = isRetryable }: RetryOptions): Retry {
  return async action => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await action()
      } catch (error) {
        if (attempt >= maxRetries || !retryable(error)) throw error

        const asked = askedDelay(error)
        await sleep(asked === null ? backoffDelay(attempt) : Math.min(asked, ASKED_CEILING_MS))
      }
    }
  }
}
