import { useEffect, useId, useLayoutEffect } from 'react'
import { useTreeFolds, type TreeFoldPanel, type TreeShown } from '@/stores/treeFolds'
import { useLatest } from './useLatest'

/**
 * A tree's side of its panel's title-row fold button (`PanelFoldButton`): while it is drawn, it
 * says whether it has a branch to fold and whether one is open (`shown`) — the button greys with
 * no tree drawn, or none with a branch, and its word follows what they draw open —, and each order
 * issued while it stands calls `apply`, as it stands NOW, with whether every branch should open.
 * The orders are heard, never read: the tree is not drawn again for the store's changes, and one
 * issued before it mounted is never played.
 */
export function useFoldOrder(
  panel: TreeFoldPanel,
  { branches, open }: TreeShown,
  apply: (wanted: boolean) => void,
): void {
  const id = useId()
  // Before the page is painted: the button never shows lit over no tree, nor greyed over one.
  useLayoutEffect(
    () => useTreeFolds.getState().noteTree(id, panel, { branches, open }),
    [id, panel, branches, open],
  )
  const latest = useLatest(apply)
  useEffect(
    () =>
      useTreeFolds.subscribe((now, before) => {
        if (now[panel].stamp !== before[panel].stamp) latest.current(now[panel].wanted)
      }),
    [panel, latest],
  )
}
