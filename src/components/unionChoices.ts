/**
 * One row per value of a union, labelled from the bundle, for the `SelectField` a panel draws its
 * choices with. Beside the field rather than in a panel: several build rows the same way. The
 * keys are composed at runtime, so a guard is what holds them rather than the compiler:
 * `src/dynamic-keys.i18n.test.ts`. A value listed there in none ships its raw key on screen.
 */
import type { TFunction } from 'i18next'
import type { SelectOption } from './SelectField'

export type Choices<T extends string> = {
  options: readonly SelectOption<T>[]
  /** What the value in hand does. A native list has nowhere to put a sentence per entry, so the
   *  row tips this one after its own (`ChoiceRow` when `explained`, or a row by hand). */
  hintOf: (value: T) => string
}

/** Where a union's words live, its separator included (`gui.fits.`, `quality.preset_`): one
 *  written without it compiles no more, rather than showing `gui.fitscover` raw on screen. */
export type KeyPrefix = `${string}.` | `${string}_`

/** Both halves at once, so the key prefix is written where the union is and nowhere else. */
export function choicesOf<T extends string>(
  values: readonly T[],
  prefix: KeyPrefix,
  t: TFunction,
): Choices<T> {
  return {
    options: values.map(value => ({ value, label: t(`${prefix}${value}`) })),
    hintOf: value => t(`${prefix}${value}Hint`),
  }
}
