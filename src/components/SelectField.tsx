import { useId, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { cn } from '@/helpers/cn'
import { FieldColumns, FieldGlyph } from './FieldColumns'
import { greyed } from './fieldDisabled'
import { PropertyLine } from './PropertyLine'
import { ResetButton } from './ResetButton'
import { fieldHandle } from './scHandle'
import { Select } from './Select'
export type SelectOption<V extends string> = {
  value: V
  label: string
  disabled?: boolean
  group?: string
  /** What a choice says beyond its name, in its tooltip: why it is greyed. */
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
  actions?: ReactNode
  scId?: string
  className?: string
  /** Greyed, with no list opening; `hint` says what it waits on (`fieldDisabled`). */
  disabled?: boolean
  /** A Reset drawn after `actions`, as every field's; none drawn without it. */
  resettable?: boolean
  /** What puts the choice back; absent at its default, the Reset drawn inert, as while greyed. */
  onReset?: () => void
  /**
   * The glyph of each choice, where the select stands among asset fields: given, the row lays out
   * their columns (`FieldColumns`) — the glyph of the value held, the list kept to their width,
   * their tools' room kept empty. Asked of the value held, `null` when none is; the glyph is
   * drawn quiet while the list names no choice of it (none, one not offered, several at once).
   */
  glyphOf?: (value: V | null) => string | undefined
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

type SelectLayoutProps = Pick<
  SelectFieldProps<string>,
  'label' | 'layout' | 'hint' | 'actions' | 'className'
> & {
  id: string
  children: ReactNode
  /** The glyph's box, where the row lays out an asset field's columns; absent, it does not. */
  glyph?: ReactNode
}

function selectLayout({
  label,
  layout = 'row',
  hint,
  actions,
  className,
  id,
  children,
  glyph,
}: SelectLayoutProps) {
  const inner = (
    <>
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
        className={className}
      >
        {glyph === undefined ? children : <FieldColumns glyph={glyph}>{children}</FieldColumns>}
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
  actions,
  scId,
  className,
  disabled,
  resettable,
  onReset,
  glyphOf,
}: SelectFieldProps<V>) {
  const id = useId()
  const offered = value !== null && options.some(one => one.value === value)
  const unnamed = unnamedLabel !== undefined && !offered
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
  const children = selectControl(control)
  return selectLayout({
    label,
    layout,
    hint,
    actions: resettable ? (
      <>
        {actions}
        <ResetButton onReset={disabled ? undefined : onReset} />
      </>
    ) : (
      actions
    ),
    className,
    id,
    children,
    // The glyph of the value held, known or not offered; quiet while the list names no choice,
    // as an empty asset field's; greyed with the list.
    glyph: glyphOf && (
      <FieldGlyph icon={glyphOf(value)} quiet={!offered} className={greyed(!!disabled).className} />
    ),
  })
}
