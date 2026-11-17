import { useCallback, useEffect, useMemo } from 'react'
import { GestureCancelled } from '@/core/historySteps'
import type { CommandScope } from '@shared/domain/command'
import { heldEditGesture, inEditGesture } from '@/core/gesture'
import { useFrontPath, type DocumentKind } from '@/features/shell/documents'
import { useDocumentKeys, type DocumentKeys } from '@/hooks/useDocumentKeys'
import type { FileDocuments } from '@/stores/fileDocuments'

type FileDocumentPort<T> = {
  path: string
  /** The family this file is held in — the store its actions edit too. */
  documents: FileDocuments<T>
  /**
   * The tab kind, the domain of the actions ⌘Z and ⇧⌘Z run while this tab is in front:
   * `<kind>.undo`, `<kind>.redo`. ⌘S is `DOCUMENT_KIND_SPECS`'.
   */
  kind: DocumentKind
  /** The three sentences a file document says about itself, already translated. */
  messages: { loadFailed: string; invalid: string; writeFailed: string }
  /**
   * Whether this view hears ⌘Z and ⇧⌘Z for the file while its tab is in front; false for a second
   * view of it that only reads it — the Sequence editor under a sequence's tab, which hears them.
   */
  hears?: boolean
}

type FileDocument<T> = {
  value: T | null
  /** The same document as text. Authoritative while a text view is the one being typed into. */
  source: string
  error: string | null
  /** Replaces the value from a form — one ⌘Z — and rewrites the text under it. */
  change: (value: T) => void
  /** Takes what was typed. The value follows on the next `adopt` or `save`, never per keystroke. */
  changeSource: (source: string) => void
  /** Reads the text back into a value — what LEAVING a text view has to do first. */
  adopt: () => boolean
}

const SCOPES: readonly CommandScope[] = ['global', 'scene']

/** ⌘Z and ⇧⌘Z of a file view: the family's own actions, the level's history not reached. */
const keysOf = (kind: DocumentKind): DocumentKeys => ({
  'scene.undo': { action: `${kind}.undo` },
  'scene.redo': { action: `${kind}.redo` },
})

/**
 * One file of the project, opened as a document — AI Desktop Studio's `useFileDocument`: read on
 * arrival, edited as a value or as text, written by ⌘S like every other document.
 *
 * The state lives in the family's store (`stores/fileDocuments.ts`) rather than in the component,
 * so an agent's edit lands in the open tab and ⌘Z undoes it; the keys are heard the way the GUI
 * editor hears its own (`GuiDocument`), each one the action an agent would call.
 */
export function useFileDocument<T>({
  path,
  documents,
  kind,
  messages,
  hears = true,
}: FileDocumentPort<T>): FileDocument<T> {
  const entry = documents.useEntries(state => state.entries[path] ?? null)
  // A read that failed, as the family holds it: every reader of the file says the same, and it is
  // forgotten once none shows the file any more.
  const failed = documents.useEntries(state => state.unreadable[path] === true)
  useEffect(() => documents.shown(path), [documents, path])
  const front = useFrontPath(kind) === path
  const loaded = entry !== null
  const keys = useMemo(() => keysOf(kind), [kind])

  // Read on arrival, and again whenever its entry goes while it is shown — dropped by a Don't save
  // that the action asking it then did not follow through: it would say « Loading » for good.
  useEffect(() => {
    if (loaded) return
    // What refused is held by the family (`unreadable`), said below.
    documents.ensure(path).catch(() => undefined)
  }, [documents, path, loaded])

  useDocumentKeys(hears && front && loaded, path, SCOPES, keys)

  // A form writes its document straight, as a step of the gesture its field holds; the rest of a
  // drag a ⌘Z took back lands nowhere.
  const change = useCallback(
    (value: T) => {
      try {
        inEditGesture(heldEditGesture(), () => documents.change(path, value))
      } catch (error) {
        if (!(error instanceof GestureCancelled)) throw error
      }
    },
    [documents, path],
  )
  const changeSource = useCallback(
    (source: string) => documents.changeSource(path, source),
    [documents, path],
  )
  const adopt = useCallback(() => documents.adopt(path), [documents, path])

  const trouble = entry?.trouble ?? null
  // A read that failed says so while nothing else is held: a later read that worked wins.
  const error =
    failed && !loaded ? messages.loadFailed : trouble ? messages[trouble] : (entry?.notice ?? null)

  return {
    value: entry?.value ?? null,
    source: entry?.source ?? '',
    error,
    change,
    changeSource,
    adopt,
  }
}
