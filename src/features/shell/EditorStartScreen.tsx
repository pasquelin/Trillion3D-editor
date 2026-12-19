import { mdiCubeOutline } from '@mdi/js'
import type { TFunction } from 'i18next'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { TooltipHost } from '@/components/TooltipHost'
import { act } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { useProjectStore } from '@/stores/project'
import { AboutMore } from './EditorAbout'
import { START_STEPS, useEditorStart, type StartWait } from './editorStart'
import { START_LOOK } from './startPage'
import { StartScreenTips } from './StartScreenTips'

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

/** How long the screen takes to fade out over the editor once it is ready (its `duration-300`). */
const FADE_MS = 300

/** How far the engine's or the scene's step has gone, where the engine counts it. */
const ratioOf = (wait: StartWait | null): number | undefined =>
  wait && wait.completed !== null && wait.total ? wait.completed / wait.total : undefined

/**
 * The editor's start screen, over the whole window from its first frame until everything it
 * starts with is ready (`followEditorStart`): the editor lays itself out under it, its view at its
 * real size, so nothing moves as it leaves. It takes the place of the page served before it, in
 * its look (`START_LOOK`) and with its words: what the editor is, a tip of the editor turning
 * every few seconds (`StartScreenTips`), and that the editor loads, project or none, with under it the
 * step under way (`startStep`), in the panels' own empty state. It offers to show the editor at
 * once once it has stood a while (`editor.showNow`), and never comes back. The focus is left where
 * it is as it goes.
 */
export function EditorStartScreen() {
  const { t } = useTranslation()
  // What is shown, not the wait itself: a loading tick that changes neither draws nothing again.
  const step = useEditorStart(state => state.waiting && startStep(t, state.waiting))
  const progress = useEditorStart(state => ratioOf(state.waiting))
  const wayOut = useEditorStart(state => state.wayOut)
  // Its last words, shown while it fades out: the step is gone the moment the wait ends.
  const said = useRef(step)
  const measured = useRef(progress)
  if (step) {
    said.current = step
    measured.current = progress
  }
  const [faded, setFaded] = useState(false)
  useEffect(() => {
    if (step) return setFaded(false)
    const gone = setTimeout(() => setFaded(true), FADE_MS)
    return () => clearTimeout(gone)
  }, [step])
  if ((!step && faded) || !said.current) return null
  return (
    // Above the modals (`z-40`); on the layer of the toasts and the tooltips (`z-50`), over the
    // editor's own and under the tooltip host that follows it (`WithStartScreen`), which explains
    // its way out; under the menus (`z-70`), which only a gesture on the editor opens — and the
    // editor under it is inert (`UnderStartScreen`), so nothing else draws over it. Leaving, it
    // fades out over the editor, already within reach through it.
    <div
      className={cn(
        START_LOOK.screen,
        'motion-safe:transition-opacity motion-safe:duration-300',
        !step && 'opacity-0',
      )}
      inert={!step}
    >
      <div className={START_LOOK.layout}>
        <h1 className={START_LOOK.headline}>{t('editorAbout.title')}</h1>
        <StartScreenTips />
        <div className={START_LOOK.loading}>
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
        <p className={START_LOOK.what}>{t('editorAbout.what')}</p>
        <AboutMore />
      </div>
    </div>
  )
}

/**
 * The editor under the start screen, out of reach while it stands (`inert`): neither the pointer,
 * the focus nor a reader of the page reaches what is not seen. No box of its own (`contents`): the
 * editor lays itself out as without it.
 *
 * Mounted from the first frame, so its panels, documents and viewport ready themselves while the
 * last project reopens; but out of sight (`visibility: hidden`, inherited through the box-less
 * wrapper) until that reopening has settled (`known`). Its panels and menus follow that project —
 * a scene's columns, or the start screen's files alone — and a seen element that moves is a layout
 * shift the page is measured by (CLS 0.15 before), though the opaque screen covers it. Shown from
 * then on, not only once the screen leaves: what it paints is the page's largest content the
 * moment it is settled, not after the scene is drawn (LCP). Hidden, it keeps its boxes: every size
 * is measured true.
 */
export function UnderStartScreen({ children }: { children: ReactNode }) {
  const starting = useEditorStart(state => state.waiting !== null)
  const known = useProjectStore(state => state.known)
  return (
    <div
      className="contents"
      inert={starting}
      style={starting && !known ? { visibility: 'hidden' } : undefined}
    >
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
