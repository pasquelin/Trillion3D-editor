import { useState } from 'react'
import { TextField } from '@/components/TextField'

export type NameFieldProps = {
  label: string
  value: string
  hint: Record<string, string>
  scId: string
  /** The new name, trimmed, once the field is left with one that differs. */
  onCommit: (name: string) => void
}

/**
 * A name typed in place and handed over on leaving, never per keystroke: a rename rewrites every
 * reference to the old name, and a half-typed one would be a name of its own.
 */
export function NameField({ label, value, hint, scId, onCommit }: NameFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <TextField
      label={label}
      value={draft ?? value}
      hint={hint}
      scId={scId}
      onChange={setDraft}
      onGestureEnd={() => {
        const typed = draft?.trim()
        setDraft(null)
        if (typed && typed !== value) onCommit(typed)
      }}
    />
  )
}
