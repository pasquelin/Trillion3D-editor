import { mdiAspectRatio, mdiCropFree } from '@mdi/js'
import type { IDockviewPanelProps } from 'dockview-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import { INLINE_LINK, VIEWPORT_READOUT } from '@/components/styles'
import { ToggleMenu } from '@/components/ToggleMenu/ToggleMenu'
import { ToolButton } from '@/components/ToolButton'
import { ValueGrid } from '@/components/ValueGrid/ValueGrid'
import { act } from '@/core/actions/registry'
import type { Viewport } from '@/engine/viewport'
import {
  fileTitleOf,
  openDocumentIds,
  useSequenceTabSeen,
  type DocumentParams,
} from '@/features/shell/documents'
import { sequenceSceneDrops, stageDrops } from '@/features/viewport/dropAsset'
import { SceneViewFrame } from '@/features/viewport/LevelDocument'
import { useBorrowedViewport, useStageViewport } from '@/features/viewport/useViewport'
import { cn } from '@/helpers/cn'
import { formatDecimal } from '@/helpers/format'
import { HINT_TOP, tipFor } from '@/helpers/tooltip'
import { widestOf } from '@/helpers/widest'
import { useSequencePreview } from '@/hooks/useSequencePreview'
import type { Level } from '@/model/level'
import type { Sequence } from '@/model/sequence'
import { documentIn, SCENE_DOCUMENT, useLevelStore, type LevelState } from '@/stores/level'
import { patchSequenceEditorView } from '@/stores/sequenceEditor'
import { LETTERBOX_ASPECTS, SAFE_FRAMES, useSequenceViewOptions } from '@/stores/sequenceView'
import { holdAutoKey } from '../autoKey'
import { usePickedSpawn } from '../pickedSpawn'
import { setPlaying } from '../sequencePlayback'
import { useHeldSequence } from '../useHeldSequence'
import { stageLevel, useTabLevelId, useWorkingScene } from '../workingScene'

/**
 * A Level Sequence's tab, a film's own view. Working with the scene that is open (its working
 * scene, `workingScene.ts`), it is a second view of that scene's world (`useBorrowedViewport`) —
 * the scene's actors as the scene's own tab edits them, live in both, and the sequence's
 * stand-ins, which this view alone draws —, named after both: « Intro — Main ». Working with no
 * scene, or with one that is not open, it is a stage of its own (`useStageViewport`): the sky,
 * lights and grid of a new empty scene and only what the sequence brings itself, named after the
 * sequence alone — and, for a scene not open, a line saying so with a way to open it. The frame
 * under the head is previewed in either, looked through as asked: the camera cuts when locked, a
 * letterbox, safe frames. Its tracks are worked in the Sequence editor below (`SequenceEditorPanel`).
 */
export function SequenceView({ params, api }: IDockviewPanelProps<DocumentParams>) {
  const { t } = useTranslation()
  const { path } = params
  const seen = useSequenceTabSeen()
  const sequence = useHeldSequence(path, true).value
  // What the panels and the level's commands go by too (`stageInFront`): one that cannot be read
  // shows a stage, its reason said in the Sequence editor.
  const levelId = useTabLevelId(path)
  const scene = useWorkingScene(levelId ?? null)
  // The scene open before it has a file, by its own name.
  const shown =
    scene.link === 'open' ? (scene.path ? fileTitleOf(scene.path) : scene.name) || null : null
  const title = shown
    ? t('sequenceEditor.tabTitle', { sequence: fileTitleOf(path), scene: shown })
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

  // Read first: a stage made for a sequence that turns out to work with the open scene would be a
  // world made for nothing.
  if (levelId === undefined) return null
  // Keyed: each draws into a canvas of its own, the one going with its world or its view.
  return scene.link === 'open' ? (
    <SequenceSceneView key="scene" tab={api.id} path={path} sequence={sequence} seen={seen} />
  ) : (
    <SequenceStageView
      key="stage"
      tab={api.id}
      path={path}
      sequence={sequence}
      seen={seen}
      note={
        scene.link === 'closed' && !scene.looking ? <ClosedSceneNote path={scene.path} /> : null
      }
    />
  )
}

type ViewProps = { tab: string; path: string; sequence: Sequence | null; seen: boolean }

/** The scene's selection, edited or behind a model's tab: written anew by every pick in it. */
const sceneSelection = (state: LevelState) => documentIn(state, SCENE_DOCUMENT)?.selection

/**
 * The open scene's world, seen from the sequence's tab through an eye of its own. An actor of the
 * scene picked, or a click on nothing — any pick in the scene — lets the sequence's own go
 * (`levelSequence.selectSpawn`), which lets the scene's selection go in turn: Details shows one
 * actor, the handles and S take it. Shown again — linked, its scene opened, a ⌘Z — over a scene
 * whose selection stood meanwhile, the one its own tab showed all along, the pick made on the
 * stage goes.
 */
