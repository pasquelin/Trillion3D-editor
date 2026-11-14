import { act, actionNamed } from '@/core/actions/registry'
import { i18n } from '@/i18n/i18n'
import { createDocumentOfKind } from '@/features/document/newDocument'
import { placementOf } from '@/features/place/placement'
import { frontStepRefusal, HISTORY_STORES } from '@/features/history/historySources'
import { useProjectStore } from '@/stores/project'
import { COMMANDS } from './commands'
import { frontSave } from './Document/closeTab'
import { FRONT_SURFACES, frontRefusal, frontVerb, type Followed } from './frontVerbs'
import { refusalInWords } from './menuRefusals'
import type { MenuEntry, MenuRowEntry, MenuToggle } from './menus'
import { meets, panelStateOf, togglePanel } from './panels'

/** What flipping a toggle asks of its action. */
function flipped(toggle: MenuToggle): Record<string, unknown> {
  const on = !toggle.checked()
  return { [toggle.field]: toggle.values ? toggle.values[on ? 1 : 0] : on }
}

type ActionRow = Extract<MenuRowEntry, { type: 'action' }>

/**
 * What a row acts on: the tab in front (the menus, the keys, the viewport's tool column), or the
 * level whatever is in front (the Outliner's actor menu, which acts on the level's actors).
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

/** The action a row runs and its input: a placement's, where the tab in front places (`places`). */
const aimOf = (entry: ActionRow): { action: string; input: unknown } =>
  entry.places ? placementOf(entry.input ?? {}) : { action: entry.action, input: entry.input ?? {} }

/** What choosing a menu entry (or pressing its shortcut) does. */
export function runEntry(entry: MenuEntry, target: RowTarget = 'front'): void {
  switch (entry.type) {
    case 'action': {
      const run = frontRun(entry, target)
      if (run !== 'level') return run?.()
      const { action, input } = aimOf(entry)
      act(action, input, 'menu')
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
    case 'toggle':
      act(entry.action, flipped(entry), 'menu')
      return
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
  // Annuler and Rétablir with no step to take back in the history in front, the scene's included.
  const verb = entry.type === 'action' && target === 'front' ? entry.front : undefined
  const stepless = verb ? frontStepRefusal(verb) : null
  if (entry.type === 'action') {
    const run = frontRun(entry, target)
    // The tab's own command answers for itself, as its key does: greyed where the tab says why.
    const refused = verb && run !== 'level' ? (frontRefusal(verb) ?? stepless) : null
    if (run === null) return refused ?? i18n.t('menus.notInFront')
    if (run !== 'level') return refused
  }
  const action = actionNamed(entry.type === 'action' ? aimOf(entry).action : entry.action)
  if (!action) return i18n.t('menus.notBuilt')
  return refusalInWords(action.unavailable?.()) ?? stepless ?? entry.refuses?.() ?? null
}

export const entryChecked = (entry: MenuEntry): boolean | undefined =>
  entry.type === 'toggle' ? entry.checked() : undefined

/**
 * The stores what a row shows reads, beyond the editor's, the project's and the level's: its
 * tick's, those its refusal declares, and for a row of the tab in front, that tab's surfaces' and
 * the histories Annuler steps.
 */
export function entryFollows(entry: MenuRowEntry): readonly Followed[] {
  return [
    ...(entry.type === 'toggle' ? [entry.store] : []),
    ...(entry.follows ?? []),
    ...(entry.type === 'action' && entry.front ? [FRONT_SURFACES, ...HISTORY_STORES] : []),
  ]
}
