import { mdiFormatVerticalAlignBottom } from '@mdi/js'
import { Fragment, useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { GreyedGroup } from '@/components/GreyedGroup'
import { Separator } from '@/components/Separator'
import { PANE_TOOLBAR_ASIDE } from '@/components/styles'
import { ToggleMenu } from '@/components/ToggleMenu/ToggleMenu'
import { besideColumn } from '@/components/Toolbar/paneColumn'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import { act } from '@/core/actions/registry'
import { useProjectModules } from '@/engine/openProjectModules'
import { cn } from '@/helpers/cn'
import { HINT_BOTTOM, tipFor } from '@/helpers/tooltip'
import { widestOf } from '@/helpers/widest'
import { useSettings } from '@/stores/appearance'
import { useEditorStore } from '@/stores/editor'
import { editsModel, useLevelStore } from '@/stores/level'
import { snapArmed, type SnapKind } from '../snapping'
import { SNAP_STEP_CONTROLS, useSnapReading } from './snapControls'
import { snapBarWaits, viewIsFlat } from './snapBarWaits'
import { modesOf, useEditedKind } from '../documentModes'
import type { DocumentKind } from '@/features/shell/documents'
import { ViewportModeControl } from './ViewportModeControl'
import { ViewportSnapPlay } from './ViewportSnapPlay'
import { ViewportSnapStepMenu } from './ViewportSnapStepMenu'
import { ViewportSnapSurfaceMenu } from './ViewportSnapSurfaceMenu'
import { ViewportLensControl } from './ViewportLensControl'
import { ViewportSpeedControl } from './ViewportSpeedControl'

const setSnap = (kind: SnapKind, on: boolean) =>
  act('viewport.setTool', { snaps: { [kind]: on } }, 'ui')

type ViewportSnapBarProps = {
  /**
   * Where the column ends, when it is wider than one column — wrapped on a short viewport. The
   * bar then starts past it rather than over its second column. Absent, the studio's own token.
   */
  after?: number
  /**
   * While a game runs over the viewport: the bar is then the one thing drawn above it, so Stop
   * stays where Play was — the studio keeps it in sight because its game plays in a window of its
   * own, which a page has not.
   */
  overGame?: boolean
  /** What this view alone sets — a sequence's view its letterbox and safe frames —, before Play. */
  extra?: ReactNode
  /** The kind of the tab the view is drawn in, whose modes it offers; absent, the edited one's. */
  kind?: DocumentKind
}

/**
 * What one changes WHILE manipulating: how fast the camera moves, and what a drag lands on — and,
 * behind its own rule, the game's transport (AI Desktop Studio's `SceneSnapBar`). The editor adds
 * the editor mode dropdown in front, which the studio has no equivalent of.
 */
export function ViewportSnapBar({ after, overGame, extra, kind: tab }: ViewportSnapBarProps) {
  const { t } = useTranslation()
  const model = useLevelStore(editsModel)
  const edited = useEditedKind()
  const kind = tab ?? edited
  const modules = useProjectModules()
  const snap = useEditorStore(
    useShallow(state => ({
      snapping: state.snapping,
      snaps: state.snaps,
      snapSteps: state.snapSteps,
    })),
  )

  const waits = useEditorStore(
    useShallow(state =>
      snapBarWaits({
        playing: state.play === 'playing',
        mode: state.mode,
        gizmoMode: state.gizmoMode,
        flat: viewIsFlat(state),
      }),
    ),
  )

  // The key a control waits on, said once here and not by each group.
  const said = (key: string | null) => (key === null ? null : t(key))
  const surfaceAlign = useSettings(state => state.settings.three.snapSurfaceAlign)
  const reading = useSnapReading()
  // Held across renders: the step widths format every step of every kind, and a dragged speed
  // slider re-renders this bar at pointer rate.
  const stepped = useMemo(
    () =>
      SNAP_STEP_CONTROLS.map(control => ({
        control,
        widest: widestOf(
          [...control.steps, ...(control.divisions ?? [])].map(step =>
            reading(control.reads, step),
          ),
        ),
      })),
    [reading],
  )

  return (
    // The studio's own bar, laid horizontally. Every control is two zones, so none of them is a
    // `ToolbarItem`: they all go through `extras`, which is what it is for.
    <Toolbar
      orientation="horizontal"
      label={t('snapBar.title')}
      // On a viewport narrower than the bar, its controls wrap inside it rather than run past
      // the edge — the editor's one departure, as for the column (`PANE_TOOLBAR_ASIDE`).
      className={cn(PANE_TOOLBAR_ASIDE, overGame && 'z-40')}
      style={besideColumn(after)}
      extras={
        <>
          {/* The modes of the tab in front: a tab with one (an avatar's) has nothing to choose. */}
          {modesOf(kind, modules).length > 1 && (
            <>
              <GreyedGroup
                reason={said(waits.bar)}
                hint={HINT_BOTTOM}
                className="flex items-center"
              >
                <ViewportModeControl />
              </GreyedGroup>

              <Separator />
            </>
          )}

          <GreyedGroup reason={said(waits.speed)} hint={HINT_BOTTOM} className="flex items-center">
            <ViewportSpeedControl />
          </GreyedGroup>

          <GreyedGroup reason={said(waits.bar)} hint={HINT_BOTTOM} className="flex items-center">
            <ViewportLensControl />
          </GreyedGroup>

          <Separator />

          <GreyedGroup
            reason={said(waits.surface)}
            hint={HINT_BOTTOM}
            className="flex items-center"
          >
            <ToggleMenu
              icon={mdiFormatVerticalAlignBottom}
              scId="snapBar.surface"
              label={t('snapBar.surface')}
              description={t('snapBar.surfaceHint')}
              tooltip={tipFor('horizontal')}
              pressed={snapArmed(snap, 'surface')}
              onToggle={() => setSnap('surface', !snapArmed(snap, 'surface'))}
              value={t(surfaceAlign ? 'snapBar.surfaceAligned' : 'snapBar.surfaceFlat')}
              widest={widestOf([t('snapBar.surfaceAligned'), t('snapBar.surfaceFlat')])}
              valueName={t('snapBar.surfaceSettings')}
              rowCount={2}
              rows={() => <ViewportSnapSurfaceMenu armed={snapArmed(snap, 'surface')} />}
            />
          </GreyedGroup>

          {stepped.map(({ control, widest }) => (
            <Fragment key={control.kind}>
              <Separator />
              <GreyedGroup
                reason={said(waits.step)}
                hint={HINT_BOTTOM}
                className="flex items-center"
              >
                <ToggleMenu
                  icon={control.icon}
                  scId={`snapBar.${control.kind}`}
                  label={t(control.labelKey)}
                  description={t(control.descriptionKey)}
                  tooltip={tipFor('horizontal')}
                  pressed={snapArmed(snap, control.kind)}
                  onToggle={() => setSnap(control.kind, !snapArmed(snap, control.kind))}
                  value={reading(control.reads, snap.snapSteps[control.kind])}
                  widest={widest}
                  valueName={t(control.stepsKey)}
                  rowCount={control.steps.length}
                  rows={close => (
                    <ViewportSnapStepMenu
                      control={control}
                      value={snap.snapSteps[control.kind]}
                      // Arms it too: reaching for a step IS asking for that snap, as the studio does.
                      onChoose={step => {
                        act(
                          'viewport.setTool',
                          { snaps: { [control.kind]: true }, snapSteps: { [control.kind]: step } },
                          'ui',
                        )
                        close()
                      }}
                    />
                  )}
                />
              </GreyedGroup>
            </Fragment>
          ))}

          {extra && (
            <>
              <Separator />
              {extra}
            </>
          )}

          {/* Last, behind its own rule: starting a game is not one of the things one changes
              WHILE manipulating, and it is the only control of this bar that leaves the editor.
              A game is played in the scene: a model has none. */}
          {!model && (
            <>
              <Separator />
              <ViewportSnapPlay />
            </>
          )}
        </>
      }
    />
  )
}
