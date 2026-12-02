import type { ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { HINT_LEFT, HINT_RIGHT } from '@/helpers/tooltip'
import { windowFieldHandle } from '../scHandle'
import { windowChoice } from '../windowStyles'

export type WindowNavItemProps = {
  /** The one the pane is showing. Said as `aria-current`, which is what a column answers to. */
  active: boolean
  /**
   * What picking it does, already translated. The entry's own words are on screen, so the
   * sentence explains instead of repeating — and no `aria-label` is set over it (WCAG SC 2.5.3).
   */
  hint: string
  onSelect: () => void
  /**
   * Offered but not available — a kind of document with no project to write it into. Dimmed and
   * not hidden: a row that vanishes reads as a display fault, and the column would change length
   * under the eye of whoever opened a project.
   */
  disabled?: boolean
  /**
   * How deep in a tree of sections; `undefined` for a flat list, which is what leaves such a
   * list its own left padding. A number rather than a padding string: the indent is a gauge, and
   * a caller writing pixels would be right at exactly one density.
   */
  depth?: number
  /** The room the entry keeps around its words — each window spaces its column its own way. */
  className?: string
  /**
   * The entries under this one, where the column is a tree. It goes through the entry rather than
   * beside it because HTML says so: a list nested in a list belongs INSIDE the item it hangs from,
   * and a reader walking a column otherwise counts a level the sections do not have.
   */
  nested?: ReactNode
  /** The handle a script drives it by, where the entry stands for one thing of the project. */
  scId?: string
  /**
   * Where the hint opens: away from the window's edge the column stands against. Rightwards by
   * default, for a column on the left; leftwards for one on the right, which would push it off.
   */
  hintSide?: 'right' | 'left'
  children: ReactNode
}

/**
 * One entry of that list. The shape was written three times — settings sections, usage sections,
 * manual chapters — each with the same `li`, the same button, and the same two classes over
 * `windowChoice`. What genuinely differed was the spacing, which stays with the caller.
 *
 * The hint opens towards the room the column faces (`hintSide`): rightwards from a column against
 * the left edge, which most are, leftwards from one against the right — the empty centre's recent
 * documents, beside the template picked.
 */
export function WindowNavItem({
  active,
  hint,
  onSelect,
  disabled,
  depth,
  className,
  nested,
  scId,
  hintSide = 'right',
  children,
}: WindowNavItemProps) {
  return (
    <li>
      <button
        type="button"
        data-sc={windowFieldHandle(scId)}
        // Unavailable through `aria-disabled`, not `disabled`: a disabled button gets no hover, so
        // its hint, the one place that says why it is dimmed, never showed.
        aria-disabled={disabled || undefined}
        aria-current={active ? 'page' : undefined}
        {...(hintSide === 'left' ? HINT_LEFT : HINT_RIGHT)(hint)}
        onClick={disabled ? undefined : onSelect}
        style={
          depth === undefined ? undefined : { paddingLeft: `calc(var(--sc-indent) * ${depth + 1})` }
        }
        className={cn(
          windowChoice(active),
          // What `windowChoice` writes for `disabled:`, the same three.
          'aria-disabled:text-base-content/70 aria-disabled:cursor-not-allowed',
          'aria-disabled:hover:bg-transparent',
          'w-full text-start',
          className,
        )}
      >
        {children}
      </button>

      {nested}
    </li>
  )
}
