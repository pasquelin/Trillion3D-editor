import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { refusalOfPage, type ApiFailure, type JobFailure } from '@shared/domain/failure'
import { failureOf } from '@/services/failureMessage'
import { useAccountChange } from './useAccountChange'
import { useLatest } from './useLatest'

/** One answer of a paged listing. `refused` says why it is short, as a model page says it. */
export type Page<T> = {
  items: readonly T[]
  cursor: string | null
  refused?: ApiFailure
  /**
   * The ids the source answered, when a filter of this side kept fewer as `items`: a page whose
   * filter kept none still moved the listing on. Absent, `items` are all it answered.
   */
  seen?: readonly string[]
}

/**
 * How many pages bringing nothing new are walked before the listing is called finished. A page or
 * two of pure duplicates is ordinary, and each one costs a search quota.
 */
const BARREN_MAX = 3

type Pages<T> = {
  /** The question being walked: it changes with the key, on a retry and with another account. */
  asked: string
  /** Every page read so far, in the order they came, each item once. */
  items: readonly T[]
  /** Nothing more to ask for: the listing ran out, or the API refused. */
  exhausted: boolean
  /** Still waiting on the first page: neither « empty » nor « finished ». */
  pending: boolean
  /** A page is on its way, the first one included. */
  fetching: boolean
  /** How many pages have landed. It moves on an answer that brought nothing; nothing else does. */
  pagesRead: number
  /**
   * What the source refused with, or `null`. A refusal and an end look alike on screen and must
   * not be said alike: one is worth trying again, the other is an answer. A code, which the screen
   * says in its own words.
   */
  refusal: JobFailure | null
  /** Asks for the next page. Safe to call again before it has answered. */
  more: () => void
  /** Reads it again from its first page: what a refusal is worth offering. */
  retry: () => void
}

/** The walk of one question, stamped with it so a late page is never shown for the next. */
type Walk<T> = {
  asked: string
  pages: readonly Page<T>[]
  /** What the source threw, as the code it carries. */
  thrown: JobFailure | null
  /** Where the next page starts, `null` once there is none. */
  next: string | null
  fetching: boolean
}

/**
 * A listing accumulated page by page, keyed by what it is asking — ADS's `usePages`, on plain state
 * where ADS pages through a query client, as `useModelPages` does. The paging policy is stated once
 * here: one page in flight, an id seen once, a listing that stops when its cursor does.
 */
export function usePages<T extends { id: string }>(
  key: readonly unknown[],
  read: (from: { cursor?: string }) => Promise<Page<T>>,
): Pages<T> {
  const latestRead = useLatest(read)
  const [walk, setWalk] = useState<Walk<T> | null>(null)
  // Bumped on an account change: what the previous key listed is not this one's to show, and on a
  // retry, which reads again from nothing.
  const [epoch, setEpoch] = useState(0)
  const again = useCallback(() => setEpoch(count => count + 1), [])
  useAccountChange(again)
  const asked = `${epoch}|${JSON.stringify(key)}`

  // The question being asked and whether a page is out, read by callbacks that outlive a render.
  const current = useRef<{ asked: string; walk: Walk<T> | null }>({ asked, walk })
  current.current = { asked, walk: walk?.asked === asked ? walk : null }
  // The page out right now, so two asks before the next render send one request.
  const out = useRef<string | null>(null)

  const fetchPage = useCallback(
    (question: string, pages: readonly Page<T>[], cursor: string | undefined) => {
      const sent = `${question}|${cursor ?? ''}`
      out.current = sent
      const answered = (update: Partial<Walk<T>>) => {
        if (out.current === sent) out.current = null
        setWalk(held => {
          if (current.current.asked !== question) return held
          const base: Walk<T> = held?.asked === question ? held : emptyWalk(question)
          return { ...base, ...update, fetching: false }
        })
      }
      latestRead.current(cursor === undefined ? {} : { cursor }).then(
        page => {
          const read = [...pages, page]
          answered({ pages: read, thrown: null, next: nextCursor(page, read, cursor) })
        },
        (error: unknown) => answered({ thrown: failureOf(error), next: null }),
      )
    },
    [latestRead],
  )

  useEffect(() => {
    setWalk({ ...emptyWalk(asked), fetching: true })
    fetchPage(asked, [], undefined)
  }, [asked, fetchPage])

  const more = useCallback(() => {
    const held = current.current.walk
    if (!held || held.fetching || held.next === null) return
    if (out.current === `${current.current.asked}|${held.next}`) return
    const { pages, next } = held
    setWalk({ ...held, fetching: true })
    fetchPage(current.current.asked, pages, next)
  }, [fetchPage])

  const shown = walk?.asked === asked ? walk : null
  const items = useMemo(() => onceEach(shown?.pages), [shown?.pages])

  return {
    asked,
    items,
    exhausted: shown !== null && !shown.fetching && shown.next === null,
    pending: shown === null || (shown.fetching && shown.pages.length === 0),
    fetching: shown === null || shown.fetching,
    pagesRead: shown?.pages.length ?? 0,
    refusal: shown?.thrown ?? refusalOfPage(shown?.pages.at(-1), items.length),
    more,
    retry: again,
  }
}

function emptyWalk<T>(asked: string): Walk<T> {
  return { asked, pages: [], thrown: null, next: null, fetching: false }
}

/**
 * Where the next page starts, or `null`. Two ways a listing ends without saying so: the offset
 * stops advancing at its ceiling and the API answers the same page for ever, and a run of pages
 * the source answered with nothing new is the same dead end one step slower. What a filter of this
 * side kept does not count: a page it emptied still read rows never read before.
 */
function nextCursor<T extends { id: string }>(
  page: Page<T>,
  pages: readonly Page<T>[],
  asked: string | undefined,
): string | null {
  if (page.cursor === null || page.cursor === asked) return null
  return barrenTail(pages) >= BARREN_MAX ? null : page.cursor
}

/** How many pages, counting back from the last, answered nothing the ones before them held. */
function barrenTail<T extends { id: string }>(pages: readonly Page<T>[]): number {
  const held = new Set<string>()
  let barren = 0
  for (const [index, page] of pages.entries()) {
    const before = held.size
    for (const id of page.seen ?? page.items.map(item => item.id)) held.add(id)
    barren = index > 0 && held.size === before ? barren + 1 : 0
  }
  return barren
}

/**
 * The pages, minus what a later one repeats: these listings page by offset over something that
 * keeps growing, so the same row can come back — twice on screen, and twice under one React key.
 */
export function onceEach<T extends { id: string }>(
  pages: readonly { items: readonly T[] }[] | undefined,
): readonly T[] {
  const held = new Map<string, T>()
  for (const page of pages ?? []) {
    for (const item of page.items) if (!held.has(item.id)) held.set(item.id, item)
  }
  return [...held.values()]
}
