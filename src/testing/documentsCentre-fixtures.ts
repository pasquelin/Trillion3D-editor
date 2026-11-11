import { createDockview, type DockviewApi } from 'dockview-react'
import { openDocument, setDocumentsApi, type DocumentKind } from '@/features/shell/documents'

/** The scene and the material the suites of the centre open. */
export const SCENE = 'Scenes/Main.scene.json'
export const MATERIAL = 'Materials/Plain.mtlx'

/** A document a suite opens in the centre: its kind and its file. */
type Opened = readonly [kind: DocumentKind, path: string]

/** The level's tab with a material opened in front of it: where most suites of the centre start. */
export const LEVEL_AND_MATERIAL: readonly Opened[] = [
  ['level', SCENE],
  ['material', MATERIAL],
]

/**
 * A live centre for the suites in `host`, set as the documents' own, `opened` opened in it in
 * their order — the last in front: its tabs draw bare elements, so no document's view ever mounts,
 * as behind. Dockview watches its host's size, which jsdom has no observer for, and nothing here
 * is measured: one that does nothing stands in.
 */
export function documentsCentre(
  opened: readonly Opened[] = [],
  host = document.createElement('div'),
): DockviewApi {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const dock = createDockview(host, {
    createComponent: () => ({ element: document.createElement('div'), init: () => undefined }),
  })
  setDocumentsApi(dock)
  for (const [kind, path] of opened) openDocument(kind, path)
  return dock
}
