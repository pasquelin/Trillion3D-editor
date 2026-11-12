import { useContext, type ElementType, type ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { FieldActions } from './FieldActions'
import { FieldAlert } from './FieldAlert'
import { PROPERTY_SHOWN, PropertyFilter, PropertyMatch, usePropertyShown } from './propertyFilter'
import { PropertyLabel, type PropertyLabelProps } from './PropertyLabel'
import { FIELD_ROW } from './styles'

export type PropertyLineProps = {
  label: string
  /**
   * NEVER inferred, and that is the whole point: a bound `<label>` focuses what it names, so a
   * scrubbed field would end every drag in edit mode. Four fields say `div`, each for its own
   * reason — the drag, two inputs under one name, a thumbnail standing between name and control.
   */
  root: 'label' | 'div'
  /** Binds by id rather than by wrapping, where something stands between the name and the control. */
  htmlFor?: string
  /** `column` is the shared gauge; `none` drops it — a vector's axis, a bar select. */
  name?: 'column' | 'none'
  /** What the name carries where it is a fold or a scrub, handed straight to `PropertyLabel`. */
  nameProps?: Omit<PropertyLabelProps, 'label' | 'htmlFor'>
  /** Tooltip attributes already resolved, worn by the NAME: the explanation is asked of the word
   *  that names the field, never of the whole line. A line without a name column wears it. */
  hint?: Record<string, string>
  children: ReactNode
  /** The end column, kept whether it is drawn into or not. `false` for a line that ends none. */
  actions?: ReactNode | false
  className?: string
  /** Why what the line holds is not taken, said under it; a filter hides both together. */
  alert?: string
  /** The alert's id, which the line's control names in `aria-describedby`. */
  alertId?: string
}

/**
 * The shell of one property line: the shared name column, the control, and the room every line
 * keeps at its end.
 *
 * Written once because nine files wrote it out by hand, and a guard had to read their SOURCE to
 * check they all wrote the same thing. It is a shell and never an engine — no value, no change,
 * no handle passes through here: four incompatible ways of owning a value live above it.
 */
export function PropertyLine({
  label,
  root,
  htmlFor,
  name = 'column',
  nameProps,
  hint,
  children,
  actions,
  className,
  alert,
  alertId,
}: PropertyLineProps) {
  const Root: ElementType = root
  const filtering = useContext(PropertyFilter) !== null
  // Hooks above the early return: a filter typed then cleared must not change their order.
  const shown = usePropertyShown(label)
  if (!shown) return null

  const line = (
    <Root
      className={cn(FIELD_ROW, className)}
      {...(filtering ? { [PROPERTY_SHOWN]: '' } : undefined)}
      {...(name === 'column' ? undefined : hint)}
    >
      {name === 'column' && (
        <PropertyLabel label={label} htmlFor={htmlFor} hint={hint} {...nameProps} />
      )}
      <PropertyMatch label={label}>{children}</PropertyMatch>
      {actions !== false && <FieldActions>{actions}</FieldActions>}
    </Root>
  )
  // The same tree with or without it: a row holding its focus is never mounted again.
  return (
    <>
      {line}
      {alert && <FieldAlert id={alertId}>{alert}</FieldAlert>}
    </>
  )
}
