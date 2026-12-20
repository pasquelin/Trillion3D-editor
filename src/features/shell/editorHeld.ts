import { useProjectStore } from '@/stores/project'
import { useEditorStart } from './editorStart'

/**
 * Why the editor holds its work back, or null when it is free: `starting` while it loads
 * (`useEditorStart`), every control greyed; `noProject` once the last project's reopening has
 * found none, only what makes sense with no project left on (open or create one, the settings,
 * the help). Held either way, its panels are closed and its centre is the start page
 * (`EditorStartScreen`): the one state gives way to the other with nothing moved.
 *
 * Before the start is followed — a test — nothing is held: the editor as it is. Shown at once
 * before the last project's reopening was known (`shownEarly`), the editor has no project yet: it
 * holds as with none, its start page in the centre, until that reopening or the person opens one.
 */
export type EditorHeld = 'starting' | 'noProject' | null

type HeldFacts = { waiting: unknown; project: unknown; known: boolean; shownEarly: boolean }

/** `EditorHeld` from what it is read off. */
export const heldOf = ({ waiting, project, known, shownEarly }: HeldFacts): EditorHeld => {
  if (waiting !== null) return 'starting'
  return (known || shownEarly) && project === null ? 'noProject' : null
}

/** Why the editor holds its work back now. */
export const editorHeld = (): EditorHeld =>
  heldOf({
    waiting: useEditorStart.getState().waiting,
    project: useProjectStore.getState().project,
    known: useProjectStore.getState().known,
    shownEarly: useEditorStart.getState().shownEarly,
  })

/** `editorHeld`, followed. */
export function useEditorHeld(): EditorHeld {
  const waiting = useEditorStart(state => state.waiting !== null)
  const shownEarly = useEditorStart(state => state.shownEarly)
  const known = useProjectStore(state => state.known)
  const none = useProjectStore(state => state.project === null)
  if (waiting) return 'starting'
  return (known || shownEarly) && none ? 'noProject' : null
}

/** Follows `editorHeld` in both stores it reads; returns what stops following. */
export function followEditorHeld(listener: () => void): () => void {
  const stopStart = useEditorStart.subscribe(listener)
  const stopProject = useProjectStore.subscribe(listener)
  return () => {
    stopStart()
    stopProject()
  }
}

/** The i18n key of what a control held back says in its tooltip, or null when it is free. */
export const heldHintKey = (held: EditorHeld): string | null =>
  held === 'starting'
    ? 'editorStart.heldStarting'
    : held === 'noProject'
      ? 'editorStart.heldNoProject'
      : null