function SequenceSceneView({ tab, path, sequence, seen }: ViewProps) {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const { viewport, status, marquee } = useBorrowedViewport(canvas, tab, seen)
  useEffect(() => {
    if ((sceneSelection(useLevelStore.getState())?.length ?? 0) > 0)
      patchSequenceEditorView(path, { spawnPicked: null })
    return useLevelStore.subscribe((now, before) => {
      if (sceneSelection(now) !== sceneSelection(before))
        patchSequenceEditorView(path, { spawnPicked: null })
    })
  }, [path])
  return (
    <SceneViewFrame
      canvas={canvas}
      viewport={viewport}
      status={status}
      marquee={marquee}
      bar={<SequenceViewBar />}
      kind="levelSequence"
      drops={sequenceSceneDrops(path)}
      under={<SequenceFrames />}
    >
      {viewport && seen && (
        <SequencePreview viewport={viewport} path={path} sequence={sequence} stage={null} />
      )}
    </SceneViewFrame>
  )
}

/**
 * The sequence's own stage: a world of its own, released with the tab. What is dropped on it is the
 * sequence's own, an actor it brings itself or a dress of one (`stageDrops`): it shows no scene to
 * land in.
 */
function SequenceStageView({ tab, path, sequence, seen, note }: ViewProps & { note: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const level = stageLevel()
  const { viewport, status, marquee } = useStageViewport(canvas, tab, seen, level)
  return (
    <SceneViewFrame
      canvas={canvas}
      viewport={viewport}
      status={status}
      marquee={marquee}
      bar={<SequenceViewBar />}
      kind="levelSequence"
      drops={stageDrops(path, () => openDocumentIds().includes(tab))}
      under={
        <>
          <SequenceFrames />
          {note}
        </>
      }
    >
      {viewport && seen && (
        <SequencePreview viewport={viewport} path={path} sequence={sequence} stage={level} />
      )}
    </SceneViewFrame>
  )
}

/**
 * The line a stage says for a sequence whose working scene is not open: which, and the way to open
 * it — its tab then shows the scene's world. A scene no file holds any more is said gone. In the
 * start corner, where a canvas says what its picture is (`CanvasReadout`): the bottom centre is the
 * walk's keys' (`ViewportNavigationHint`), the end corner the axes'.
 */
function ClosedSceneNote({ path }: { path: string | null }) {
  const { t } = useTranslation()
  const scene = path ? fileTitleOf(path) : null
  return (
    <div className={cn(VIEWPORT_READOUT, 'start-2 bottom-2 flex items-center gap-2')}>
      <span>
        {scene ? t('sequenceEditor.stage.closed', { scene }) : t('sequenceEditor.stage.gone')}
      </span>
      {path && scene && (
        <button
          type="button"
          data-sc="sequenceView.openScene"
          className={cn(INLINE_LINK, 'pointer-events-auto')}
          {...HINT_TOP(t('sequenceEditor.stage.openHint', { scene }))}
          onClick={() => act('level.open', { path }, 'ui')}
        >
          {t('sequenceEditor.stage.open', { scene })}
        </button>
      )}
    </div>
  )
}

/**
 * The sequence previewed in its tab's view, while the tab is on screen: hidden, what it wrote goes
 * back to the scene's values, as the scene's own tab then shows them. On the open scene's world,
 * or on a `stage` and what it draws. The actor of its own picked is outlined there and held by the
 * handles (`setSpawnPicked`). A component of its own: the preview follows the whole level and the
 * head, and the tab around it would otherwise render again on every frame of play and every gizmo
 * step.
 */
function SequencePreview({
  viewport,
  path,
  sequence,
  stage,
}: {
  viewport: Viewport
  path: string
  sequence: Sequence | null
  stage: Level | null
}) {
  useSequencePreview(viewport, path, sequence, stage)
  const picked = usePickedSpawn(path)?.id ?? null
  useEffect(() => {
    viewport.setSpawnPicked(picked)
    return () => viewport.setSpawnPicked(null)
  }, [viewport, picked])
  return null
}

/** The letterbox's shape as a cinema writes it, width to a height of one: « 2.39:1 ». */
function useAspectName(): (aspect: number) => string {
  const { t, i18n } = useTranslation()
  return aspect =>
    t('sequenceEditor.view.aspectValue', {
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
        label={t('sequenceEditor.view.letterbox')}
        description={t('sequenceEditor.view.letterboxHint')}
        tooltip={tipFor('horizontal')}
        pressed={letterbox}
        onToggle={() => act('levelSequence.letterbox', { on: !letterbox }, 'ui')}
        value={aspectName(aspect)}
        widest={widestOf(LETTERBOX_ASPECTS.map(aspectName))}
        valueName={t('sequenceEditor.view.aspect')}
        rowCount={LETTERBOX_ASPECTS.length}
        rows={close => (
          <ValueGrid
            options={LETTERBOX_ASPECTS.map(one => ({ value: one, label: aspectName(one) }))}
            chosen={aspect}
            label={t('sequenceEditor.view.aspect')}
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
        label={t('sequenceEditor.view.safeFrames')}
        description={t('sequenceEditor.view.safeFramesHint')}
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
