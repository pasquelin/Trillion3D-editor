import type { createFoliageSurface } from '@/runtime/foliageSurface'

/**
 * The editor viewport's foliage, for `foliage.stats` and `foliage.frame`: one viewport at a time,
 * and read without loading the view (`foliageView.ts`, which comes with its first viewport).
 */
type FoliageView = {
  stats(): ReturnType<ReturnType<typeof createFoliageSurface>['stats']>
  /** Points the editor camera at the selected instances; false when none is selected. */
  frameSelection(): boolean
}

let current: FoliageView | null = null

export function requireFoliageView(): FoliageView {
  if (!current) throw new Error('The scene viewport is not open')
  return current
}

/** `view` is the viewport's from now on; what it answers takes it back, unless another came since. */
export function holdFoliageView(view: FoliageView): () => void {
  current = view
  return () => {
    if (current === view) current = null
  }
}
