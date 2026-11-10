import { bindingOf, type BindingOverrides, type CommandId } from '@shared/domain/command'
import type { Signature } from '@shared/domain/shortcut'
import type { ToolbarItem } from '@/components/Toolbar/tools'
import type { SectionedTool } from '@/components/Toolbar/toolSections'
import type { GizmoSpace } from '@/engine/viewport'
import { ADD_TOOLS, addableItems, NAVIGATE_TOOL, placeMode, VIEWPORT_TOOLS } from './viewportTools'
import type { EditorMode } from '@/stores/editor'
import type { DisplayMode } from './displayModes'
import { LANDSCAPE_TOOLS, landscapeToolNeed, type LandscapeFacts } from './landscapeTools'
import {
  FOLIAGE_PAINT_TOOLS,
  FOLIAGE_SELECT_TOOLS,
  FOLIAGE_SELECTION_ACTS,
  foliageToolNeed,
  type FoliageFacts,
} from './foliageTools'

/**
 * The column's derivation, apart from React (AI Desktop Studio's `useSceneToolbarTools`): what a
 * suite can state without rendering anything.
 */

/** The small pieces of editor and level state the column's buttons display. */
export type ViewportToolFacts = {
  bindings: BindingOverrides
  /** How a key reads on this machine (`useShortcutLabel`). */
  label: (signature: Signature | null) => string
  nothingSelected: boolean
  editor: {
    gizmoSpace: GizmoSpace
    snapping: boolean
    displayMode: DisplayMode
    quad: boolean
    /** The main view draws through the flat eye (`viewIsFlat`). */
    flat: boolean
  }
  /** The view hides something over the level (`isolating`): an isolation or a hide by hand. */
  isolated: boolean
  /** The editor mode: in `landscape`, the landscape tools stand in for the transform ones. */
  mode: EditorMode
  /** A model's file is edited: its add menus offer only what it holds (`placeableIn`). */
  model: boolean
  landscape: LandscapeFacts
  /** In `foliage`, what the palette and the selection hold. */
  foliage: FoliageFacts
}

/** What the registry declares without an action behind it yet (the boolean tools, four views…). */
const runnable = <T extends ToolbarItem>(tools: readonly T[]): T[] =>
  tools.filter(tool => !tool.disabled)

/** A tool of the column with what it shows of the facts: its key, and the way of drawing. */
const decorated = (
  tool: ToolbarItem & { command?: CommandId },
  facts: ViewportToolFacts,
): ToolbarItem => ({
  ...tool,
  shortcut: tool.command ? facts.label(bindingOf(tool.command, facts.bindings)) : undefined,
  activeMode: tool.id === 'display' ? facts.editor.displayMode : undefined,
  // `navigation.ts`: no walk starts while the world draws through the flat eye.
  ...(tool.id === NAVIGATE_TOOL && facts.editor.flat
    ? { disabled: true, descriptionKey: 'snapBar.needs.perspective' }
    : {}),
})

/**
 * The tools a model's own modes keep, as a skeletal mesh editor's: its Skeleton moves and turns
 * bones (their rest pose) and adds or removes nothing, which would tear the skin off them; its
 * Animation picks a bone, the motion posing them; its Sculpt only looks until its brushes come.
 */
const MODEL_MODE_TOOLS: Partial<Record<EditorMode, ReadonlySet<string>>> = {
  skeleton: new Set([
    'select',
    NAVIGATE_TOOL,
    'translate',
    'rotate',
    'scale',
    'snap',
    'space',
    'display',
    'quad',
    'frame',
  ]),
  animation: new Set(['select', NAVIGATE_TOOL, 'display', 'quad', 'frame']),
  sculpt: new Set([NAVIGATE_TOOL, 'display', 'quad', 'frame']),
}

/** Whether a model's `mode` keeps the tool `id` in its column: one it hides is never in hand. */
export const modelModeKeeps = (mode: EditorMode, id: string): boolean =>
  MODEL_MODE_TOOLS[mode]?.has(id) ?? true

/**
 * The column as the facts draw it, the studio's way: a tool nothing can receive is DROPPED
 * (`unavailable`), and so is one the editor has no action for yet (`disabled` in the registry):
 * the author's rule, a button that does nothing is not shown.
 */
