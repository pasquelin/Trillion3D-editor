import { createDockview, type DockviewApi } from 'dockview-react'
import { setDocumentsApi } from '@/features/shell/documents'

/**
 * A live centre for the suites in `host`, set as the documents' own: its tabs draw bare elements,
 * so no document's view ever mounts, as behind. Dockview watches its host's size, which jsdom has no
 * observer for, and nothing here is measured: one that does nothing stands in.
 */
export function documentsCentre(host = document.createElement('div')): DockviewApi {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const dock = createDockview(host, {
    createComponent: () => ({ element: document.createElement('div'), init: () => undefined }),
  })
  setDocumentsApi(dock)
  return dock
}
