import { useCallback, useState } from 'react'
import { useAccountChange } from './useAccountChange'

/**
 * The question a paged walk is answering, as a string stamped on its pages so a late page is never
 * shown for the next question. It changes with `key`, on `again` (a retry reads from nothing) and
 * with another account: what the previous one listed is not this one's to show.
 */
export function useWalkKey(key: readonly unknown[]): { asked: string; again: () => void } {
  const [epoch, setEpoch] = useState(0)
  const again = useCallback(() => setEpoch(count => count + 1), [])
  useAccountChange(again)
  return { asked: `${epoch}|${JSON.stringify(key)}`, again }
}
