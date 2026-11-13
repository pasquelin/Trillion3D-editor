import { useTranslation } from 'react-i18next'
import { choicesOf } from './unionChoices'
import { rowState } from './fieldDisabled'
import { SelectField } from './SelectField'

/**
 * A choice whose values do different things. A native list has nowhere to put a sentence per
 * entry, so the row's tooltip says what the row is, then what the value in hand does.
 */
export function ExplainedChoice<V extends string>({
  label,
  hint,
  value,
  values,
  waiting,
  prefix,
  onChange,
  scId,
  blocked,
}: {
  label: string
  hint: string
  value: V
  values: readonly V[]
  /** Values listed but not to be picked, yet or ever: the row's `hint` says why. */
  waiting?: readonly V[]
  /** Where the words live, its dot included: `gui.fits.` holds `cover` and `coverHint`. */
  prefix: string
  onChange: (value: V) => void
  scId: string
  blocked?: string
}) {
  const { t } = useTranslation()
  const choices = choicesOf(values, prefix, t)
  return (
    <SelectField<V>
      label={label}
      value={value}
      options={
        waiting
          ? choices.options.map(option => ({
              ...option,
              disabled: waiting.includes(option.value),
            }))
          : choices.options
      }
      {...rowState(`${hint} ${choices.hintOf(value)}`, blocked)}
      scId={scId}
      onChange={onChange}
    />
  )
}
