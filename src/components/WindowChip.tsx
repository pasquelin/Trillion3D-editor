import { cn } from '@/helpers/cn'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import type { ChipProps } from './Chip'
import { windowControl } from './windowStyles'

/** `Chip`'s contract, without the kind glyph no window's chip carries. */
export type WindowChipProps = Omit<ChipProps, 'icon' | 'ink'>

/**
 * `Chip`'s counterpart for the windows that are NOT docks — the usage period, first of them.
 *
 * Same role, deliberately not the same component: this one is painted by `windowControl` and
 * speaks DaisyUI's tokens, `Chip` speaks the studio's. Folding them into one and choosing by a
 * prop would make every caller answer a question its own address already answers.
 */
export function WindowChip({
  label,
  hint,
  selected,
  tip = HINT_BOTTOM,
  className,
  ...rest
}: WindowChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      {...tip(hint)}
      className={cn(windowControl(selected), 'justify-center px-2.5 font-normal', className)}
      {...rest}
    >
      {label}
    </button>
  )
}
