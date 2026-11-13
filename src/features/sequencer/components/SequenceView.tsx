import { mdiAspectRatio, mdiCropFree } from '@mdi/js'
import type { IDockviewPanelProps } from 'dockview-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { ToggleMenu } from '@/components/ToggleMenu/ToggleMenu'
import { ToolButton } from '@/components/ToolButton'
import { ValueGrid } from '@/components/ValueGrid/ValueGrid'
import { act } from '@/core/actions/registry'
import type { BorrowedViewport } from '@/engine/viewport'
import { fileTitleOf, useSequenceTabSeen, type DocumentParams } from '@/features/shell/documents'
import { SceneViewFrame } from '@/features/viewport/LevelDocument'
import { useBorrowedViewport } from '@/features/viewport/useViewport'
import { formatDecimal } from '@/helpers/format'
import { tipFor } from '@/helpers/tooltip'
import { widestOf } from '@/helpers/widest'
import { useSequencePreview } from '@/hooks/useSequencePreview'
import type { Sequence } from '@/model/sequence'
import { documentIn, SCENE_DOCUMENT, useLevelStore, type LevelState } from '@/stores/level'
import { LETTERBOX_ASPECTS, SAFE_FRAMES, useSequenceViewOptions } from '@/stores/sequenceView'
import { holdAutoKey } from '../autoKey'
import { setPlaying } from '../sequencePlayback'
import { useHeldSequence } from '../useHeldSequence'

/**
 * The name of the scene a sequence animates, as its tab names it; null for a sequence of no scene
 * or of another one.
 */
function sceneNameOf(state: LevelState, sequence: Sequence | null): string | null {
  const scene = documentIn(state, SCENE_DOCUMENT)
  if (!scene?.level || !scene.path || !sequence || sequence.levelId !== scene.level.id) return null
  return fileTitleOf(scene.path)
}

/**
 * A Level Sequence's tab: its own view of the open scene (`useBorrowedViewport`) — the scene's
 * actors as the scene's own tab edits them, live in both, and the sequence's stand-ins, which this
 * view alone draws —, the frame under the head previewed there, and how it is looked through: the
 * camera cuts when locked, a letterbox, safe frames. Its tracks are worked in the Sequencer below
 * (`SequencerPanel`). Named after the sequence and the scene it animates: « Intro — Main ».
 */
export function SequenceView({ params, api }: IDockviewPanelProps<DocumentParams>) {
  const { t } = useTranslation()
  const { path } = params
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const seen = useSequenceTabSeen()
  const { viewport, status, marquee } = useBorrowedViewport(canvas, api.id, seen)
  const sequence = useHeldSequence(path, true).value
  const scene = useLevelStore(state => sceneNameOf(state, sequence))
  const title = scene
    ? t('sequencer.tabTitle', { sequence: fileTitleOf(path), scene })
    : fileTitleOf(path)

  useEffect(() => {
    if (api.title !== title) api.setTitle(title)
  }, [api, title])
  // Auto Key listens while the tab is on screen (`autoKey.ts`): hidden, an edit in the scene's own
  // tab would key a sequence no one sees.
  useEffect(() => (seen ? holdAutoKey() : undefined), [seen])
  // Hidden, it stops: it would go on sounding with no Stop in reach.
  useEffect(() => {
    if (!seen) setPlaying(path, false)
  }, [seen, path])

  return (
    <SceneViewFrame
      canvas={canvas}
      viewport={viewport}
      status={status}
      marquee={marquee}
      bar={<SequenceViewBar />}
      kind="levelSequence"
      under={<SequenceFrames />}
    >
      {viewport && seen && <SequencePreview viewport={viewport} path={path} sequence={sequence} />}
    </SceneViewFrame>
  )
}

/**
 * The sequence previewed in its tab's view, while the tab is on screen: hidden, what it wrote goes
 * back to the scene's values, as the scene's own tab then shows them. A component of its own: the
 * preview follows the whole level and the head, and the tab around it would otherwise render again
 * on every frame of play and every gizmo step.
 */
