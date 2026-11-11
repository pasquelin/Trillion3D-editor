import { useCallback, useSyncExternalStore } from 'react'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { documentIdParts, documentOf } from '../documents'
import { holdsUnsavedWork } from './closeTab'

const FOLLOWS_NOTHING = (): void => undefined

/**
 * Whether tab `id` holds unsaved work, as its kind tells (`holdsUnsavedWork`, what a close asks
 * about): the mark beside its title. Read off the kind's own stores rather than written by its
 * view, so a tab in the background — opened behind by an agent, its view never drawn — is marked
 * right too.
 */
export function useUnsavedMark(id: string): boolean {
  const kind = documentIdParts(id)?.kind
  const subscribe = useCallback(
    (listener: () => void) =>
      (kind && DOCUMENT_KIND_SPECS[kind].watch?.(listener)) || FOLLOWS_NOTHING,
    [kind],
  )
  const read = useCallback(() => {
    const held = documentOf(id)
    return held !== null && holdsUnsavedWork(held)
  }, [id])
  return useSyncExternalStore(subscribe, read, read)
}
