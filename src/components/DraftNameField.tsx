import { useState, type ReactNode } from 'react'
import { Input } from '@/components/Input'
import { PropertyLine } from '@/components/PropertyLine'

/**
 * A name, taken on Enter or when the field is left: half a name is no rename. Refused, the field
 * gives back the name that stands. Its caller keys it by the name, so a rename remounts it.
 */
export function DraftNameField({
  label,
  hint,
  value,
  scId,
  actions,
  className,
  onCommit,
}: {
  label: string
  hint: Record<string, string>
  value: string
  scId: string
  actions?: ReactNode
  className?: string
  /** Whether the name was taken; false puts the standing name back. */
  onCommit: (name: string) => boolean | Promise<boolean>
}) {
  const [draft, setDraft] = useState(value)
  const commit = async () => {
    if (draft !== value && !(await onCommit(draft))) setDraft(value)
  }
  return (
    <PropertyLine label={label} root="label" className={className} hint={hint} actions={actions}>
      <Input
        type="text"
        value={draft}
        data-sc={scId}
        onChange={event => setDraft(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={event => {
          if (event.key === 'Enter') void commit()
        }}
        className="flex-1"
      />
    </PropertyLine>
  )
}
