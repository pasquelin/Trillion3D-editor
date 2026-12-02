import { mdiCubeOutline } from '@mdi/js'
import type { TFunction } from 'i18next'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { TooltipHost } from '@/components/TooltipHost'
import { act } from '@/core/actions/registry'
import { START_STEPS, useEditorStart, type StartWait } from './editorStart'

/** What the start waits for, in the editor's words: the scene's step as the engine names it. */
function startWords(t: TFunction, wait: StartWait): string {
  if (wait.on === 'engine') return t('editorStart.engine')
  if (wait.on === 'project') return t('editorStart.project')
  if (wait.step && START_STEPS.has(wait.step))
    return t('editorStart.sceneStep', { step: t(`editorStart.steps.${wait.step}`) })
  return t('editorStart.scene')
}

/** How far the scene's step has gone, where the engine counts it. */
const ratioOf = (wait: StartWait | null): number | undefined =>
  wait && wait.completed !== null && wait.total ? wait.completed / wait.total : undefined

/**
 * The editor's start screen, over the whole window from its first frame until everything it
 * starts with is ready (`followEditorStart`): the editor lays itself out under it, its view at its
 * real size, so nothing moves as it leaves. It says what it waits for — the project, the engine,
 * the scene and its step — with the panels' own empty state, offers to show the editor at once
 * once it has stood a while (`editor.showNow`), and never comes back. The focus is left where it
 * is as it goes.
 */
export function EditorStartScreen() {
  const { t } = useTranslation()
  // What is shown, not the wait itself: a loading tick that changes neither draws nothing again.
  const words = useEditorStart(state => state.waiting && startWords(t, state.waiting))
  const progress = useEditorStart(state => ratioOf(state.waiting))
  const wayOut = useEditorStart(state => state.wayOut)
  if (!words) return null
  return (
    // Above the modals (`z-40`); on the layer of the toasts and the tooltips (`z-50`), over the
    // editor's own and under the tooltip host that follows it (`WithStartScreen`), which explains
    // its way out; under the menus (`z-70`), which only a gesture on the editor opens — and the
    // editor under it is inert (`UnderStartScreen`), so nothing else draws over it.
    <div className="bg-panel fixed inset-0 z-50">
      <EmptyState
        icon={mdiCubeOutline}
        message={words}
        progress={progress}
        live
        action={
          wayOut
            ? {
                label: t('editorStart.showEditor'),
                hint: t('editorStart.showEditorHint'),
                onClick: () => act('editor.showNow'),
              }
            : undefined
        }
      />
    </div>
  )
}

/**
 * The editor under the start screen, out of reach while it stands (`inert`): neither the pointer,
 * the focus nor a reader of the page reaches what is not seen. No box of its own (`contents`): the
 * editor lays itself out as without it.
 */
export function UnderStartScreen({ children }: { children: ReactNode }) {
  const starting = useEditorStart(state => state.waiting !== null)
  return (
    <div className="contents" inert={starting}>
      {children}
    </div>
  )
}

/**
 * The editor (`children`) under its start screen, and the editor's one tooltip host over both:
 * after the screen, on its layer, out of what it holds inert — the screen's way out explains
 * itself as every control does, and the editor's own controls theirs once it has gone.
 */
export function WithStartScreen({ children }: { children: ReactNode }) {
  return (
    <>
      <UnderStartScreen>{children}</UnderStartScreen>
      <EditorStartScreen />
      <TooltipHost />
    </>
  )
}
