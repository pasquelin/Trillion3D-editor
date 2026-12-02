import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { cn } from '@/helpers/cn'
import { withoutTip, type TooltipFactory } from '@/helpers/tooltip'
import { BUTTON_BASE, BUTTON_PRESS, SELECT_BOX, TONE_TEXT, type StatusTone } from './styles'
import { UiIcon } from './UiIcon'

/**
 * A tool of a bar, a title row or a list's row is a bare glyph on what it belongs to, lit under
 * the pointer: that is the bar's own language. Unavailable, it keeps no lit fill.
 */
const BARE = cn(BUTTON_BASE, 'bg-transparent hover:bg-elevated aria-disabled:hover:bg-transparent')

/**
 * Where a tool stands, and so what box it is drawn in. `field`: a tool of a field's row (← 🔍 ↗ of
 * a file field, and its « ⋯ »), in the list's own `SELECT_BOX`, square at `--sc-control` with the
 * border inside, so `--sc-field-tools` still holds them exactly; `px-0` drops the room the list
 * keeps for its chevron, so the glyph sits in the middle.
 */
const HOSTS = {
  bar: { box: cn(BARE, 'size-(--sc-control)'), glyph: 16 },
  header: { box: cn(BARE, 'size-(--sc-control)'), glyph: 14 },
  row: { box: cn(BARE, 'size-(--sc-control-inline)'), glyph: 14 },
  field: { box: cn(BUTTON_PRESS, SELECT_BOX, 'size-(--sc-control) px-0'), glyph: 14 },
}
export type ToolButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'aria-label' | 'aria-pressed' | 'children' | 'title'
> & {
  icon?: string
  label: string
  description?: string
  tooltip: TooltipFactory
  tipHidden?: boolean
  shortcut?: string | false
  active?: boolean
  acts?: boolean
  told?: boolean
  accented?: boolean
  tone?: StatusTone
  variant?: keyof typeof HOSTS
  iconSize?: number
  children?: ReactNode
  ref?: Ref<HTMLButtonElement>
}

function toolButtonClass({
  icon,
  children,
  variant = 'bar',
  tone,
  disabled,
  active,
  accented,
  className,
}: Pick<
  ToolButtonProps,
  'icon' | 'children' | 'variant' | 'tone' | 'disabled' | 'active' | 'accented' | 'className'
>): string {
  return cn(
    HOSTS[variant].box,
    icon !== undefined && children !== undefined && 'gap-1.5',
    'text-muted shrink-0',
    // Unavailable through `aria-disabled`, not `disabled`: a disabled button gets no hover, so
    // its tooltip, the one place that says why it is greyed, never showed.
    'aria-disabled:cursor-not-allowed aria-disabled:opacity-40',
    tone && !disabled ? TONE_TEXT[tone] : 'hover:text-text',
    active && 'bg-elevated text-text',
    accented && 'bg-accent hover:bg-accent text-accent-content',
    className,
  )
}
export function ToolButton({
  icon,
  label,
  description,
  tooltip,
  tipHidden,
  shortcut,
  active,
  acts,
  told,
  accented,
  tone,
  variant = 'bar',
  disabled,
  className,
  iconSize,
  children,
  ref,
  ...rest
}: ToolButtonProps) {
  const named = tooltip(label, shortcut, description)
  const naming = tipHidden ? withoutTip(named) : named
  return (
    <button
      type="button"
      ref={ref}
      aria-pressed={acts ? undefined : (told ?? active)}
      aria-disabled={disabled || undefined}
      className={toolButtonClass({
        icon,
        children,
        variant,
        tone,
        disabled,
        active,
        accented,
        className,
      })}
      {...naming}
      {...rest}
      onClick={disabled ? undefined : rest.onClick}
    >
      {icon !== undefined && <UiIcon path={icon} size={iconSize ?? HOSTS[variant].glyph} />}
      {children}
    </button>
  )
}
