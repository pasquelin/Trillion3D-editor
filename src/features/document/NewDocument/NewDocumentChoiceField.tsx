import { greyed } from '@/components/fieldDisabled'
import { Radio } from '@/components/Radio'
import { WINDOW_HELP, WINDOW_ROW } from '@/components/windowStyles'
import { cn } from '@/helpers/cn'
import { HINT_TOP } from '@/helpers/tooltip'

/** One answer of a question the « Nouveau document » window asks: already translated. */
export type NewDocumentChoice<V extends string> = {
  value: V
  label: string
  hint: string
  /** Why it cannot be chosen now, already worded (rule 9): greyed, taking no choice. */
  refused?: string
}

type NewDocumentChoiceFieldProps<V extends string> = {
  /** The radios' group, which their handles are named after: `<name>.<value>`. */
  name: string
  legend: string
  choices: readonly NewDocumentChoice<V>[]
  value: V
  onChange: (value: V) => void
}

/**
 * A question the « Nouveau document » window asks beside the name and the starting point — where a
 * project lives, which scene a sequence works with —, as the radio rows of ADS's choice lists
 * (`AiChoiceRow`): each answer with what it does under it, dimmed where it cannot be chosen now.
 * Through `aria-disabled` and not the radio's own `disabled`: the row has to be able to say why.
 */
export function NewDocumentChoiceField<V extends string>({
  name,
  legend,
  choices,
  value,
  onChange,
}: NewDocumentChoiceFieldProps<V>) {
  return (
    <fieldset className="m-0 flex flex-col gap-1.5 border-none p-0">
      <legend className="text-muted mb-1.5 p-0 text-xs">{legend}</legend>
      <ul className="m-0 flex list-none flex-col p-0">
        {choices.map(choice => {
          const grey = greyed(choice.refused !== undefined)
          return (
            <li key={choice.value} className={WINDOW_ROW}>
              <label
                className={cn('flex flex-1 items-start gap-2', grey.className)}
                {...(choice.refused ? HINT_TOP(choice.refused) : undefined)}
              >
                <Radio
                  name={name}
                  data-sc={`${name}.${choice.value}`}
                  className="mt-0.5"
                  checked={value === choice.value}
                  aria-disabled={grey['aria-disabled']}
                  onChange={() => {
                    if (choice.refused === undefined) onChange(choice.value)
                  }}
                />
                <span className="flex flex-col text-xs">
                  <span>{choice.label}</span>
                  <span className={WINDOW_HELP}>{choice.hint}</span>
                </span>
              </label>
            </li>
          )
        })}
      </ul>
    </fieldset>
  )
}
