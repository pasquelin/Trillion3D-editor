import { mdiCubeOutline, mdiFileOutline } from '@mdi/js'
import type { TFunction } from 'i18next'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { TooltipHost } from '@/components/TooltipHost'
import { act } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { useKnownProjects } from '@/project/useKnownProjects'
import { useProjectStore } from '@/stores/project'
import { EditorAbout } from './EditorAbout'
import { useEditorHeld } from './editorHeld'
import { START_STEPS, useEditorStart, type StartWait } from './editorStart'
import { NoProject } from './NoProject'
import { START_LOOK } from './startPage'

/**
 * The step of the editor's loading under way, in the editor's words — the engine's own steps
 * (`editorStart.steps`), whichever part they load, the engine or the scene: the screen names the
 * editor, never the part. Before the engine names one, the part's own: the project reopening, the
 * engine preparing, the view opening.
 */
function startStep(t: TFunction, { on, step }: StartWait): string {
  if (on === 'project') return t('editorStart.project')
  if (step !== null && START_STEPS.has(step)) return t(`editorStart.steps.${step}`)
  return on === 'engine' ? t('editorStart.engine') : t('editorStart.steps.opening')
}

/** How long the centre takes to fade out over the editor once it is free (its `duration-300`). */
const FADE_MS = 300

/** How far the engine's or the scene's step has gone, where the engine counts it. */
const ratioOf = (wait: StartWait | null): number | undefined =>
  wait && wait.completed !== null && wait.total ? wait.completed / wait.total : undefined

/**
 * The editor's centre while it holds its work back (`editorHeld`), over the documents and in their
 * place: the page the window was served with (`START_LOOK`), in the editor's frame, its panels
 * closed and its controls greyed — so the one gives way to the other with nothing moved. What the
 * editor is, a tip turning every few seconds (`StartScreenTips`), and in the loading's place:
 *
 * - loading, that the editor loads, with under it the step under way (`startStep`), in the panels'
 *   own empty state, and once it has stood a while, the way to show the editor at once
 *   (`editor.showNow`);
 * - loaded with no project, the two ways to one (`NoProject`), the projects this browser knows
 *   taking the tips' place, if there are any; shown at once while the last project still
 *   reopens, the same, saying it will show once read.
 *
 * Free — a project open, or the editor shown at once —, it fades out over the editor, its last
 * words kept, and is gone; it comes back when the project closes. The focus is left where it is.
 */
export function EditorStartScreen() {
  const { t } = useTranslation()
  const held = useEditorHeld()
  // What is shown, not the wait itself: a loading tick that changes neither draws nothing again.
  const step = useEditorStart(state => state.waiting && startStep(t, state.waiting))
  const progress = useEditorStart(state => ratioOf(state.waiting))
  const wayOut = useEditorStart(state => state.wayOut)
  const known = useKnownProjects().projects
  // Shown at once while the last project still reopens (`shownEarly`): said beside the two ways.
  const reopening = useProjectStore(state => !state.known)
  // Its last words, shown while it fades out: the step is gone the moment the wait ends.
  const said = useRef(step)
  const measured = useRef(progress)
  const was = useRef(held)
  if (step) {
    said.current = step
    measured.current = progress
  }
  if (held) was.current = held
  const [faded, setFaded] = useState(false)
  useEffect(() => {
    if (held) return setFaded(false)
    const gone = setTimeout(() => setFaded(true), FADE_MS)
    return () => clearTimeout(gone)
  }, [held])
  const shows = held ?? was.current
  if ((!held && faded) || !shows) return null
  return (
    // Leaving, it fades out over the editor, already within reach through it.
    <div
      className={cn(
        START_LOOK.cover,
        'motion-safe:transition-opacity motion-safe:duration-300',
        !held && 'opacity-0',
      )}
      inert={!held}
      // The frame's least size waits while it covers the centre (`editor.css`); fading, the panels
      // are back under it, and docks laid out at a phone's width would be saved at it.
      data-start-cover={held ? '' : undefined}
    >
      <EditorAbout projects={shows === 'noProject' && (known?.length ?? 0) > 0}>
        {/* The loading and the ways to a project trade places in a fade, in one place of one size:
            nothing round it moves. */}
        {said.current && (
          <div
            className={cn(START_LOOK.layer, START_LOOK.fade, shows === 'noProject' && 'opacity-0')}
            inert={shows === 'noProject'}
          >
            <EmptyState
              icon={mdiCubeOutline}
              message={t('editorStart.title')}
              step={said.current}
              progress={measured.current}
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
        )}
        {shows === 'noProject' && (
          <div className={cn(START_LOOK.layer, START_LOOK.fade, START_LOOK.fadeIn)}>
            <NoProject
              icon={mdiFileOutline}
              message={t(reopening ? 'editorStart.reopening' : 'documents.noProjectBody')}
              offers
              whileReopening={reopening}
            />
          </div>
        )}
      </EditorAbout>
    </div>
  )
}

/**
 * The editor (`children`), and its one tooltip host after it, on the layer over it: the centre's
 * way out explains itself as every control does, a greyed one saying why.
 */
export function WithStartScreen({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <TooltipHost />
    </>
  )
}
