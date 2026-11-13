import { VIEW_SIDE_OF, type CommandId, type SideViewCommand } from '@shared/domain/command'
import { act } from '@/core/actions/registry'
import { currentNavigation } from '@/engine/viewportRegistry'
import { stepBrush } from '@/features/landscape/brushKeys'
import { nextDisplayMode } from '@/features/viewport/displayModes'
import { useEditorStore } from '@/stores/editor'
import { entryUnavailable, runEntry, type RowTarget } from './menuRunner'
import { entryShown, menuRows, MENUS, type MenuRowEntry } from './menus'
import { meets, panelStateOf } from './panels'

/**
 * The menu row each keyboard command is the key of, read once from the menus themselves: a
 * command's ONE binding to its action, which the key, the menus, the tool column and the
 * Outliner all run (`runCommand`), so a command cannot do one thing here and another there.
 */
const ENTRY_OF: ReadonlyMap<CommandId, MenuRowEntry> = new Map(
  MENUS.flatMap(menu =>
    menuRows(menu).flatMap((entry): [CommandId, MenuRowEntry][] =>
      'binding' in entry && entry.binding ? [[entry.binding, entry]] : [],
    ),
  ),
)

/** The glyph a command is drawn with wherever it is offered: its menu row's. */
export const commandIcon = (id: CommandId): string | undefined => ENTRY_OF.get(id)?.icon

const lookFrom = (command: SideViewCommand) => () =>
  act('viewport.lookFrom', { side: VIEW_SIDE_OF[command] }, 'menu')

/**
 * The commands no menu row carries: a walk mode only a hand can drive, and the six sides of the
 * keypad — the level's view, so nothing with another tab in front. The Content Browser's own are
 * answered where its keys are heard (`fileKeys.ts`).
 */
const OFF_MENU: Partial<Record<CommandId, () => void>> = {
  'scene.navigate': () => {
    const navigation = currentNavigation()
    navigation?.setNavigating(!navigation.navigating)
  },
  'scene.viewFront': lookFrom('scene.viewFront'),
  'scene.viewBack': lookFrom('scene.viewBack'),
  'scene.viewRight': lookFrom('scene.viewRight'),
  'scene.viewLeft': lookFrom('scene.viewLeft'),
  'scene.viewTop': lookFrom('scene.viewTop'),
  'scene.viewBottom': lookFrom('scene.viewBottom'),
  'scene.quad': () =>
    act(
      'viewport.setLayout',
      { layout: useEditorStore.getState().quad ? 'single' : 'quad' },
      'menu',
    ),
  // The next way of drawing, as the column's display button does on a click.
  'scene.display': () =>
    act(
      'viewport.setViewMode',
      { mode: nextDisplayMode(useEditorStore.getState().displayMode) },
      'menu',
    ),
  'landscape.brushBigger': () => stepBrush('radius', true),
  'landscape.brushSmaller': () => stepBrush('radius', false),
  'landscape.strengthUp': () => stepBrush('strength', true),
  'landscape.strengthDown': () => stepBrush('strength', false),
  'landscape.falloffUp': () => stepBrush('falloff', true),
  'landscape.falloffDown': () => stepBrush('falloff', false),
}

/**
 * What a command's key does now: its menu row, run as a click runs it, on the tab in front unless
 * `target` says the level — or refused where the row is greyed, and where it is not shown for the
 * tab in front, the level's keys among them.
 */
export function commandAnswer(
  id: CommandId,
  target: RowTarget = 'front',
): (() => void) | 'refused' {
  const entry = ENTRY_OF.get(id)
  if (entry)
    return entryShown(entry, panelStateOf()) && entryUnavailable(entry, target) === null
      ? () => runEntry(entry, target)
      : 'refused'
  const run = OFF_MENU[id]
  return run && meets('levelDocument', panelStateOf()) ? run : 'refused'
}

/** Runs a keyboard command the way its menu row would. False when nothing answers it here. */
export function runCommand(id: CommandId, target: RowTarget = 'front'): boolean {
  const answer = commandAnswer(id, target)
  if (answer === 'refused') return false
  answer()
  return true
}
