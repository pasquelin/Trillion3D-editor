import type { createFoliageSurface } from '@/runtime/foliageSurface'
import { createDocumentViews } from './documentViews'

/**
 * The foliage of the document edited, for `foliage.stats` and `foliage.frame`: read without
 * loading the view (`foliageView.ts`, which comes with its first viewport).
 */
type FoliageView = {
  stats(): ReturnType<ReturnType<typeof createFoliageSurface>['stats']>
  /** Points the editor camera at the selected instances; false when none is selected. */
  frameSelection(): boolean
}

const views = createDocumentViews<FoliageView>()

/** Holds a document's foliage view; what it answers lets it go. */
export const holdFoliageView = views.hold

export function requireFoliageView(): FoliageView {
  const view = views.edited()
  if (!view) throw new Error('The scene viewport is not open')
  return view
}