function SequencePreview({
  viewport,
  path,
  sequence,
}: {
  viewport: BorrowedViewport
  path: string
  sequence: Sequence | null
}) {
  useSequencePreview(viewport, path, sequence)
  return null
}

/** The letterbox's shape as a cinema writes it, width to a height of one: « 2.39:1 ». */
function useAspectName(): (aspect: number) => string {
  const { t, i18n } = useTranslation()
  return aspect =>
    t('sequencer.view.aspectValue', {
      value: formatDecimal(aspect, i18n.language, { digits: 2, least: 2 }),
    })
}

/** How the view's picture is framed: the letterbox and its shape, the safe frames. */
const useFraming = () =>
  useSequenceViewOptions(
    useShallow(options => ({
      letterbox: options.letterbox,
      aspect: options.aspect,
      safeFrames: options.safeFrames,
    })),
  )

/**
 * What the snap bar sets for a sequence's view alone: the letterbox and its shape, the safe
 * frames. The camera cuts are locked from their track (`SequenceHeadersCuts`).
 */
function SequenceViewBar() {
  const { t } = useTranslation()
  const aspectName = useAspectName()
  const { letterbox, aspect, safeFrames } = useFraming()
  return (
    <>
      <ToggleMenu
        icon={mdiAspectRatio}
        scId="sequenceView.letterbox"
        label={t('sequencer.view.letterbox')}
        description={t('sequencer.view.letterboxHint')}
        tooltip={tipFor('horizontal')}
        pressed={letterbox}
        onToggle={() => act('levelSequence.letterbox', { on: !letterbox }, 'ui')}
        value={aspectName(aspect)}
        widest={widestOf(LETTERBOX_ASPECTS.map(aspectName))}
        valueName={t('sequencer.view.aspect')}
        rowCount={LETTERBOX_ASPECTS.length}
        rows={close => (
          <ValueGrid
            options={LETTERBOX_ASPECTS.map(one => ({ value: one, label: aspectName(one) }))}
            chosen={aspect}
            label={t('sequencer.view.aspect')}
            scId="sequenceView.aspect"
            // Turns it on too: reaching for a shape IS asking for the letterbox, as the snap bar
            // arms a snap whose step is picked.
            onChoose={one => {
              act('levelSequence.letterbox', { on: true, aspect: one }, 'ui')
              close()
            }}
          />
        )}
      />
      <ToolButton
        icon={mdiCropFree}
        label={t('sequencer.view.safeFrames')}
        description={t('sequencer.view.safeFramesHint')}
        tooltip={tipFor('horizontal')}
        active={safeFrames}
        onClick={() => act('levelSequence.safeFrames', { on: !safeFrames }, 'ui')}
      />
    </>
  )
}

/** Each safe frame's margin on every side, as a share of the picture. */
const MARGIN = {
  action: `${((1 - SAFE_FRAMES.action) / 2) * 100}%`,
  title: `${((1 - SAFE_FRAMES.title) / 2) * 100}%`,
}

/**
 * The letterbox and the safe frames, over the view and under its bars, passing every pointer
 * through. The picture is the shape the letterbox asks, the largest the view holds, centred; the
 * bars round it are its shadow, the view's box cutting it off. In the DOM, as the marquee: a
 * guide the engine drew would answer to the camera, and stand in the scene.
 */
function SequenceFrames() {
  const { letterbox, aspect, safeFrames } = useFraming()
  if (!letterbox && !safeFrames) return null
  return (
    <div
      aria-hidden
      className="[container-type:size] pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
    >
      <div
        className={letterbox ? 'relative shadow-[0_0_0_100vmax_black]' : 'relative size-full'}
        style={
          letterbox ? { aspectRatio: aspect, width: `min(100cqw, ${aspect * 100}cqh)` } : undefined
        }
      >
        {safeFrames && (
          <>
            <div className="absolute border border-white/60" style={{ inset: MARGIN.action }} />
            <div
              className="absolute border border-dashed border-white/60"
              style={{ inset: MARGIN.title }}
            />
          </>
        )}
      </div>
    </div>
  )
}