export function deriveViewportTools(facts: ViewportToolFacts): SectionedTool[] {
  if (facts.mode === 'landscape') return deriveLandscapeTools(facts)
  if (facts.mode === 'foliage') return deriveFoliageTools(facts)
  const { editor, nothingSelected } = facts
  const { isolated } = facts
  const pressed: Record<string, boolean> = {
    snap: editor.snapping,
    space: editor.gizmoSpace === 'local',
    quad: editor.quad,
    isolate: isolated,
  }
  // The studio's map (`useSceneToolbarTools`), for the tools the editor runs.
  const unavailable: Record<string, boolean> = {
    delete: nothingSelected,
    duplicate: nothingSelected,
    group: nothingSelected,
    frame: nothingSelected,
    isolate: nothingSelected && !isolated,
    hide: nothingSelected,
    showAll: !isolated,
  }
  // Each menu as the document takes it: one with no row has no button, and one with a single row
  // is no menu — its button adds that row, named, drawn and told as it.
  const adds = runnable(ADD_TOOLS).flatMap((tool): ToolbarItem[] => {
    const items = addableItems(tool.id, facts.model)
    const [sole] = items
    if (items.length === 0) return []
    if (items.length > 1 || !sole) return [{ ...tool, modes: items.map(placeMode) }]
    return [
      {
        ...tool,
        modes: undefined,
        labelKey: sole.label,
        descriptionKey: sole.description,
        icon: sole.icon,
      },
    ]
  })
  const column = [
    ...adds,
    ...runnable(VIEWPORT_TOOLS).map(tool => ({
      ...decorated(tool, facts),
      unavailable: unavailable[tool.id],
      pressed: pressed[tool.id],
      // Pressed, the button leaves: it says so, as the studio's does.
      ...(tool.id === 'isolate' && isolated
        ? { labelKey: 'sceneTools.leaveIsolation', descriptionKey: 'sceneTools.leaveIsolationHint' }
        : {}),
    })),
  ]
  const only = MODEL_MODE_TOOLS[facts.mode]
  return only ? column.filter(tool => only.has(tool.id)) : column
}

/** What the Select button says in Landscape mode: it puts every landscape tool down. */
const LANDSCAPE_SELECT = 'sceneTools.landscapeSelectHint'

/**
 * The column in Landscape mode: Select and Navigate, the landscape tools — greyed while the level
 * lacks what they work on — and the view, as the transform column has it.
 */
const NEEDS = {
  terrain: 'sceneTools.needsTerrain',
  scatter: 'sceneTools.needsScatter',
  edit: 'world.needSculptEdit',
  paintedMask: 'world.needPaintedMask',
} satisfies Record<'terrain' | 'scatter' | 'edit' | 'paintedMask', string>

/** The view's tools a mode's column keeps, by id; `select` is what Select says in that mode. */
const viewTools = (
  ids: readonly string[],
  facts: ViewportToolFacts,
  select: Partial<ToolbarItem>,
): ToolbarItem[] =>
  runnable(VIEWPORT_TOOLS)
    .filter(tool => ids.includes(tool.id))
    .map(tool => ({
      ...decorated(tool, facts),
      pressed: tool.id === 'quad' ? facts.editor.quad : undefined,
      ...(tool.id === 'select' ? select : {}),
    }))

function deriveLandscapeTools(facts: ViewportToolFacts): SectionedTool[] {
  const kept = (ids: readonly string[]) =>
    viewTools(ids, facts, { descriptionKey: LANDSCAPE_SELECT, separatorBefore: false })
  return [
    ...kept(['select', NAVIGATE_TOOL]),
    ...LANDSCAPE_TOOLS.map(tool => {
      const need = landscapeToolNeed(tool.id, facts.landscape)
      // Greyed, its tooltip says what the level lacks rather than what the tool would do.
      return need
        ? { ...tool, disabled: true, descriptionKey: NEEDS[need] }
        : { ...tool, disabled: false }
    }),
    ...kept(['display', 'quad']),
  ]
}

const FOLIAGE_NEEDS = {
  types: 'foliage.needsTypes',
  active: 'foliage.needsActive',
  terrain: 'foliage.needsTerrain',
  usable: 'foliage.needsUsable',
} satisfies Record<'types' | 'active' | 'terrain' | 'usable', string>

/**
 * The column in Foliage mode, the foliage toolbar: Select (an instance by a click) and
 * Navigate, the selection tools, the painting tools — greyed while the palette lacks what they
 * work with — what acts on the selection, dropped while nothing is selected, and the view.
 */
function deriveFoliageTools(facts: ViewportToolFacts): ToolbarItem[] {
  const { foliage } = facts
  const kept = (ids: readonly string[]) =>
    viewTools(ids, facts, { descriptionKey: 'foliage.tools.selectHint' })
  const needing = (tool: ToolbarItem): ToolbarItem => {
    const need = foliageToolNeed(tool.id, foliage)
    return need ? { ...tool, disabled: true, descriptionKey: FOLIAGE_NEEDS[need] } : tool
  }
  return [
    ...kept(['select', NAVIGATE_TOOL]),
    ...FOLIAGE_SELECT_TOOLS.map(tool =>
      needing({ ...tool, unavailable: tool.id === 'foliageNone' && foliage.selected === 0 }),
    ),
    ...FOLIAGE_PAINT_TOOLS.map(needing),
    ...FOLIAGE_SELECTION_ACTS.map(tool => ({ ...tool, unavailable: foliage.selected === 0 })),
    ...kept(['display', 'quad']),
  ]
}

type Armed = {
  navigating: boolean
  gizmoMode: string
  mode: EditorMode
  /** The landscape tool lit (`litTool`), or none. */
  lit: string | null
  /** The foliage tool armed, or none. */
  foliage?: string | null
}

/**
 * The armed tool: the walk mode while it is on; else, in Landscape mode, the landscape tool lit
 * or Select when none is; else the transform mode.
 */
export function armedTool({ navigating, gizmoMode, mode, lit, foliage }: Armed): string {
  if (navigating) return NAVIGATE_TOOL
  if (mode === 'landscape') return lit ?? 'select'
  if (mode === 'foliage') return foliage ?? 'select'
  return gizmoMode
}
