import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EDIT_GESTURE } from '@/core/gesture'
import type { JsonValue } from '@/model/level'
import { parsedJson } from '@shared/text'
import { TextField, type TextFieldProps } from './TextField'

/**
 * What is typed; whether it reads as no JSON; and the texts of the value it accepts as its own:
 * first the one held now, then those sent since that are still on their way. A value outside them
 * was set from elsewhere — an agent, an undo, a reset — and wins.
 */
type Draft = { text: string; refused: boolean; own: readonly string[] }

const textOf = (value: unknown): string => (value === undefined ? '' : JSON.stringify(value))

/**
 * A value no other row draws — a list, a record — written as JSON. What is typed stays a draft
 * until it reads as JSON, then is sent whole; a draft that never does stays, said refused under
 * the field, until it does or the value changes from elsewhere. A visit is one undo step.
 */
export function JsonField({
  value,
  onChange,
  mixed,
  ...row
}: Omit<TextFieldProps, 'value' | 'onChange' | 'onGestureStart' | 'onGestureEnd' | 'invalid'> & {
  value: unknown
  onChange: (value: JsonValue) => void
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<Draft | null>(null)
  const held = textOf(value)
  // The value moved on: to a text the draft sent, kept from there; to any other, the draft goes.
  const at = draft ? draft.own.indexOf(held) : -1
  if (draft && at !== 0) setDraft(at < 0 ? null : { ...draft, own: draft.own.slice(at) })
  const live = at < 0 ? null : draft
  return (
    <TextField
      {...row}
      {...EDIT_GESTURE}
      value={live?.text ?? held}
      mixed={mixed && !live}
      invalid={live?.refused ? t('errors.notJson') : undefined}
      onGestureEnd={() => {
        if (!live?.refused) setDraft(null)
        EDIT_GESTURE.onGestureEnd()
      }}
      onChange={text => {
        // `as`: what JSON reads as is a JSON value.
        const read = parsedJson(text) as JsonValue | undefined
        const own = live?.own ?? [held]
        const sent = read === undefined ? null : textOf(read)
        // The same value written another way (a space) is no change; over « Multiple Values », it
        // is one.
        const fresh = sent !== null && (mixed || sent !== own.at(-1))
        setDraft({ text, refused: read === undefined, own: fresh ? [...own, sent] : own })
        if (fresh && read !== undefined) onChange(read)
      }}
    />
  )
}
