import { mdiClose, mdiFolderSearchOutline, mdiImagePlusOutline, mdiOpenInNew } from '@mdi/js'
import type { ReactNode } from 'react'
import { HINT_RIGHT } from '@/helpers/tooltip'
import type { ContextMenuAt } from '@/hooks/useContextMenu'
import { ContextMenu } from '../ContextMenu'
import { MenuRow } from '../MenuRow'
import type { LinkPress } from './linkPress'

export type LinkFieldMenuProps = {
  at: ContextMenuAt
  onClose: () => void
  /** The picker — the same window the single click and the browse button open. */
  browse?: LinkPress
  /** A new file made for the slot, put in it and opened. */
  create?: LinkPress
  /** What the double-click opens. The words are the caller's, and the menu reads them out loud. */
  open?: LinkPress
  /** Emptying the slot, where that is a state it has. The words are the caller's: what a sky
   * empties to is not what a texture empties to. */
  clear?: LinkPress
  /** Rows belonging to the surface rather than to the slot — a channel's flat view, its recipe. */
  extra?: ReactNode
}

/**
 * The third gesture of every link row, written once: everything the SLOT can do — choose, make a
 * new file for it, open, empty — beside whatever the surface adds.
 */
export function LinkFieldMenu({
  at,
  onClose,
  browse,
  create,
  open,
  clear,
  extra,
}: LinkFieldMenuProps) {
  const chosen = (run: () => void) => () => {
    run()
    onClose()
  }

  return (
    <ContextMenu at={at} onClose={onClose}>
      {browse && (
        <MenuRow
          label={browse.label}
          icon={mdiFolderSearchOutline}
          tip={HINT_RIGHT(browse.hint)}
          onSelect={chosen(browse.run)}
        />
      )}

      {create && (
        <MenuRow
          label={create.label}
          icon={mdiImagePlusOutline}
          tip={HINT_RIGHT(create.hint)}
          onSelect={chosen(create.run)}
        />
      )}

      {open && (
        <MenuRow
          label={open.label}
          icon={mdiOpenInNew}
          tip={HINT_RIGHT(open.hint)}
          onSelect={chosen(open.run)}
        />
      )}

      {extra}

      {clear && (
        <MenuRow
          label={clear.label}
          icon={mdiClose}
          tip={HINT_RIGHT(clear.hint)}
          onSelect={chosen(clear.run)}
        />
      )}
    </ContextMenu>
  )
}
