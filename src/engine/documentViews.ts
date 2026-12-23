import { useLevelStore } from '@/stores/level'

/**
 * One part of each level document's own view, by the document it shows: several tabs stand mounted
 * at once — the scene, a model, an avatar —, and an action reaches the one of the document edited.
 */
export function createDocumentViews<T>() {
  const views = new Map<string, T>()
  return {
    /** `view` is `document`'s from now on; what it answers takes it back, unless another came since. */
    hold(document: string, view: T): () => void {
      views.set(document, view)
      return () => {
        if (views.get(document) === view) views.delete(document)
      }
    },
    /** The view of the document edited now, or null while it has none. */
    edited: (): T | null => views.get(useLevelStore.getState().document) ?? null,
  }
}
