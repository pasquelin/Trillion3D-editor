import { HINT_LEFT } from '@/helpers/tooltip'

/**
 * A field whose option waits on another one: greyed as a refused row is (`rowSkin`), on the control
 * alone, its name staying readable.
 */
export const FIELD_DISABLED = 'cursor-not-allowed opacity-40'

/**
 * What holds a track and its number, greyed together where the track cannot wear it: laid out as
 * the row they would otherwise sit in directly (`FIELD_ROW`).
 */
export const FIELD_CONTROLS = 'flex min-w-0 flex-1 items-center gap-2'

/**
 * Every row's tooltip is the sentence that explains it (`hint`), never its label again. A row that
 * waits on another option (`blocked`) is greyed and takes no change: its tooltip opens on what to
 * turn on first, then says what the row does. A reason is a whole sentence, its stop written in
 * its text in each language, so the hint after it never reads as its end.
 */
export const tipOf = (hint: string | undefined, blocked?: string) => {
  const said = [blocked, hint].filter(Boolean).join(' ')
  return said ? HINT_LEFT(said) : undefined
}

/**
 * A shared field's tooltip and grey at once, from its sentence and what it waits on (`tipOf`):
 * spread on the field, so every row greys by the same rule.
 */
export const rowState = (hint: string | undefined, blocked?: string) => ({
  hint: tipOf(hint, blocked),
  disabled: blocked !== undefined,
})

/** What `greyed` returns: attributes to spread, and the class to merge into the control's own. */
type Greyed = {
  'aria-disabled'?: true
  className?: string
  [attribute: string]: string | boolean | undefined
}

/**
 * What a control wears while it waits on another option, both halves at once: the attributes
 * (`aria-disabled` and not `disabled`, because a disabled control dispatches no pointer event and
 * the person pointing at it has to be able to read what to turn on first, plus the tooltip `hint`)
 * and the class (`FIELD_DISABLED`, to merge with `cn`). Nothing at all while it acts.
 */
export const greyed = (on: boolean, hint?: Record<string, string>): Greyed =>
  on ? { ...hint, 'aria-disabled': true, className: FIELD_DISABLED } : {}
