import { formatDecimal } from '@/helpers/format'
import { TIP_LEFT } from '@/helpers/tooltip'

/** How many decimals a panel can hold. Past this the number widens the panel it sits in. */
const DECIMALS = 2

/**
 * What the tooltip may spend. Not an `Intl` limit — it takes a hundred — but what a double is
 * worth: past this the digits are the ones the format invented. A value under `1e-20` therefore
 * reads `0` here, which no coordinate this studio holds ever is.
 */
const EXACT_DECIMALS = 20

/** A value as a slider row reads it — the rule a bar's summary of it follows too. */
export const readingOf = (value: number, language: string): string =>
  formatDecimal(value, language, { digits: DECIMALS })

/**
 * A slider row's value, cut to what the layout can hold, and the tooltip giving it whole.
 *
 * An angle in radians reads `0.5235987755982988`. Shown whole it pushed the inspector wider than
 * itself and gave the panel a horizontal scrollbar — for digits nobody reads. The exact value is
 * not lost: it rides in the tooltip, in the reader's language, and only when something was
 * actually cut, since a tooltip repeating what is already on screen is noise.
 */
export function readingWithTip(
  value: number,
  language: string,
): { shown: string; exact: string; tip: Record<string, string> | undefined } {
  const shown = readingOf(value, language)
  const exact = formatDecimal(value, language, { digits: EXACT_DECIMALS })
  return { shown, exact, tip: shown === exact ? undefined : TIP_LEFT(exact) }
}

/** The whole value as a field shows it to be typed over: every digit, no grouping. */
export const typingOf = (value: number, language: string): string =>
  formatDecimal(value === 0 ? 0 : value, language, { digits: EXACT_DECIMALS, grouped: false })
