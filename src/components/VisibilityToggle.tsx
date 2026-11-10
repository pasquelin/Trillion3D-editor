import { mdiEye, mdiEyeOffOutline } from '@mdi/js'
import { ToolButton } from '@/components/ToolButton'
import { TIP_RIGHT } from '@/helpers/tooltip'
import { ROW_CONTROL_GUARDS } from './rowControlGuards'

export type VisibilityToggleProps = {
  visible: boolean
  label: string
  description?: string
  onToggle: () => void
}

/**
 * The eye that hides a row's subject, wherever the row lives, its presses kept from the row
 * (`ROW_CONTROL_GUARDS`).
 */
export function VisibilityToggle({ visible, label, description, onToggle }: VisibilityToggleProps) {
  return (
    <ToolButton
      icon={visible ? mdiEye : mdiEyeOffOutline}
      label={label}
      description={description}
      tooltip={TIP_RIGHT}
      variant="row"
      // Announced, not painted: the icon is the whole of what a sighted eye reads here and a
      // screen reader hears none of it — see `ToolButton.told`.
      told={visible}
      {...ROW_CONTROL_GUARDS}
      onClick={event => {
        ROW_CONTROL_GUARDS.onClick(event)
        onToggle()
      }}
    />
  )
}
