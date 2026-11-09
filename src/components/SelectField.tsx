import { mdiChevronDown } from '@mdi/js'
import {
  useCallback,
  useId,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { cn } from '@/helpers/cn'
import { HINT_LEFT, HINT_RIGHT } from '@/helpers/tooltip'
import { greyed } from './fieldDisabled'
import { Flyout } from './Flyout'
import { MenuRow } from './MenuRow'
import { PropertyLine } from './PropertyLine'
import { ResetButton } from './ResetButton'
import { fieldHandle } from './scHandle'
import { Select } from './Select'
import { Thumbnail } from './Thumbnail'
import { UiIcon } from './UiIcon'
export type SelectOption<V extends string> = {
  value: V
  label: string
  disabled?: boolean
  group?: string
  /**
   * What the choice looks like, beside its name. One choice with a picture turns the whole list
   * into a menu of rows (`SelectFieldMenu`): a native list draws words alone.
   */
  picture?: ReactNode
  /** What a cut name leaves out — a file's whole path — in the tooltip, on the row and the field. */
  tip?: string
}
export type SelectFieldProps<V extends string> = {
  label: string
  value: V | null
  options: readonly SelectOption<V>[]
  onChange: (value: V) => void
  unnamedLabel?: string
  layout?: 'row' | 'inline' | 'bar'
  hint?: Record<string, string>
  leading?: ReactNode
  actions?: ReactNode
  compactActions?: boolean
  scId?: string
  className?: string
  /** Greyed, with no list opening; `hint` says what it waits on (`fieldDisabled`). */
  disabled?: boolean
  /** A Reset drawn after `actions`, as every field's; none drawn without it. */
  resettable?: boolean
  /** What puts the choice back; absent at its default, the Reset drawn inert, as while greyed. */
  onReset?: () => void
}
/** What the select holds while the elements edited together disagree: « Multiple Values ». */
const UNNAMED = ''

type OptionRun<V extends string> = {
  group?: string
  run: SelectOption<V>[]
}
function runsOf<V extends string>(options: readonly SelectOption<V>[]): OptionRun<V>[] {
  if (options.every(one => one.group === undefined)) return [{ run: [...options] }]
  const runs: OptionRun<V>[] = []
  for (const option of options) {
    const last = runs[runs.length - 1]
    if (last && last.group === option.group) last.run.push(option)
    else runs.push({ group: option.group, run: [option] })
  }
  return runs
}

type SelectControlProps<V extends string> = Pick<
  SelectFieldProps<V>,
  | 'label'
  | 'value'
  | 'options'
  | 'onChange'
  | 'unnamedLabel'
  | 'layout'
  | 'hint'
  | 'scId'
  | 'disabled'
> & { id: string; unnamed: boolean; named: boolean }

/** A native list opens on the press and on the keys: both refused, the Tab that leaves it kept. */
const keepShut = {
  onMouseDown: (event: MouseEvent) => event.preventDefault(),
  onKeyDown: (event: KeyboardEvent) => {
    if (event.key !== 'Tab') event.preventDefault()
  },
}

function selectOptions<V extends string>(options: readonly SelectOption<V>[]) {
  return runsOf(options).map(({ group, run }, index) => {
    const entries = run.map(option => (
      <option key={option.value} value={option.value} disabled={option.disabled} title={option.tip}>
        {option.label}
      </option>
    ))
    return group === undefined ? (
      entries
    ) : (
      <optgroup key={`${index}:${group}`} label={group}>
        {entries}
      </optgroup>
    )
  })
}

function selectControl<V extends string>({
  id,
  label,
  value,
  options,
  onChange,
  unnamedLabel,
  layout = 'row',
  hint,
  scId,
  unnamed,
  named,
  disabled,
}: SelectControlProps<V>) {
  const grey = greyed(!!disabled, hint)
  return (
    <Select
      id={id}
      aria-label={named ? undefined : label}
      data-sc={scId && fieldHandle(scId)}
      value={unnamed ? UNNAMED : (value ?? UNNAMED)}
      onChange={event => {
        if (disabled) return
        const picked = options.find(option => option.value === event.target.value)
        if (picked) onChange(picked.value)
      }}
      // In a row the explanation is worn by the row itself, name included (`selectLayout`).
      {...(layout === 'row' ? undefined : hint)}
      {...grey}
      {...(disabled ? keepShut : undefined)}
      // The skin is `Select`'s, text size included: daisyUI writes `font-size` on the control
      // itself, so a step set on the box here would be overwritten rather than inherited. What
      // is left is the room the layout gives it, and the ink a bar reads while nothing is chosen.
      className={cn(
        'flex min-w-0 flex-1',
        layout === 'bar' && !value && 'text-muted',
        grey.className,
      )}
    >
      {unnamed && (
        <option value={UNNAMED} disabled>
          {unnamedLabel}
        </option>
      )}
      {selectOptions(options)}
    </Select>
  )
}

/**
 * The list of a field whose choices have pictures, drawn as `Select` draws its box, which it dresses
 * the same way: daisyUI's skin, the chevron pinned to the box. Under the field and of its width, as
 * a `<select>` opens (`under`), with the rows and the keyboard every menu of the studio has.
 * A choice without a picture keeps the column, its frame empty: the names line up.
 */
function SelectFieldMenu<V extends string>({
  id,
  label,
  value,
  options,
  onChange,
  unnamedLabel,
  layout = 'row',
  hint,
  scId,
  named,
  disabled,
}: SelectControlProps<V>) {
  const grey = greyed(!!disabled, hint)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const close = useCallback(() => setAnchor(null), [])
  const chosen = options.find(option => option.value === value)
  const tip = chosen?.tip ? HINT_LEFT(chosen.tip) : layout === 'row' ? undefined : hint
  return (
    <span
      className={cn('text-text relative inline-flex min-w-0 flex-1 items-center', grey.className)}
    >
      <button
        id={id}
        type="button"
        aria-label={named ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        data-sc={scId && fieldHandle(scId)}
        {...tip}
        {...grey}
        className="select select-sm w-full bg-none text-inherit"
        onClick={event => {
          if (disabled) return
          const box = event.currentTarget
          setAnchor(open => (open ? null : box))
        }}
      >
        <span className="truncate">{chosen?.label ?? unnamedLabel}</span>
      </button>
      <UiIcon
        path={mdiChevronDown}
        size={12}
        className="text-muted pointer-events-none absolute end-3"
      />
      {anchor && (
        <Flyout anchor={anchor} placement="under" role="menu" onDismiss={close} onKeyClose={close}>
          {options.map(option => (
            <MenuRow
              key={option.value}
              label={option.label}
              picture={option.picture ?? <Thumbnail />}
              disabled={option.disabled}
              tick="one-of"
              checked={option.value === value}
              tip={option.tip ? HINT_RIGHT(option.tip) : {}}
              onSelect={() => {
                onChange(option.value)
                close()
              }}
            />
          ))}
        </Flyout>
      )}
    </span>
  )
}

type SelectLayoutProps = Pick<
  SelectFieldProps<string>,
  'label' | 'layout' | 'hint' | 'leading' | 'actions' | 'compactActions' | 'className'
> & { id: string; children: ReactNode }

function selectLayout({
  label,
  layout = 'row',
  hint,
  leading,
  actions,
  compactActions,
  className,
  id,
  children,
}: SelectLayoutProps) {
  const inner = (
    <>
      {leading}
      {children}
      {actions}
    </>
  )
  if (layout === 'row')
    return (
      <PropertyLine
        label={label}
        root="div"
        htmlFor={id}
        nameProps={{ as: 'label' }}
        hint={hint}
        actions={actions}
        compactActions={compactActions}
        className={className}
      >
        {leading}
        {children}
      </PropertyLine>
    )
  if (layout === 'inline')
    return (
      <PropertyLine label={label} root="div" name="none" actions={false} className={className}>
        {inner}
      </PropertyLine>
    )
  return <div className={cn('flex min-w-0 items-center', className)}>{inner}</div>
}
export function SelectField<V extends string>({
  label,
  value,
  options,
  onChange,
  unnamedLabel,
  layout = 'row',
  hint,
  leading,
  actions,
  compactActions,
  scId,
  className,
  disabled,
  resettable,
  onReset,
}: SelectFieldProps<V>) {
  const id = useId()
  const unnamed =
    unnamedLabel !== undefined && (value === null || !options.some(one => one.value === value))
  const named = layout === 'row'
  const control = {
    label,
    value,
    options,
    onChange,
    unnamedLabel,
    layout,
    hint,
    scId,
    id,
    unnamed,
    named,
    disabled,
  }
  const children = options.some(option => option.picture !== undefined) ? (
    <SelectFieldMenu {...control} />
  ) : (
    selectControl(control)
  )
  return selectLayout({
    label,
    layout,
    hint,
    leading,
    actions: resettable ? (
      <>
        {actions}
        <ResetButton onReset={disabled ? undefined : onReset} />
      </>
    ) : (
      actions
    ),
    compactActions,
    className,
    id,
    children,
  })
}
