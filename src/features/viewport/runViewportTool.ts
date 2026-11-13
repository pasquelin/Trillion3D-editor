import { act, type ActionSource } from '@/core/actions/registry'
import { currentNavigation } from '@/engine/viewportRegistry'
import { rememberPlaced } from '@/features/place/placeItems'
import { runCommand } from '@/features/shell/commandRunner'
import { useEditorStore } from '@/stores/editor'
import { editsModelFile, useLevelStore } from '@/stores/level'
import { landscapeToolOf } from './landscapeTools'
import { FOLIAGE_ACTS, foliageToolOf, isFoliageAct } from './foliageTools'
import { addableItems, addedItem, VIEWPORT_TOOLS } from './viewportTools'
import { DisplayMode } from './displayModes'

/**
 * What a button of the tool column does: its command, run as its key and its menu row run it
 * (`runCommand`), so the column reaches nothing an agent cannot and a button cannot drift from its
 * key. The walk mode is the one exception — it captures the pointer, which only a hand can give,
 * exactly as its key does. `source` is who asked: a click, else the action it is a part of — an
 * agent's `editor.setMode { section }` arms as the agent. A command runs as its menu row does.
 */

/** The handles' modes: arming one leaves the walk mode, as the studio's `armTool` does. */
const ARMS = new Set(['select', 'translate', 'rotate', 'scale'])

export function runViewportTool(id: string, source: ActionSource = 'ui'): void {
  const state = useEditorStore.getState()
  // Landscape mode: a tool arms its brush (or shows its settings in the panel); Select puts
  // every one of them down.
  const landscapeTool = landscapeToolOf(id)
  if (landscapeTool) return act('terrain.setBrush', { tool: landscapeTool, active: true }, source)
  if (id === 'select' && state.mode === 'landscape') {
    return act('terrain.setBrush', { active: false }, source)
  }
  // Foliage mode: a tool arms itself (Select picks instances), an act runs on the selection.
  if (state.mode === 'foliage') {
    const foliageTool = foliageToolOf(id)
    if (foliageTool) return act('foliage.setTool', { tool: foliageTool }, source)
    if (isFoliageAct(id)) return act(FOLIAGE_ACTS[id].action, FOLIAGE_ACTS[id].input, source)
  }
  // An add button left with a single row by the document edited adds it (`deriveViewportTools`).
  const sole = addableItems(id, editsModelFile(useLevelStore.getState()))
  if (sole.length === 1 && sole[0]) return runViewportMode(id, sole[0].key, source)
  if (ARMS.has(id)) currentNavigation()?.setNavigating(false)
  // The display button's click is the next way of drawing, which is `scene.display`'s; its rows
  // are the flyout's (`runViewportMode`).
  const command =
    id === 'display' ? 'scene.display' : VIEWPORT_TOOLS.find(one => one.id === id)?.command
  if (command) runCommand(command, 'level')
}

/** A row of a flyout: a way of drawing, or something a level gains. */
export function runViewportMode(toolId: string, modeId: string, source: ActionSource = 'ui'): void {
  const added = addedItem(toolId, modeId)
  if (added) {
    rememberPlaced(added)
    return act('level.addActor', added.input, source)
  }
  const display = DisplayMode.safeParse(modeId)
  if (toolId === 'display' && display.success) {
    return act('viewport.setViewMode', { mode: display.data }, source)
  }
}
