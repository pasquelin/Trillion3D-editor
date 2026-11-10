import {
  mdiClose,
  mdiFolderSearchOutline,
  mdiImagePlusOutline,
  mdiMagnify,
  mdiOpenInNew,
} from '@mdi/js'
import { HINT_RIGHT } from '@/helpers/tooltip'
import type { ContextMenuAt } from '@/hooks/useContextMenu'
import { ContextMenu } from '../ContextMenu'
import { MenuRow } from '../MenuRow'
import type { AssetPress } from './assetPress'

export type AssetFieldMenuProps = {
  at: ContextMenuAt
  onClose: () => void
  /** The picker window, the one « Browse… » opens at the foot of the list. */
  browse?: AssetPress
  /** New files made for the field, put in it and opened. */
  create: readonly AssetPress[]
  /** The file held opened in its tab, as the ↗ button does. */
  open?: AssetPress
  /** The file held shown in the Content Browser, as the 🔍 button does. */
  reveal?: AssetPress
  /** Emptying the field, where that is a state it has. */
  clear?: AssetPress
}

/**
 * The third gesture of every asset field, written once: everything the FIELD can do — choose in
 * the window, make a new file for it, open or show what it holds, empty it.
 */
export function AssetFieldMenu({
  at,
  onClose,
  browse,
  create,
  open,
  reveal,
  clear,
}: AssetFieldMenuProps) {
  const row = (press: AssetPress, icon: string) => (
    <MenuRow
      key={press.label}
      label={press.label}
      icon={press.icon ?? icon}
      tip={HINT_RIGHT(press.hint)}
      onSelect={() => {
        press.run()
        onClose()
      }}
    />
  )

  return (
    <ContextMenu at={at} onClose={onClose}>
      {browse && row(browse, mdiFolderSearchOutline)}
      {create.map(press => row(press, mdiImagePlusOutline))}
      {open && row(open, mdiOpenInNew)}
      {reveal && row(reveal, mdiMagnify)}
      {clear && row(clear, mdiClose)}
    </ContextMenu>
  )
}
