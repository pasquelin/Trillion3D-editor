import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { HINT_RIGHT, TIP_BOTTOM } from '@/helpers/tooltip'

/** The « add » button of a section's head: one menu row per type the section can add. */
export function TypeAddMenu<T extends string>({
  icon,
  label,
  description,
  types,
  rowLabel,
  rowHint,
  rowIcon,
  onAdd,
}: {
  icon: string
  label: string
  description: string
  types: readonly T[]
  rowLabel: (type: T) => string
  rowHint: (type: T) => string
  rowIcon?: string
  onAdd: (type: T) => void
}) {
  return (
    <MenuButton
      icon={icon}
      label={label}
      description={description}
      tooltip={TIP_BOTTOM}
      variant="header"
      rowCount={types.length}
      opensOnClick
      rows={close =>
        types.map(type => (
          <MenuRow
            key={type}
            label={rowLabel(type)}
            icon={rowIcon}
            tip={HINT_RIGHT(rowHint(type))}
            onSelect={() => {
              onAdd(type)
              close()
            }}
          />
        ))
      }
    />
  )
}
