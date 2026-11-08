import {
  mdiContentCopy,
  mdiFolderPlusOutline,
  mdiFolderRemoveOutline,
  mdiRenameOutline,
  mdiTrashCanOutline,
} from '@mdi/js'
import type { TFunction } from 'i18next'
import { commandHelpKey, commandTitleKey, type CommandId } from '@shared/domain/command'
import { closingRow } from '@/components/closingRow'
import type { MenuRowSpec } from '@/components/menuRows'
import { act } from '@/core/actions/registry'
import { commandIcon } from '@/features/shell/commandRunner'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { commandChord } from '@/hooks/useShortcutLabel'
import { refusalAt } from '../imageMenus'
import { pictureOperation, type PictureOperationId } from '../layerRules'

/**
 * What can be done with layers — the row's right-click menu and the title row's « Operations ».
 *
 * Every row names the layers it was opened on and hands their ids to the action: the right-click
 * arms the row through an action that lands a moment later, and a row reading the ARMED layer
 * would still act on the one before.
 *
 * Greyed rather than dropped, its tooltip saying why (rule 9): a menu whose length follows what is
 * under the pointer cannot be learnt. Each refusal is the one the action itself would answer.
 */

/** How a row reads: its glyph, its name, what it does, and its key where it has one. */
type Face = { icon?: string; label: string; hint: string; shortcut?: string }

type Operation = Face & {
  key: string
  /** Why it cannot run, in a tooltip's words; null when it can. */
  refusal: string | null
  run: () => void
}

function rowOf({ key, icon, label, hint, refusal, run, shortcut }: Operation): MenuRowSpec {
  return closingRow(
    { key, icon, label, tip: HINT_RIGHT(refusal ?? hint), disabled: refusal !== null, shortcut },
    run,
  )
}

/** A row of a command: named, explained, keyed and drawn as the command is wherever it is offered. */
const commandFace = (id: CommandId, t: TFunction): Face => ({
  icon: commandIcon(id),
  label: t(commandTitleKey(id)),
  hint: t(commandHelpKey(id)),
  shortcut: commandChord(id),
})

/** What a menu is opened on: a picture and the ids of the layers it names. */
type MenuProps = { path: string; layerIds: readonly string[]; t: TFunction }

/**
 * The operations on the layers a menu was opened on — the selected ones, or the row alone when it
 * was not among them (`actedOn`): each named to its action as they are, which takes of them what
 * its operation takes, and greyed as `refusalAt` says for the same.
 */
function operations({ path, layerIds, t }: MenuProps) {
  const operation = (key: PictureOperationId, face: Face): Operation => ({
    key,
    ...face,
    refusal: refusalAt(path, key, layerIds),
    run: () => act(pictureOperation(key).action, { path, layerIds }, 'ui'),
  })
  return {
    duplicate: operation('duplicate', {
      icon: mdiContentCopy,
      label: t('layers.duplicate'),
      hint: t('layers.duplicateHint'),
    }),
    group: operation('group', {
      icon: mdiFolderPlusOutline,
      label: t('layers.group'),
      hint: t('layers.groupHint'),
    }),
    ungroup: operation('ungroup', {
      icon: mdiFolderRemoveOutline,
      label: t('layers.ungroup'),
      hint: t('layers.ungroupHint'),
    }),
    mergeDown: operation('mergeDown', commandFace('canvas.mergeDown', t)),
    remove: operation('remove', {
      icon: mdiTrashCanOutline,
      label: t('layers.remove'),
      hint: t('layers.removeHint'),
    }),
    // The whole picture, whichever layers the menu was opened on.
    flatten: {
      key: 'flatten',
      ...commandFace('canvas.flatten', t),
      refusal: refusalAt(path, 'flatten'),
      run: () => act(pictureOperation('flatten').action, { path }, 'ui'),
    },
  } satisfies Record<string, Operation>
}

/**
 * The right-click menu of a row: rename it, then duplicate, group, ungroup, merge and delete what
 * it was opened on — `layerIds`, the selection when the row is part of it.
 */
export function layerMenuRows(props: MenuProps & { onRename: () => void }): MenuRowSpec[] {
  const { t, onRename } = props
  const { duplicate, group, ungroup, mergeDown, remove } = operations(props)
  const rename: Operation = {
    key: 'rename',
    icon: mdiRenameOutline,
    label: t('layers.rename'),
    hint: t('layers.renameHint'),
    refusal: null,
    run: onRename,
  }
  return [rename, duplicate, group, ungroup, mergeDown, remove].map(rowOf)
}

/** The title row's « Operations », in order: those of the selected layers, then the picture's. */
export const STACK_OPERATIONS: readonly (keyof ReturnType<typeof operations>)[] = [
  'group',
  'ungroup',
  'duplicate',
  'mergeDown',
  'flatten',
]

/** The rows of « Operations », read when the menu opens. */
export function stackMenuRows(props: MenuProps): MenuRowSpec[] {
  const all = operations(props)
  return STACK_OPERATIONS.map(key => rowOf(all[key]))
}
