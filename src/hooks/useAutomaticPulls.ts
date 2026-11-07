import { useEffect, useRef } from 'react'

/** How many pulls one key is worth by default. A bound, not a policy: every page costs a quota. */
const PULLS_MAX = 3

export type AutomaticPulls = {
  /** What the listing is asking. The count starts afresh whenever it changes. */
  key: string
  /** How many rows are drawn right now. */
  drawn: number
  /** Below how many drawn rows the list keeps asking on its own. */
  wanted?: number
  max?: number
  /** Whether a page is already on its way: a pull spent while one is in flight is spent on nothing. */
  fetching: boolean
  /**
   * A value that changes as an answer lands, which is what arms the next pull: a run of pages
   * drawing nothing moves nothing else.
   */
  answered: unknown
  /** Asks for the next page, or nothing at all when there is nobody to ask. */
  ask: (() => void) | null
}

/**
 * Pulls a listing on its own while too little is drawn, up to a ceiling — ADS's
 * `useAutomaticPulls`. Past it the surface waits for a scroll, and the end-of-list gesture takes
 * over. Answers whether another pull is due: it leaves after this render is on screen, and until
 * then the surface is still reading, not done.
 */
export function useAutomaticPulls({
  key,
  drawn,
  wanted = 1,
  max = PULLS_MAX,
  fetching,
  answered,
  ask,
}: AutomaticPulls): boolean {
  const pulls = useRef(0)
  // Read when asked, not once per render: a new key empties the count in the effect just below.
  const due = () => ask !== null && !fetching && drawn < wanted && pulls.current < max

  useEffect(() => {
    pulls.current = 0
  }, [key])

  useEffect(() => {
    if (!due()) return
    pulls.current += 1
    ask?.()
  }, [ask, drawn, wanted, max, fetching, answered])

  return due()
}
