import {
  mdiArrowCollapseDown,
  mdiEraser,
  mdiFormatColorFill,
  mdiLasso,
  mdiMapMarkerPlus,
  mdiReload,
  mdiSelectAll,
  mdiSelectOff,
  mdiSelectSearch,
  mdiSprout,
  mdiTrashCanOutline,
} from '@mdi/js'
import type { ToolbarItem } from '@/components/Toolbar/tools'
import { FoliageTool } from '@/features/foliage/foliageStore'

/**
 * The tool column in Foliage mode: the foliage palette of tools, in its order — the selection
 * tools, the painting tools, then what acts on the selection. A tool that arms is
 * `foliage.setTool { tool }`; one that acts runs its action at once. The column's own Select picks
 * foliage: a click picks an instance.
 */

/** A column button that arms a foliage tool: its id is the tool. */
export type FoliageColumnTool = ToolbarItem & { id: FoliageTool }

/** A column button that acts on the selection or on every instance. */
export type FoliageAct =
  'foliageAll' | 'foliageNone' | 'foliageInvalid' | 'foliageRemove' | 'foliageSnap'

export const FOLIAGE_SELECT_TOOLS: readonly (ToolbarItem & { id: FoliageTool | FoliageAct })[] = [
  {
    id: 'lasso',
    labelKey: 'foliage.tools.lasso',
    descriptionKey: 'foliage.tools.lassoHint',
    icon: mdiLasso,
    separatorBefore: true,
  },
  {
    id: 'foliageAll',
    labelKey: 'foliage.tools.all',
    descriptionKey: 'foliage.tools.allHint',
    icon: mdiSelectAll,
    acts: true,
  },
  {
    id: 'foliageInvalid',
    labelKey: 'foliage.tools.invalid',
    descriptionKey: 'foliage.tools.invalidHint',
    icon: mdiSelectSearch,
    acts: true,
  },
  {
    id: 'foliageNone',
    labelKey: 'foliage.tools.none',
    descriptionKey: 'foliage.tools.noneHint',
    icon: mdiSelectOff,
    acts: true,
  },
]

export const FOLIAGE_PAINT_TOOLS: readonly FoliageColumnTool[] = [
  {
    id: 'paint',
    labelKey: 'foliage.tools.paint',
    descriptionKey: 'foliage.tools.paintHint',
    icon: mdiSprout,
    separatorBefore: true,
  },
  {
    id: 'reapply',
    labelKey: 'foliage.tools.reapply',
    descriptionKey: 'foliage.tools.reapplyHint',
    icon: mdiReload,
  },
  {
    id: 'single',
    labelKey: 'foliage.tools.single',
    descriptionKey: 'foliage.tools.singleHint',
    icon: mdiMapMarkerPlus,
  },
  {
    id: 'fill',
    labelKey: 'foliage.tools.fill',
    descriptionKey: 'foliage.tools.fillHint',
    icon: mdiFormatColorFill,
  },
  {
    id: 'erase',
    labelKey: 'foliage.tools.erase',
    descriptionKey: 'foliage.tools.eraseHint',
    icon: mdiEraser,
  },
]

export const FOLIAGE_SELECTION_ACTS: readonly (ToolbarItem & { id: FoliageAct })[] = [
  {
    id: 'foliageRemove',
    labelKey: 'foliage.tools.remove',
    descriptionKey: 'foliage.tools.removeHint',
    icon: mdiTrashCanOutline,
    acts: true,
    separatorBefore: true,
  },
  {
    id: 'foliageSnap',
    labelKey: 'foliage.tools.snap',
    descriptionKey: 'foliage.tools.snapHint',
    icon: mdiArrowCollapseDown,
    acts: true,
  },
]

/** The foliage tool a column id arms, or null for any other button. */
export function foliageToolOf(id: string): FoliageTool | null {
  const parsed = FoliageTool.safeParse(id)
  return parsed.success ? parsed.data : null
}

/** What each act runs: an action and its input. */
export const FOLIAGE_ACTS: Record<FoliageAct, { action: string; input: Record<string, unknown> }> =
  {
    foliageAll: { action: 'foliage.select', input: { mode: 'all' } },
    foliageNone: { action: 'foliage.select', input: { mode: 'none' } },
    foliageInvalid: { action: 'foliage.select', input: { mode: 'invalid' } },
    foliageRemove: { action: 'foliage.removeSelected', input: {} },
    foliageSnap: { action: 'foliage.transformSelected', input: { snapToGround: true } },
  }

export const isFoliageAct = (id: string): id is FoliageAct => id in FOLIAGE_ACTS

/**
 * What the level and the palette still lack for a tool, said in its tooltip; null when nothing.
 * `surfaces` counts the box and plane actors Fill also covers; absent, none.
 */
export type FoliageFacts = {
  types: number
  active: number
  terrains: number
  selected: number
  surfaces?: number
  /** The checked types a stroke can work with; absent, every checked one. */
  usable?: number
}

/** `foliageOps.ts`: a stroke passes over a locked or hidden type; one with no model draws nothing. */
const STROKES: ReadonlySet<string> = new Set(['paint', 'reapply', 'single', 'fill', 'erase'])

export function foliageToolNeed(
  id: string,
  facts: FoliageFacts,
): 'types' | 'active' | 'terrain' | 'usable' | null {
  if (facts.types === 0) return 'types'
  if (facts.active === 0 && id !== 'foliageNone') return 'active'
  if (facts.usable === 0 && STROKES.has(id)) return 'usable'
  if (id === 'fill' && facts.terrains === 0 && !facts.surfaces) return 'terrain'
  return null
}
