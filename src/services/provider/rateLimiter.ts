import type { ClientOptions } from '@scenario-labs/sdk'
import { kept } from '@/helpers/format'

/**
 * Scenario's documented ceiling — 100 requests a minute per API key — kept by the editor itself,
 * as AI Desktop Studio does, rather than learnt from a 429. Ported from ADS
 * (`main/provider/rateLimiter.ts`); the urgent mark travels as a request header instead of an
 * `AsyncLocalStorage`, which a page does not have.
 */
const REQUESTS_PER_WINDOW = 100

const RATE_WINDOW_MS = 60_000

/** Kept below the ceiling: the API's window and ours do not start at the same instant. */
const RATE_MARGIN = 5

/** How long a call may wait for room before it answers a 429 of its own. */
const MAX_WAIT_MS = 10_000

/** Room an ordinary call can never take: a cancellation must get through a full window. */
const URGENT_RESERVE = 5

/** What an urgent call may fill: the whole window, short of the margin. */
const URGENT_REQUESTS_PER_WINDOW = REQUESTS_PER_WINDOW - RATE_MARGIN

export const ORDINARY_REQUESTS_PER_WINDOW = URGENT_REQUESTS_PER_WINDOW - URGENT_RESERVE

/**
 * The header a call carries to be served ahead of the queue. Read and removed by the transport,
 * so it never reaches the API (and never needs a CORS allowance).
 */
export const URGENT_HEADER = 'x-t3d-urgent'

type Priority = 'ordinary' | 'urgent'

type Delay = (ms: number, signal?: AbortSignal) => Promise<void>

type RateLimiterOptions = {
  now: () => number
  delay: Delay
}

/** `null` once a call is admitted; held past its wait, how long until the window has room. */
type RateLimiter = {
  acquire: (signal?: AbortSignal, priority?: Priority) => Promise<number | null>
}

/** A sliding window over the instants admitted, served one caller at a time, urgent first. */
function createRateLimiter({ now, delay }: RateLimiterOptions): RateLimiter {
  const admitted: number[] = []

  const forget = (at: number): void => {
    const live = admitted.findIndex(instant => instant + RATE_WINDOW_MS > at)
    admitted.splice(0, live === -1 ? admitted.length : live)
  }

  const wait = async (
    deadline: number,
    priority: Priority,
    signal?: AbortSignal,
  ): Promise<number | null> => {
    const ceiling =
      priority === 'urgent' ? URGENT_REQUESTS_PER_WINDOW : ORDINARY_REQUESTS_PER_WINDOW

    for (;;) {
      signal?.throwIfAborted()

      const at = now()
      forget(at)

      const oldest = admitted[0]
      if (oldest === undefined || admitted.length < ceiling) {
        admitted.push(at)
        return null
      }

      const until = oldest + RATE_WINDOW_MS
      if (until > deadline) return until - at

      await delay(until - at, signal)
    }
  }

  const waiting: Record<Priority, (() => void)[]> = { urgent: [], ordinary: [] }
  let serving = false

  const takeTurn = (priority: Priority): Promise<void> => {
    if (!serving) {
      serving = true
      return Promise.resolve()
    }
    return new Promise(resolve => waiting[priority].push(resolve))
  }

  const passTurn = (): void => {
    const next = waiting.urgent.shift() ?? waiting.ordinary.shift()
    serving = next !== undefined
    next?.()
  }

  return {
    acquire: (signal, priority = 'ordinary') => {
      if (signal?.aborted) return Promise.reject(signal.reason)

      const deadline = now() + MAX_WAIT_MS
      const served = takeTurn(priority)
        .then(() => wait(deadline, priority, signal))
        .finally(passTurn)

      return abortable(served, signal)
    },
  }
}

function abortable(served: Promise<number | null>, signal?: AbortSignal): Promise<number | null> {
  if (!signal) return served

  return new Promise((resolve, reject) => {
    const giveUp = (): void => reject(signal.reason)
    signal.addEventListener('abort', giveUp, { once: true })
    served.then(resolve, reject).finally(() => signal.removeEventListener('abort', giveUp))
  })
}

/** One window per account: two keys are two quotas. */
type RateLimiters = { of: (account: string) => RateLimiter }

export function createRateLimiters(options: RateLimiterOptions): RateLimiters {
  const limiters = new Map<string, RateLimiter>()
  return {
    of: account => kept(limiters, account, () => createRateLimiter(options)),
  }
}

type Fetch = NonNullable<ClientOptions['fetch']>

/** A 429 of our own, so the retry reads a held call the way it reads the API's, delay included. */
function heldResponse(retryAfterMs: number): Response {
  return new Response(JSON.stringify({ message: "held by the editor's own rate limit" }), {
    status: 429,
    headers: { 'content-type': 'application/json', 'retry-after-ms': String(retryAfterMs) },
  })
}

/** Whether a call asked to be served first, and its headers without the mark. */
function priorityOf(init: RequestInit | undefined): { priority: Priority; init?: RequestInit } {
  const headers = new Headers(init?.headers)
  if (!headers.has(URGENT_HEADER)) return { priority: 'ordinary', ...(init && { init }) }
  headers.delete(URGENT_HEADER)
  return { priority: 'urgent', init: { ...init, headers } }
}

/** The fetch every client is built with: admitted by its account's window, or held. */
export function limitedTransport(limiters: RateLimiters, send: Fetch) {
  return (accountId: string): Fetch => {
    const limiter = limiters.of(accountId)
    return async (input, init) => {
      const { priority, init: sent } = priorityOf(init)
      const held = await limiter.acquire(init?.signal ?? undefined, priority)
      if (held !== null) return heldResponse(held)
      return await send(input, sent)
    }
  }
}
