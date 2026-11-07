import { showNewDocument } from '@/features/shell/dialogStore'
import { documentIdParts, useFrontDocument } from '@/features/shell/documents'
import type { CreatableKind, NewKind } from './creatable'
import { DOCUMENT_KIND_SPECS } from './documentKinds'

/**
 * The kind of the document in front — ADS's `toolSurface()`: the tab one is working in decides
 * what the window offers first.
 */
function currentSurface(): CreatableKind | null {
  // What each tab makes (`creates`): the level viewport a level, the code editor a script.
  const kind = documentIdParts(useFrontDocument.getState().id)?.kind
  return (kind && DOCUMENT_KIND_SPECS[kind].creates) ?? null
}

/**
 * The « Nouveau document » window. With no kind — File › New…, the rail's « + » — it asks WHAT to
 * make first: the surface ORDERS the kinds and never filters them, or creating depends again on
 * the screen one is on. With one — a row of File › New file ▸, File › New project…, the Content
 * Browser's « + » — its section is open, and the name, the template and the folder are still
 * asked.
 */
export function createDocumentOfKind(
  kind: NewKind | null,
  picked: string | null = null,
): Promise<void> {
  return showNewDocument({ kind, surface: currentSurface(), picked })
}
