import { useEffect, useRef } from 'react'
import { useTreeFolds, type TreeFoldPanel } from '@/stores/treeFolds'
import { useLatest } from './useLatest'

/**
 * Answers the title row's fold button for a panel: each new order calls `apply` with the targets
 * as they stand NOW and whether every one should open. An order issued before this panel mounted
 * is not replayed, and a change of `targets` or `apply` alone never re-applies the last order.
 */
export function useFoldOrder<T>(
  panel: TreeFoldPanel,
  targets: T,
  apply: (targets: T, wanted: boolean) => void,
): void {
  const order = useTreeFolds(state => state[panel])
  const initialStamp = useRef(order.stamp)
  const latest = useLatest({ targets, apply })
  useEffect(() => {
    if (initialStamp.current === order.stamp) return
    latest.current.apply(latest.current.targets, order.wanted)
  }, [order.stamp, order.wanted, latest])
}
