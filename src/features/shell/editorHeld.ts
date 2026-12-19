import { useProjectStore } from '@/stores/project'
import { useEditorStart } from './editorStart'

/**
 * Why the editor holds its work back, or null when it is free: `starting` while it loads
 * (`useEditorStart`), every control greyed; `noProject` once the last project's reopening has
 * found none, only what makes sense with no project left on (open or create one, the settings,
 * the help). Held either way, its panels are closed and its centre is the start page
 * (`EditorStartScreen`): the one state gives way to the other with nothing moved.
 *
 * Before the start is followed — a test — and before the reopening has settled once the person
 * showed the editor at once, nothing is held: the editor as it is.
 */
export type EditorHeld = 'starting' | 'noProject' | null

type HeldFacts = { waiting: unknown; project: unknown; known: boolean }

/** `EditorHeld` from what it is read off. */
export const heldOf = ({ waiting, project, known }: HeldFacts): EditorHeld => {
  if (waiting !== null) return 'starting'
  return known && project === null ? 'noProject' : null
}

/** Why the editor holds its work back now. */
export const editorHeld = (): EditorHeld =>
  heldOf({
    waiting: useEditorStart.getState().waiting,
    project: useProjectStore.getState().project,
    known: useProjectStore.getState().known,
  })

/** `editorHeld`, followed. */
export function useEditorHeld(): EditorHeld {
  const waiting = useEditorStart(state => state.waiting !== null)
  const free = useProjectStore(state => !state.known || state.project !== null)
  if (waiting) return 'starting'
  return free ? null : 'noProject'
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
