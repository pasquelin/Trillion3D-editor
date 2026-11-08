import { useEffect, useState } from 'react'
import { hlodLayerDocuments } from './hlodLayerDocuments'

/** A chain as read so far, and whether its far end is known: no layer of it is still to read. */
type LayerChain = { paths: string[]; complete: boolean }

/**
 * A layer and the layers that build it again farther, nearest first, each by its path: what its
 * tab says the chain is. A layer not read yet is read, and joins the chain once it is; one that
 * does not read, or comes back to a layer already in the chain, ends it.
 */
export function useLayerChain(path: string | null): LayerChain {
  const entries = hlodLayerDocuments.useEntries(state => state.entries)
  const [unreadable, setUnreadable] = useState<string | null>(null)
  const paths: string[] = []
  let next: string | undefined = path ?? undefined
  while (next && !paths.includes(next) && entries[next]) {
    paths.push(next)
    next = entries[next]?.value.parent
  }
  const unread = next && !paths.includes(next) && next !== unreadable ? next : null
  useEffect(() => {
    if (unread) hlodLayerDocuments.ensure(unread).catch(() => setUnreadable(unread))
  }, [unread])
  // A layer that does not read leaves the far end unknown: nothing may be written as the end.
  return { paths, complete: unread === null && next !== unreadable }
}
