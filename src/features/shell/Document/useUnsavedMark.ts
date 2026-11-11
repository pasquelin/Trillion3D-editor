import { useCallback, useSyncExternalStore } from 'react'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { scenePathOf, useLevelStore } from '@/stores/level'
import { documentIdParts } from '../documents'

const FOLLOWS_NOTHING = (): void => undefined

/**
 * Whether tab `id` holds unsaved work, as its kind tells (`dirty`, what a close asks about): the
 * mark beside its title. Read off the kind's own stores rather than written by its view, so a tab
 * in the background — opened behind by an agent, its view never drawn — is marked right too. Its
 * kind and file are read off the id once, not off the tab at every change of a store: the level's
 * file is the scene held, whose store its kind follows.
 */
export function useUnsavedMark(id: string): boolean {
  const parts = documentIdParts(id)
  const dirty = parts && DOCUMENT_KIND_SPECS[parts.kind].dirty
  const path = parts?.path ?? null
  const subscribe = useCallback(
    (listener: () => void) => dirty?.watch(listener) ?? FOLLOWS_NOTHING,
    [dirty],
  )
  const read = useCallback(() => {
    const file = path ?? scenePathOf(useLevelStore.getState())
    return file !== null && dirty?.is(file) === true
  }, [dirty, path])
  return useSyncExternalStore(subscribe, read, read)
}
