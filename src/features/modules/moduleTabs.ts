import { DOCUMENT_KIND_SPECS, holdsUnsavedWork } from '@/features/document/documentKinds'
import {
  documentIdParts,
  documentOf,
  fileTitleOf,
  openDocumentIds,
  tabTitleOf,
} from '@/features/shell/documents'

/**
 * The open tabs of documents a module's kind holds (`DocumentKindSpec.module`): a module switched
 * off closes them (`modules.set`), what they hold unsaved saved first once said; its files stay.
 */

/** The ids of the open tabs whose kind is of one of `names`' modules, in the centre's order. */
export function moduleTabs(names: readonly string[]): string[] {
  return openDocumentIds().filter(id => {
    const kind = documentIdParts(id)?.kind
    const module = kind ? DOCUMENT_KIND_SPECS[kind].module : undefined
    return module !== undefined && names.includes(module)
  })
}

/** Those of them holding unsaved work, by the name their tab shows, as a close's question says. */
export function unsavedModuleTabs(names: readonly string[]): string[] {
  return moduleTabs(names).flatMap(id => {
    const held = documentOf(id)
    return held && holdsUnsavedWork(held) ? [tabTitleOf(id) ?? fileTitleOf(held.path)] : []
  })
}
