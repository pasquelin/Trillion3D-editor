import { mdiChevronDown, mdiChevronRight } from '@mdi/js'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/helpers/cn'
import { HINT_LEFT } from '@/helpers/tooltip'
import { FieldActions } from './FieldActions'
import { greyed, tipOf } from './fieldDisabled'
import { PROPERTY_SHOWN, usePropertyFiltering, usePropertyShown } from './propertyFilter'
import { sectionHandle } from './scHandle'
import { Toggle } from './Toggle'
import { UiIcon } from './UiIcon'

/** A section's side inset: none for one standing in another's body, lined up with its rows. */
export const sectionInset = (nested: boolean): string => (nested ? 'px-0' : 'px-2')

/** The switch of a section whose rows are one thing that is on or off: a part of the sky, say. */
export type SectionEnable = {
  on: boolean
  onChange: (on: boolean) => void
  /** Already translated: what the switch turns on, its tooltip. */
  hint: string
  /** Already translated: what to turn on first. Set, the switch is greyed and takes no change. */
  blocked?: string
}

export type PropertySectionHeadProps = {
  title: string
  open: boolean
  toggle: () => void
  /** Beside the fold, never inside it: a button within a button is not markup a browser keeps. */
  actions?: ReactNode
  /**
   * In the title row whether folded or not, so a reader sees what is on without unfolding, and
   * beside the fold like `actions`: flipping it never folds the section.
   */
  enable?: SectionEnable
  /**
   * On a plate the section IS its own edge, and its head carries none of the inset its body
   * has: the end column then hung its bin one pixel from that border. The body's own inset,
   * exactly — more, and the bin leaves the column every reset under it stands in.
   */
  plate?: boolean
  /** Standing in another section's body: no inset, so it lines up with the rows around it. */
  nested?: boolean
  /**
   * A short value read at the end of the heading, folded or not, in plain case: what the section
   * stands at (« 100 m »), so a list of folded sections reads without opening any.
   */
  aside?: string
  scId?: string
}

/**
 * The line a titled group of properties folds by.
 *
 * 🛑 The fold sits INSIDE a heading, which is how a reader jumps between sections rather than
 * tabbing through every control. The eight surfaces that merged into `PropertySection` drew an
 * `<h3>` before they folded, and would have lost that navigation silently.
 */
export function PropertySectionHead({
  title,
  open,
  toggle,
  actions,
  enable,
  plate,
  nested = false,
  aside,
  scId,
}: PropertySectionHeadProps) {
  const { t } = useTranslation()
  // The Details search keeps a section whose title answers, even one whose switch is off and so
  // draws no row to answer it.
  const filtering = usePropertyFiltering()
  const answers = usePropertyShown(title)

  return (
    <div
      className={cn('flex items-center', plate && 'pe-2')}
      {...(filtering && answers ? { [PROPERTY_SHOWN]: '' } : undefined)}
    >
      <h3 className="m-0 min-w-0 flex-1 font-normal text-inherit">
        <button
          type="button"
          aria-expanded={open}
          data-sc={scId && sectionHandle(scId)}
          {...HINT_LEFT(t(open ? 'inspector.sectionFoldHint' : 'inspector.sectionUnfoldHint'))}
          onClick={toggle}
          className={cn(
            'text-text flex h-(--sc-control) w-full cursor-pointer items-center gap-2',
            'text-tiny border-none bg-transparent text-start font-medium tracking-wide uppercase',
            sectionInset(nested),
          )}
        >
          <UiIcon path={open ? mdiChevronDown : mdiChevronRight} size={14} />
          {title}
        </button>
      </h3>
      {aside && (
        <span
          className={cn('text-muted shrink-0 text-xs', !(open && actions) && !enable && 'pe-2')}
        >
          {aside}
        </span>
      )}
      {enable && (
        <SectionSwitch title={title} enable={enable} flush={plate || nested} scId={scId} />
      )}
      {/* Only while unfolded: a button acting on rows nobody can see is a press with no reading.
          `FieldActions` rather than a box of its own — the end column of a property line and the
          end of its heading answer to one gauge. */}
      {open && actions && <FieldActions>{actions}</FieldActions>}
    </div>
  )
}

/**
 * A section's own switch, named by its title for a screen reader. Greyed while it waits on
 * something else (rule 9): its tooltip says what to turn on, then what it does.
 */
function SectionSwitch({
  title,
  enable,
  flush,
  scId,
}: {
  title: string
  enable: SectionEnable
  /** On a plate or nested, the head's end is already where rows end: no inset of its own. */
  flush?: boolean
  scId?: string
}) {
  const blocked = enable.blocked !== undefined
  const tip = tipOf(enable.hint, enable.blocked)
  return (
    <span className={cn('flex shrink-0 items-center', !flush && 'pe-2')}>
      <Toggle
        role="switch"
        aria-label={title}
        data-sc={scId && `${scId}.on`}
        checked={enable.on}
        {...tip}
        {...greyed(blocked)}
        onChange={event => {
          if (!blocked) enable.onChange(event.target.checked)
        }}
      />
    </span>
  )
}
