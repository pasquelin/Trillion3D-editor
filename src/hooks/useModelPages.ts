import { useCallback, useEffect, useMemo, useState } from 'react'
import { refusalOfPage, type JobFailure } from '@shared/domain/failure'
import type { ModelPage, ModelQuery, ModelSummary } from '@shared/domain/model'
import { failureOf } from '@/services/failureMessage'
import { generation } from '@/services/generation'
import { useAccountChange } from './useAccountChange'
import { useLatest } from './useLatest'
import { onceEach } from './usePages'

/**
 * What the FIRST page asks for — what a panel waits on, not what its list will hold.
 *
 * 🛑 Small on purpose: the registry pages the catalogue a hundred records at a time and stops on
 * MATCHES, so a wide ask multiplies round trips. Measured by AI Desktop Studio at a hundred —
 * 4,99 s and five listings in series, four of them chasing a quota the filter could never fill.
 */
const FIRST_PAGE = 12

/**
 * Pages pulled on their own once the first is drawn, `FIRST_PAGE` apiece. Four, so the whole read
 * costs what the single wide ask cost — five listings either way, the same sixty-odd matches.
 */
const PULLS = 4

/** The catalogue as walked so far — the part of ADS's `Pages` its model surfaces read. */
type ModelPages = {
  /** Every page read so far, in the order they came, each model once. */
  items: readonly ModelSummary[]
  /**
   * Still waiting on the first page: neither « empty » nor « finished ». False for a walk that is
   * not enabled — nothing is on its way, so nothing is being waited on.
   */
  pending: boolean
  /**
   * What the service refused with, or `null`. A refusal and an end look alike on screen and must
   * not be said alike: one is worth trying again, the other is an answer. A code, which the screen
   * says in its own words.
   */
  refusal: JobFailure | null
}

/** The walk of one question, stamped with it so a late page is never shown for the next. */
type Walk = { asked: string; pages: readonly ModelPage[]; thrown: JobFailure | null }

/**
 * The catalogue walked page after page, the panel's and an agent's search alike: the first page,
 * then up to `pulls` more (as many as the panel's list by default) while fewer than `wanted` models
 * are held, each counted once — a model can be in the private listing and the public one — stopping
 * where the cursor does, or where it comes back unchanged: a listing answering the same page for
 * ever. `onPage` hears every page so far, and stops the walk by answering false. Answers the pages
 * read.
 */
export async function walkModelPages(
  search: (query: ModelQuery) => Promise<ModelPage>,
  query: ModelQuery,
  wanted: number,
  onPage: (pages: readonly ModelPage[]) => boolean = () => true,
  pulls: number = PULLS,
): Promise<readonly ModelPage[]> {
  const pages: ModelPage[] = []
  const held = new Set<string>()
  let cursor: string | undefined
  for (let pulled = 0; pulled <= pulls; pulled += 1) {
    const page = await search({ ...query, ...(cursor === undefined ? {} : { cursor }) })
    pages.push(page)
    for (const item of page.items) held.add(item.id)
    if (!onPage(pages)) break
    const next = page.cursor === null || page.cursor === cursor ? undefined : page.cursor
    if (next === undefined || held.size >= wanted) break
    cursor = next
  }
  return pages
}

/**
 * The catalogue walked page by page, for any surface that lists models — AI Desktop Studio's
 * `useModelPages`, on plain state where ADS pages through a query client: the pages are cached by
 * the service for ten minutes, so walking again on a remount costs no request.
 *
 * What ADS's paging does for this one listing, it does here: the first page small, then up to
 * `pulls` more on its own while fewer than `FIRST_PAGE × (pulls + 1)` models are drawn, an id
 * kept once — the walk covers the private listing then the public one, and a model can be in
 * both — and a walk that stops where the cursor does.
 */
export function useModelPages(
  key: readonly unknown[],
  query: ModelQuery,
  enabled: boolean,
  /**
   * Raised only where the list is DERIVED FROM rather than drawn: a service past the ceiling
   * would simply cease to exist.
   */
  pulls: number = PULLS,
): ModelPages {
  // Read at the walk rather than depended on: the caller builds the query inline, and its key is
  // what says the question changed.
  const latestQuery = useLatest(query)
  const [walk, setWalk] = useState<Walk | null>(null)
  // Bumped on an account change: what the previous key listed is not this one's to show.
  const [epoch, setEpoch] = useState(0)
  useAccountChange(useCallback(() => setEpoch(count => count + 1), []))

  const asked = `${epoch}|${JSON.stringify(key)}`

  useEffect(() => {
    if (!enabled) return

    let live = true
    walkModelPages(
      page => generation.provider.searchModels(page),
      { ...latestQuery.current, limit: FIRST_PAGE },
      FIRST_PAGE * (pulls + 1),
      pages => {
        if (live) setWalk({ asked, pages: [...pages], thrown: null })
        return live
      },
      pulls,
    ).catch((error: unknown) => {
      if (!live) return
      setWalk(current => ({
        asked,
        pages: current?.asked === asked ? current.pages : [],
        thrown: failureOf(error),
      }))
    })

    return () => {
      live = false
    }
  }, [asked, enabled, pulls, latestQuery])

  const current = walk?.asked === asked ? walk : null
  const items = useMemo(() => onceEach(current?.pages), [current])
  const pending = enabled && current === null

  return {
    items,
    pending,
    refusal: current?.thrown ?? refusalOfPage(current?.pages.at(-1), items.length),
  }
}
