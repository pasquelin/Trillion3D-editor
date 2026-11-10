import { mdiChessPawn, mdiEyeOffOutline, mdiEyeOutline, mdiRenameOutline } from '@mdi/js'
import type { TFunction } from 'i18next'
import { commandDescriptor, type CommandId } from '@shared/domain/command'
import { closingRow } from '@/components/closingRow'
import type { MenuRowSpec } from '@/components/menuRows'
import { act } from '@/core/actions/registry'
import { commandIcon, runCommand } from '@/features/shell/commandRunner'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { commandChord } from '@/hooks/useShortcutLabel'
import type { Actor } from '@/model/level'
import { documentStemOf } from '@/model/project'

type OutlinerMenuProps = {
  /** The actor the pointer is over. Already selected by the tree, which picks on pointer down. */
  actor: Actor
  /** Whether the selection holds a group. Dégrouper is greyed otherwise, never dropped. */
  canUngroup: boolean
  /** False while no viewport is mounted: there is then no camera to move, nor floor to find. */
  canFrame: boolean
  /** Whether the editor's clipboard holds actors (`level.copy`). */
  canPaste: boolean
  /** Whether anything hangs under the selection: what selecting its children needs. */
  hasChildren: boolean
  /** Whether every axis of the selection is held (`level.lockMovement`): the row's tick. */
  locked: boolean
  /**
   * On a Player Start, the pawn file the scene spawns there: its first row opens it, as an actor
   * made of a file offers to edit it. A mark holds nothing else of its own.
   */
  pawn?: string
  t: TFunction
  /** Opens the name for typing, in the row. */
  onRename: () => void
}

/**
 * What can be done with an actor, right-clicked in the Outliner — AI Desktop Studio's
 * `sceneNodeMenu`, in its order, with Dégrouper beside Grouper.
 *
 * The command rows are the very commands the keyboard, the Édition menu and the tool column run
 * (`runCommand`, the one binding of each), titled and explained by their own descriptor and drawn
 * with their menu glyph; like those, they act on the SELECTION. Greyed rather than dropped: a
 * menu whose length follows what is under the pointer cannot be learnt.
 */
export function outlinerMenuRows(props: OutlinerMenuProps): MenuRowSpec[] {
  const { actor, canUngroup, canFrame, canPaste, hasChildren, locked, pawn, t, onRename } = props
  const command = (id: CommandId): MenuRowSpec => {
    const descriptor = commandDescriptor(id)
    return closingRow(
      {
        key: id,
        icon: commandIcon(id),
        label: descriptor ? t(descriptor.titleKey) : id,
        tip: HINT_RIGHT(descriptor ? t(descriptor.helpKey) : id),
        shortcut: commandChord(id),
      },
      () => void runCommand(id, 'level'),
    )
  }

  const pawnRow = (path: string): MenuRowSpec =>
    closingRow(
      {
        key: 'openPawn',
        icon: mdiChessPawn,
        label: t('inspector.startPawnOpen', { name: documentStemOf(path) }),
        tip: HINT_RIGHT(t('inspector.startPawnHint')),
      },
      () => act('pawn.open', { path }, 'ui'),
    )

  return [
    ...(pawn ? [pawnRow(pawn)] : []),
    closingRow(
      {
        key: 'rename',
        icon: mdiRenameOutline,
        label: t('scene.rename'),
        tip: HINT_RIGHT(t('scene.renameHint')),
        shortcut: commandChord('scene.rename'),
      },
      onRename,
    ),
    // The clipboard rows, beside the studio's Duplicate.
    command('scene.cut'),
    command('scene.copy'),
    { ...command('scene.paste'), disabled: !canPaste },
    command('scene.duplicate'),
    command('scene.group'),
    { ...command('scene.ungroup'), disabled: !canUngroup },
    // The selection rows, flat: the studio's menu has no submenu.
    { ...command('scene.selectChildren'), disabled: !hasChildren },
    { ...command('scene.selectDescendants'), disabled: !hasChildren },
    command('scene.selectSameKind'),
    // Find in Content Browser: from the actor to the files it is made of.
    command('scene.findInContentBrowser'),
    { ...command('scene.frame'), disabled: !canFrame },
    command('scene.isolate'),
    { ...command('scene.snapToFloor'), disabled: !canFrame },
    { ...command('scene.pilot'), disabled: !canFrame },
    { ...command('scene.lockMovement'), tick: 'on-off', checked: locked },
    closingRow(
      {
        key: 'visible',
        icon: actor.visible ? mdiEyeOffOutline : mdiEyeOutline,
        label: actor.visible ? t('scene.hide') : t('scene.show'),
        tip: HINT_RIGHT(actor.visible ? t('scene.hideHint') : t('scene.showHint')),
      },
      () => act('level.updateActor', { id: actor.id, patch: { visible: !actor.visible } }, 'ui'),
    ),
    command('scene.delete'),
  ]
}
