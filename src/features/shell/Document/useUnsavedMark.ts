import { useCallback, useSyncExternalStore } from 'react'
import { DOCUMENT_KIND_SPECS, holdsUnsavedWork } from '@/features/document/documentKinds'
import { documentIdParts } from '../documents'

const FOLLOWS_NOTHING = (): void => undefined

/**
 * Whether tab `id` holds unsaved work, as its kind tells (`dirty`, what a close asks about): the
 * mark beside its title. Read off the kind's own stores rather than written by its view, so a tab
 * in the background — opened behind by an agent, its view never drawn — is marked right too. Its
 * kind and file are read off the id once, not off the tab at every change of a store: a tab whose
 * id carries no file — the level's — stands for the one document its kind holds (`held`), whose
 * store its kind follows.
 */
export function useUnsavedMark(id: string): boolean {
  const parts = documentIdParts(id)
  const spec = parts && DOCUMENT_KIND_SPECS[parts.kind]
  const path = parts?.path ?? null
  const subscribe = useCallback(
    (listener: () => void) => spec?.dirty?.watch(listener) ?? FOLLOWS_NOTHING,
    [spec],
  )
  const kind = parts?.kind ?? null
  const read = useCallback(() => {
    const file = path ?? spec?.held?.()[0] ?? null
    return kind !== null && file !== null && holdsUnsavedWork({ kind, path: file })
  }, [kind, spec, path])
  return useSyncExternalStore(subscribe, read, read)
}
