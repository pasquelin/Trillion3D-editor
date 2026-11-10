import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'

/** The name a header line starts with; `muted` for a track under its actor. */
export function SequenceHeaderTitle({
  muted,
  hint,
  children,
}: {
  muted?: boolean
  /** Tooltip attributes already resolved. */
  hint?: Record<string, string>
  children: ReactNode
}) {
  return (
    <span
      className={cn(muted ? 'text-muted' : 'text-text', 'text-tiny min-w-0 truncate')}
      {...hint}
    >
      {children}
    </span>
  )
}

/** The buttons a header line ends with, side by side. */
export function SequenceHeaderCell({ children }: { children: ReactNode }) {
  return <div className="flex items-center gap-0.5">{children}</div>
}
