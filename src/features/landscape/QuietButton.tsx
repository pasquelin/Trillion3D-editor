import type { ReactNode } from 'react'
import { Button, type ButtonProps } from '@/components/Button'
import { HINT_TOP } from '@/helpers/tooltip'

type QuietButtonProps = {
  /** What a press does, said while it can run. */
  hint: string
  /** Why it cannot run now, said instead of `hint`; null when it can. */
  why?: string | null
  /** It cannot run now, and `hint` says enough: a busy import, nothing to reset. */
  idle?: boolean
  variant?: ButtonProps['variant']
  onClick(): void
  children: ReactNode
}

/**
 * A button of the world tools (Landscape, Foliage) that a person can still hover while it cannot
 * run, so its tooltip says why; a press then does nothing.
 */
export function QuietButton({
  hint,
  why = null,
  idle = false,
  variant,
  onClick,
  children,
}: QuietButtonProps) {
  const off = idle || why !== null
  return (
    <Button
      variant={variant}
      aria-disabled={off}
      {...HINT_TOP(why ?? hint)}
      onClick={() => {
        if (!off) onClick()
      }}
    >
      {children}
    </Button>
  )
}
