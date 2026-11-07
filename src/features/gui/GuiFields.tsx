import { useTranslation } from 'react-i18next'
import type { UiEdges, UiSize, UiSizing } from '@shared/domain/ui'
import { NumberField } from '@/components/NumberField'
import { PropertyLine } from '@/components/PropertyLine'
import { SelectField } from '@/components/SelectField'
import { EDIT_GESTURE } from '@/core/gesture'
import { tipOf } from '@/components/fieldDisabled'
import { choicesOf } from '@/features/shell/unionChoices'
import { HINT_LEFT } from '@/helpers/tooltip'

/**
 * The interface's own field kinds, over the studio's fields and drawn as the VectorField draws
 * its axes inline: four edges, a width and a height, a sizing, a choice that explains itself. Each
 * takes `blocked`, the sentence of a row that waits: greyed, no change taken, its tooltip on it.
 */

const EDGES = ['top', 'right', 'bottom', 'left'] satisfies (keyof UiEdges)[]

export function EdgesRow({
  label,
  hint,
  value,
  min,
  onChange,
  scId,
  blocked,
}: {
  label: string
  hint: string
  value: UiEdges
  /** A padding stops at zero, where a browser refuses a negative one; a margin does not. */
  min?: number
  onChange: (value: UiEdges) => void
  scId: string
  blocked?: string
}) {
  const { t } = useTranslation()
  const tip = tipOf(hint, blocked)
  return (
    <PropertyLine label={label} root="div" hint={tip}>
      <div className="grid min-w-0 flex-1 grid-cols-4 gap-2">
        {EDGES.map(edge => (
          <NumberField
            {...EDIT_GESTURE}
            key={edge}
            layout="inline"
            label={t(`gui.edges.${edge}`)}
            value={value[edge]}
            disabled={blocked !== undefined}
            hint={blocked === undefined ? undefined : tip}
            min={min}
            step={1}
            scId={`${scId}.${edge}`}
            onChange={next => onChange({ ...value, [edge]: next })}
          />
        ))}
      </div>
    </PropertyLine>
  )
}

export function SizeRow({
  label,
  hint,
  value,
  onChange,
  scId,
  blocked,
}: {
  label: string
  hint: string
  value: UiSize
  onChange: (value: UiSize) => void
  scId: string
  /** Axis by axis: a parent that stretches sets one of the two and leaves the other. */
  blocked?: { width?: string; height?: string }
}) {
  const { t } = useTranslation()
  return (
    <PropertyLine label={label} root="div" hint={HINT_LEFT(hint)}>
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
        {(['width', 'height'] satisfies (keyof UiSize)[]).map(axis => (
          <NumberField
            {...EDIT_GESTURE}
            key={axis}
            layout="inline"
            label={t(`gui.axes.${axis}`)}
            value={value[axis]}
            disabled={blocked?.[axis] !== undefined}
            hint={blocked?.[axis] === undefined ? undefined : tipOf(hint, blocked[axis])}
            min={0}
            step={1}
            scId={`${scId}.${axis}`}
            onChange={next => onChange({ ...value, [axis]: next })}
          />
        ))}
      </div>
    </PropertyLine>
  )
}

/**
 * A choice whose values do different things. A native list has nowhere to put a sentence per
 * entry, so the row's tooltip says what the row is, then what the value in hand does.
 */
export function ExplainedChoice<V extends string>({
  label,
  hint,
  value,
  values,
  waiting,
  prefix,
  onChange,
  scId,
  blocked,
}: {
  label: string
  hint: string
  value: V
  values: readonly V[]
  /** Values listed but not to be picked yet: the row's `hint` says what they wait on. */
  waiting?: readonly V[]
  /** Where the words live, its dot included: `gui.fits.` holds `cover` and `coverHint`. */
  prefix: string
  onChange: (value: V) => void
  scId: string
  blocked?: string
}) {
  const { t } = useTranslation()
  const choices = choicesOf(values, prefix, t)
  return (
    <SelectField<V>
      label={label}
      value={value}
      options={choices.options.map(option => ({
        ...option,
        disabled: waiting?.includes(option.value),
      }))}
      hint={tipOf(`${hint} ${choices.hintOf(value)}`, blocked)}
      disabled={blocked !== undefined}
      scId={scId}
      onChange={onChange}
    />
  )
}

type SizingChoice = 'auto' | 'stretch' | 'px' | 'percent'

const SIZINGS = ['auto', 'stretch', 'px', 'percent'] satisfies SizingChoice[]

const choiceOf = (sizing: UiSizing): SizingChoice =>
  sizing.mode === 'fixed' ? sizing.length.unit : sizing.mode

/** How far an element reaches along one axis: as its content asks, all the room, or a length. */
export function SizingRow({
  label,
  hint,
  value,
  room,
  onChange,
  scId,
  blocked,
}: {
  label: string
  hint: string
  value: UiSizing
  /** What a switch to a length starts from: the size the element has now. */
  room: number
  onChange: (value: UiSizing) => void
  scId: string
  blocked?: string
}) {
  const { t } = useTranslation()
  const choice = choiceOf(value)
  const choose = (next: SizingChoice) => {
    if (next === 'auto' || next === 'stretch') return onChange({ mode: next })
    const start = next === 'percent' ? 100 : Math.round(room)
    onChange({ mode: 'fixed', length: { unit: next, value: start } })
  }
  const percent = value.mode === 'fixed' && value.length.unit === 'percent'
  return (
    <>
      <ExplainedChoice<SizingChoice>
        label={label}
        hint={hint}
        value={choice}
        values={SIZINGS}
        prefix="gui.sizings."
        scId={scId}
        onChange={choose}
        blocked={blocked}
      />
      {value.mode === 'fixed' && (
        <NumberField
          {...EDIT_GESTURE}
          label={t(percent ? 'gui.percent' : 'gui.pixels', { name: label })}
          hint={tipOf(t(percent ? 'gui.percentHint' : 'gui.pixelsHint'), blocked)}
          disabled={blocked !== undefined}
          value={value.length.value}
          min={0}
          step={1}
          scId={`${scId}.value`}
          onChange={next => onChange({ mode: 'fixed', length: { ...value.length, value: next } })}
        />
      )}
    </>
  )
}
