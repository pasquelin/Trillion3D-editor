import { useEffect, useRef } from 'react'
import { useTreeFolds, type TreeFoldPanel } from '@/stores/treeFolds'
import { useLatest } from './useLatest'

/**
 * A tree's side of its panel's title-row fold button (`PanelFoldButton`): it says whether any
 * branch it draws is open (`anyExpanded`), which the button's word follows, and each new order calls
 * `apply` with whether every branch should open, `apply` as it stands NOW. An order issued before
 * this panel mounted is not replayed, and a change of `apply` alone never re-applies the last order.
 */
export function useFoldOrder(
  panel: TreeFoldPanel,
  anyExpanded: boolean,
  apply: (wanted: boolean) => void,
): void {
  useEffect(() => useTreeFolds.getState().note(panel, anyExpanded), [panel, anyExpanded])
  const order = useTreeFolds(state => state[panel])
  const initialStamp = useRef(order.stamp)
  const latest = useLatest(apply)
  useEffect(() => {
    if (initialStamp.current === order.stamp) return
    latest.current(order.wanted)
  }, [order.stamp, order.wanted, latest])
}
