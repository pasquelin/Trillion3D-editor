import type { ReactNode } from 'react'
import { MenuButton } from '@/components/MenuButton'
import { renderMenuRows } from '@/components/menuRows'
import { HINT_RIGHT, TIP_RIGHT } from '@/helpers/tooltip'

type SequenceHeadersPick<K extends string> = {
  key: K
  label: string
  hint: string
  /** What a project file looks like, for a menu that lists files. */
  picture?: ReactNode
}

/**
 * A header's menu of what it can lay — a track, an animation, a sound, a sequence — that lays the
 * one picked. Greyed with nothing to offer, its description then saying why.
 */
export function SequenceHeadersPicker<K extends string>({
  icon,
  label,
  description,
  items,
  onPick,
}: {
  icon: string
  label: string
  description: string
  items: readonly SequenceHeadersPick<K>[]
  onPick: (key: K) => void
}) {
  return (
    <MenuButton
      icon={icon}
      label={label}
      description={description}
      tooltip={TIP_RIGHT}
      variant="header"
      acts
      disabled={items.length === 0}
      rowCount={items.length}
      opensOnClick
      // A menu opens from two rows: one file offered, the press takes it.
      onAct={() => items[0] && onPick(items[0].key)}
      rows={close =>
        renderMenuRows(
          items.map(item => ({
            key: item.key,
            label: item.label,
            picture: item.picture,
            tip: HINT_RIGHT(item.hint),
            onSelect: shut => {
              onPick(item.key)
              shut()
            },
          })),
          close,
        )
      }
    />
  )
}
