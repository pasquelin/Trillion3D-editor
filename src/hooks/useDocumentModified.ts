import { useCallback, useSyncExternalStore } from 'react'
// Beside the tab API in ADS; a module of its own here, which `features/shell/documents.ts` writes.
import { documentIsMarkedModified, subscribeDocumentModified } from '@/stores/documentModified'

/**
 * Whether the tab of this document currently holds unsaved work. Written by `useDocumentTitle`
 * from the space that owns the document, and read by the tab chrome that draws the mark.
 */
export function useDocumentModified(documentId: string): boolean {
  const read = useCallback(() => documentIsMarkedModified(documentId), [documentId])
  return useSyncExternalStore(subscribeDocumentModified, read, read)
}
