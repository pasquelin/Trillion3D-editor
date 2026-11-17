import {
  mdiArrowExpandHorizontal,
  mdiChartBellCurveCumulative,
  mdiChartMultiline,
  mdiPlaylistPlus,
  mdiArrowCollapseVertical,
  mdiRecordCircleOutline,
  mdiRhombus,
  mdiViewSequentialOutline,
} from '@mdi/js'
import type { ToolbarItem, ToolMode } from '@/components/Toolbar/tools'
import { act } from '@/core/actions/registry'
import { CURVE_VIEWS, type CurveView } from '@/engines/timeline/sequenceCurvePainter'
import { fitToWidth } from '@/engines/timeline/viewport'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import type { Sequence } from '@/model/sequence'
import { patchSequenceEditorView, sequenceEditorViewOf } from '@/stores/sequenceEditor'

export type SequenceToolsInput = {
  sequence: Sequence
  /** The actors picked in the scene its tab shows, last one the anchor. */
  selection: readonly string[]
  /**
   * Whether its tab shows a scene, whose selected actors the sequence binds and keys: none on its
   * own stage.
   */
  sceneShown: boolean
  /**
   * Whether an actor of the sequence's own is picked (`levelSequence.selectSpawn`): what it keys
   * while no actor of the scene is selected, and the one way to pick on its stage.
   */
  spawnPicked: boolean
  /** Whether the curve editor stands in the band's place, and how it lays the channels out. */
  curves: boolean
  curveView: CurveView
  /** Auto Key: an edit of a bound actor keys it at the head. */
  autoKey: boolean
}

/**
 * What S needs first with nothing to key: an actor selected in the scene its tab shows, or, on its
 * own stage, which shows none, one of the sequence's own picked.
 */
export const keyTargetNeed = (sceneShown: boolean): string =>
  sceneShown ? 'sequenceEditor.needs.keyTarget' : 'sequenceEditor.needs.keyTargetStage'

/** The curve editor's three views, the reference's: each its glyph, its name and what it shows. */
const CURVE_VIEW_MODES: Record<CurveView, ToolMode> = {
  absolute: {
    id: 'absolute',
    labelKey: 'sequenceEditor.absoluteView',
    descriptionKey: 'sequenceEditor.absoluteViewHint',
    icon: mdiChartMultiline,
  },
  stacked: {
    id: 'stacked',
    labelKey: 'sequenceEditor.stackedView',
    descriptionKey: 'sequenceEditor.stackedViewHint',
    icon: mdiViewSequentialOutline,
  },
  normalized: {
    id: 'normalized',
    labelKey: 'sequenceEditor.normalized',
    descriptionKey: 'sequenceEditor.normalizedHint',
    icon: mdiArrowCollapseVertical,
  },
}

/** The view after `view`, which a click on the button goes to, as the viewport's display cycles. */
const nextCurveView = (view: CurveView): CurveView =>
  CURVE_VIEWS[(CURVE_VIEWS.indexOf(view) + 1) % CURVE_VIEWS.length] ?? view

/** Their host is a panel's title bar: its gauge, and its tips hang below it (ADS's `onHeader`). */
const onHeader = (tool: ToolbarItem): ToolbarItem => ({
  ...tool,
  variant: 'header',
  tip: TIP_BOTTOM,
})

/**
 * The Sequence editor bar's registry — ADS's `animationTools`: add the selected actors, key them, key
 * what the hand changes (Auto Key), the curve editor and its view, and bring the whole range
 * back into view.
 */
export function sequenceTools({
  sequence,
  selection,
  sceneShown,
  spawnPicked,
  curves,
  curveView,
  autoKey,
}: SequenceToolsInput): ToolbarItem[] {
  const bound = new Set(sequence.bindings.map(binding => binding.actorId))
  const none = selection.length === 0
  // What it keys (`levelSequence.addKey`): the actors selected, else the sequence's own picked.
  const keyless = none && !spawnPicked
  const tools: ToolbarItem[] = [
    {
      id: 'bind',
      labelKey: 'sequenceEditor.bind',
      // On its own stage, what shows a scene whose actors it binds (`levelSequence.bind` refuses it).
      descriptionKey: sceneShown ? 'sequenceEditor.bindHint' : 'sequenceEditor.needs.shownScene',
      icon: mdiPlaylistPlus,
      acts: true,
      disabled: !sceneShown || none || selection.every(id => bound.has(id)),
    },
    {
      id: 'key',
      labelKey: 'sequenceEditor.addKey',
      descriptionKey: keyless ? keyTargetNeed(sceneShown) : 'sequenceEditor.addKeyHint',
      icon: mdiRhombus,
      shortcut: 'S',
      acts: true,
      disabled: keyless,
    },
    {
      id: 'autoKey',
      labelKey: 'sequenceEditor.autoKey',
      descriptionKey: 'sequenceEditor.autoKeyHint',
      icon: mdiRecordCircleOutline,
      pressed: autoKey,
    },
    {
      id: 'curves',
      labelKey: 'sequenceEditor.curves',
      descriptionKey: 'sequenceEditor.curvesHint',
      icon: mdiChartBellCurveCumulative,
      pressed: curves,
    },
    {
      // The button wears the view in use; its flyout chooses one, its click goes to the next.
      ...CURVE_VIEW_MODES[curveView],
      id: 'curveView',
      modes: CURVE_VIEWS.map(view => CURVE_VIEW_MODES[view]),
      activeMode: curveView,
      acts: true,
      // A layout of curves: nothing to set while the band is shown.
      unavailable: !curves,
    },
    {
      id: 'fit',
      labelKey: 'sequenceEditor.fit',
      descriptionKey: 'sequenceEditor.fitHint',
      icon: mdiArrowExpandHorizontal,
      acts: true,
    },
  ]
  return tools.map(onHeader)
}

/** What a click does: the action an agent would call, or the view brought back over the range. */
export function runSequenceTool(path: string, id: string, width: number, sequence: Sequence): void {
  if (id === 'bind') return act('levelSequence.bind', { path })
  if (id === 'key') return act('levelSequence.addKey', { path })
  if (id === 'autoKey') return act('levelSequence.autoKey', { path })
  if (id === 'curves') return act('levelSequence.showCurves', { path })
  if (id === 'curveView')
    return act('levelSequence.showCurves', {
      path,
      view: nextCurveView(sequenceEditorViewOf(path).curveView),
    })
  if (id === 'fit') patchSequenceEditorView(path, { viewport: fitToWidth(sequence.end, width) })
}

/** A row of a tool's flyout chosen: the curve editor's view, by the action an agent calls. */
export function runSequenceToolMode(path: string, toolId: string, modeId: string): void {
  const view = CURVE_VIEWS.find(one => one === modeId)
  if (toolId === 'curveView' && view) act('levelSequence.showCurves', { path, view })
}
