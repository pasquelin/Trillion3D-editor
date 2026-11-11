import { useEffect } from 'react'
import { useTreeFolds, type TreeFoldPanel } from '@/stores/treeFolds'
import { useLatest } from './useLatest'

/**
 * A tree's side of its panel's title-row fold button (`PanelFoldButton`): it says whether any
 * branch it draws is open (`anyExpanded`), which the button's word follows — nothing once it is
 * gone —, and each order issued while it stands calls `apply`, as it stands NOW, with whether every
 * branch should open. The orders are heard, never read: the tree is not drawn again for the store's
 * changes, and one issued before it mounted is never played.
 */
export function useFoldOrder(
  panel: TreeFoldPanel,
  anyExpanded: boolean,
  apply: (wanted: boolean) => void,
): void {
  useEffect(() => useTreeFolds.getState().note(panel, anyExpanded), [panel, anyExpanded])
  useEffect(() => () => useTreeFolds.getState().note(panel, false), [panel])
  const latest = useLatest(apply)
  useEffect(
    () =>
      useTreeFolds.subscribe((now, before) => {
        if (now[panel].stamp !== before[panel].stamp) latest.current(now[panel].wanted)
      }),
    [panel, latest],
  )
}
