import {
  mdiArrowExpandHorizontal,
  mdiChartBellCurveCumulative,
  mdiPlaylistPlus,
  mdiArrowCollapseVertical,
  mdiRecordCircleOutline,
  mdiRhombus,
} from '@mdi/js'
import type { ToolbarItem } from '@/components/Toolbar/tools'
import { act } from '@/core/actions/registry'
import { fitToWidth } from '@/engines/timeline/viewport'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import type { Sequence } from '@/model/sequence'
import { patchSequencerView, sequencerViewOf } from '@/stores/sequencer'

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
  /** Whether the curve editor stands in the band's place, and on which scale. */
  curves: boolean
  normalized: boolean
  /** Auto Key: an edit of a bound actor keys it at the head. */
  autoKey: boolean
}

/**
 * What S needs first with nothing to key: an actor selected in the scene its tab shows, or, on its
 * own stage, which shows none, one of the sequence's own picked.
 */
export const keyTargetNeed = (sceneShown: boolean): string =>
  sceneShown ? 'sequencer.needs.keyTarget' : 'sequencer.needs.keyTargetStage'

/** Their host is a panel's title bar: its gauge, and its tips hang below it (ADS's `onHeader`). */
const onHeader = (tool: ToolbarItem): ToolbarItem => ({
  ...tool,
  variant: 'header',
  tip: TIP_BOTTOM,
})

/**
 * The Sequencer bar's registry — ADS's `animationTools`: add the selected actors, key them, key
 * what the hand changes (Auto Key), the curve editor and its scale, and bring the whole range
 * back into view.
 */
export function sequenceTools({
  sequence,
  selection,
  sceneShown,
  spawnPicked,
  curves,
  normalized,
  autoKey,
}: SequenceToolsInput): ToolbarItem[] {
  const bound = new Set(sequence.bindings.map(binding => binding.actorId))
  const none = selection.length === 0
  const tools: ToolbarItem[] = [
    {
      id: 'bind',
      labelKey: 'sequencer.bind',
      // On its own stage, what shows a scene whose actors it binds (`levelSequence.bind` refuses it).
      descriptionKey: sceneShown ? 'sequencer.bindHint' : 'sequencer.needs.shownScene',
      icon: mdiPlaylistPlus,
      acts: true,
      disabled: !sceneShown || none || selection.every(id => bound.has(id)),
    },
    {
      id: 'key',
      labelKey: 'sequencer.addKey',
      // What it keys (`levelSequence.addKey`): the actors selected, else the sequence's own picked.
      descriptionKey: none && !spawnPicked ? keyTargetNeed(sceneShown) : 'sequencer.addKeyHint',
      icon: mdiRhombus,
      shortcut: 'S',
      acts: true,
      disabled: none && !spawnPicked,
    },
    {
      id: 'autoKey',
      labelKey: 'sequencer.autoKey',
      descriptionKey: 'sequencer.autoKeyHint',
      icon: mdiRecordCircleOutline,
      pressed: autoKey,
    },
    {
      id: 'curves',
      labelKey: 'sequencer.curves',
      descriptionKey: 'sequencer.curvesHint',
      icon: mdiChartBellCurveCumulative,
      pressed: curves,
    },
    {
      id: 'normalized',
      labelKey: 'sequencer.normalized',
      descriptionKey: 'sequencer.normalizedHint',
      icon: mdiArrowCollapseVertical,
      pressed: normalized,
      // A scale for curves: nothing to set while the band is shown.
      unavailable: !curves,
    },
    {
      id: 'fit',
      labelKey: 'sequencer.fit',
      descriptionKey: 'sequencer.fitHint',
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
  if (id === 'normalized')
    return act('levelSequence.showCurves', { path, normalized: !sequencerViewOf(path).normalized })
  if (id === 'fit') patchSequencerView(path, { viewport: fitToWidth(sequence.end, width) })
}
