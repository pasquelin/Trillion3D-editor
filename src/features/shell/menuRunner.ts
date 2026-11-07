import { act, actionNamed } from '@/core/actions/registry'
import { SHOW_FLAGS, type ShowFlag } from '@/features/viewport/showFlags'
import { i18n } from '@/i18n/i18n'
import { useEditorStore } from '@/stores/editor'
import { createDocumentOfKind } from '@/features/document/newDocument'
import { useProjectStore } from '@/stores/project'
import { COMMANDS } from './commands'
import { frontSave } from './Document/closeTab'
import { frontRefusal, frontVerb } from './frontVerbs'
import { refusalInWords } from './menuRefusals'
import type { MenuEntry, MenuRowEntry, ToggleSetting } from './menus'
import { isMaximized } from './maximize'
import { meets, panelStateOf, togglePanel } from './panels'

type Editor = ReturnType<typeof useEditorStore.getState>

/**
 * A switch of the menus: what ticks it, and the action that flips it — `{ [field]: !on }`, or the
 * matching one of `values` where the field names a state rather than a switch — so a menu row and
 * its key reach the action log and the action's own refusals, as an agent's call does.
 */
type Toggle = {
  on: (state: Editor) => boolean
  action: string
  field: string
  values?: readonly [off: string, on: string]
}

/** Each toggle of the menus once, read for its tick and run when chosen. */
const TOGGLES: Record<ToggleSetting, Toggle> = {
  grid: { on: state => state.gridVisible, action: 'viewport.setTool', field: 'grid' },
  snapping: { on: state => state.snapping, action: 'viewport.setTool', field: 'snapping' },
  local: {
    on: state => state.gizmoSpace === 'local',
    action: 'viewport.setTool',
    field: 'space',
    values: ['world', 'local'],
  },
  stats: { on: state => state.engineStats, action: 'engine.debug', field: 'stats' },
  realtimeAudio: { on: state => state.realtimeAudio, action: 'sound.setRealtime', field: 'on' },
  realtime: { on: state => state.realtime, action: 'viewport.setRealtime', field: 'on' },
  gameView: { on: state => state.gameView, action: 'viewport.setGameView', field: 'on' },
  immersive: { on: state => state.immersive, action: 'viewport.setImmersive', field: 'on' },
  following: { on: state => state.following, action: 'viewport.follow', field: 'on' },
  projection: {
    on: state => state.projection === 'orthographic',
    action: 'viewport.setProjection',
    field: 'projection',
    values: ['perspective', 'orthographic'],
  },
  // The dock's own state, not the editor's.
  maximized: { on: () => isMaximized(), action: 'viewport.setMaximized', field: 'on' },
  ...showFlagToggles(),
}

/** One toggle per show flag, each a field of `viewport.setShowFlags`. */
function showFlagToggles(): Record<`show:${ShowFlag}`, Toggle> {
  const entries = SHOW_FLAGS.map((flag): [`show:${ShowFlag}`, Toggle] => [
    `show:${flag}`,
    { on: state => state.showFlags[flag], action: 'viewport.setShowFlags', field: flag },
  ])
  // `as`: `fromEntries` widens its keys to string; the entries above are one per flag.
  return Object.fromEntries(entries) as Record<`show:${ShowFlag}`, Toggle>
}

/** Every tick a menu can draw, as they stand: what an open menu re-renders on. */
export const menuTicks = (state: Editor): boolean[] =>
  Object.values(TOGGLES).map(toggle => toggle.on(state))

/** What flipping a toggle asks of its action. */
function flipped(toggle: Toggle): Record<string, unknown> {
  const on = !toggle.on(useEditorStore.getState())
  return { [toggle.field]: toggle.values ? toggle.values[on ? 1 : 0] : on }
}

type ActionRow = Extract<MenuRowEntry, { type: 'action' }>

/**
 * What a row acts on: the tab in front (the menus, the keys), or the level whatever is in front
 * (the Outliner's actor menu and the viewport's tool column, which act on the level's actors).
 */
export type RowTarget = 'front' | 'level'

/**
 * What a row that acts on any tab runs there: the tab's own command (a save, the one kinds answer
 * in `DOCUMENT_KIND_SPECS`), the row's level action while the level is in front (`'level'`), or
 * null on a tab that has no such command.
 */
function frontRun(entry: ActionRow, target: RowTarget): (() => void) | 'level' | null {
  if (!entry.front || target === 'level') return 'level'
  const run = frontVerb(entry.front) ?? (entry.front === 'save' ? frontSave() : null)
  return run ?? (meets('levelDocument', panelStateOf()) ? 'level' : null)
}

/** What choosing a menu entry (or pressing its shortcut) does. */
export function runEntry(entry: MenuEntry, target: RowTarget = 'front'): void {
  switch (entry.type) {
    case 'action': {
      const run = frontRun(entry, target)
      if (run === 'level') act(entry.action, entry.input ?? {}, 'menu')
      else run?.()
      return
    }
    case 'command':
      void COMMANDS[entry.command]()
      return
    case 'create':
      void createDocumentOfKind(entry.kind)
      return
    case 'panel':
      togglePanel(entry.panel)
      return
    case 'toggle': {
      const toggle = TOGGLES[entry.setting]
      act(toggle.action, flipped(toggle), 'menu')
      return
    }
    default:
      return
  }
}

/** Why an entry cannot run now, or null. An action not built yet reads as unavailable. */
export function entryUnavailable(entry: MenuEntry, target: RowTarget = 'front'): string | null {
  // A document is a file of a project: greyed without one, as ADS's New file ▸ rows are.
  if (entry.type === 'create')
    return useProjectStore.getState().project ? null : i18n.t('project.none')
  if (entry.type === 'command') return entry.refuses?.() ?? null
  if (entry.type !== 'action' && entry.type !== 'toggle') return null
  if (entry.type === 'action') {
    const run = frontRun(entry, target)
    if (run === null)
      return (entry.front ? frontRefusal(entry.front) : null) ?? i18n.t('menus.notInFront')
    // The tab's own command answers for itself, as its key does.
    if (run !== 'level') return null
  }
  const action = actionNamed(entry.type === 'action' ? entry.action : TOGGLES[entry.setting].action)
  if (!action) return i18n.t('menus.notBuilt')
  return refusalInWords(action.unavailable?.()) ?? entry.refuses?.() ?? null
}

export function entryChecked(entry: MenuEntry): boolean | undefined {
  if (entry.type !== 'toggle') return undefined
  return TOGGLES[entry.setting].on(useEditorStore.getState())
}
