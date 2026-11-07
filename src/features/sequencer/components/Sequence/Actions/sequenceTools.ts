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
  /** The actors picked in the level, last one the anchor. */
  selection: readonly string[]
  /** Whether the open scene is the one the sequence animates (or it animates none yet). */
  inScene: boolean
  /** Whether the curve editor stands in the band's place, and on which scale. */
  curves: boolean
  normalized: boolean
  /** Auto Key: an edit of a bound actor keys it at the head. */
  autoKey: boolean
}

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
  inScene,
  curves,
  normalized,
  autoKey,
}: SequenceToolsInput): ToolbarItem[] {
  const bound = new Set(sequence.bindings.map(binding => binding.actorId))
  const none = selection.length === 0 || !inScene
  const tools: ToolbarItem[] = [
    {
      id: 'bind',
      labelKey: 'sequencer.bind',
      descriptionKey: 'sequencer.bindHint',
      icon: mdiPlaylistPlus,
      acts: true,
      disabled: none || selection.every(id => bound.has(id)),
    },
    {
      id: 'key',
      labelKey: 'sequencer.addKey',
      descriptionKey: 'sequencer.addKeyHint',
      icon: mdiRhombus,
      shortcut: 'S',
      acts: true,
      disabled: none,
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
