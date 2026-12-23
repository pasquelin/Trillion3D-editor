import { Button } from './Button'
import { PropertyLine } from './PropertyLine'

export type ActionFieldProps = {
  label: string
  /** What the button says. */
  action: string
  /** Tooltip attributes already resolved, worn by the button: what it does, or why it waits. */
  hint?: Record<string, string>
  disabled?: boolean
  onAction: () => void
}

/** A property line whose control is a button: it holds no value, it does something. */
export function ActionField({ label, action, hint, disabled, onAction }: ActionFieldProps) {
  return (
    <PropertyLine label={label} root="div">
      <Button {...hint} className="w-full" disabled={disabled} onClick={onAction}>
        {action}
      </Button>
    </PropertyLine>
  )
}
