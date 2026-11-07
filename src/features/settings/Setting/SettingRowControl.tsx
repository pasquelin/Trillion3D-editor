import { useTranslation } from 'react-i18next'
import type { SettingValue } from '@shared/domain/settingsPath'
import type { Labelled } from '@/components/Setting/controls'
import { SettingRowColorControl } from '@/components/Setting/SettingRowColorControl'
import { SettingRowTextControl } from '@/components/Setting/SettingRowTextControl'
import { fieldHandle } from '@/components/scHandle'
import { cn } from '@/helpers/cn'
import { formatDecimal } from '@/helpers/format'
import { Slider } from '@/components/Slider'
import { WINDOW_CAPTION } from '@/components/windowStyles'
import { Select } from '@/components/Select'
import { Toggle } from '@/components/Toggle'
import { withinBounds } from '@shared/numeric'
import {
  optionLabel,
  type SettingDescriptor,
  type SettingOption,
  type SettingSource,
} from '../settingDescriptor'

const NO_OPTIONS: readonly SettingOption[] = []
const noOptions = () => NO_OPTIONS

/**
 * What the control reads of a descriptor, and typed by that: a field of the engine's schema is
 * drawn by the same controls without being one of the window's settings.
 */
type ControlDescriptor = Pick<
  SettingDescriptor,
  'kind' | 'min' | 'max' | 'step' | 'options' | 'useOptions' | 'placeholderKey'
> & { source: Pick<SettingSource, 'noDefault'> }

/**
 * What a slider may hand over: a value inside the declared bounds — one outside would be refused
 * by the store it is written to, and leave the row showing a number nothing stored.
 */
function writableNumber(descriptor: ControlDescriptor, value: number): boolean {
  return Number.isFinite(value) && withinBounds(value, descriptor)
}

/** Decimals implied by the step, so `0.05` reads `1.15` and `1` reads `3`. */
function decimalsOf(step: number | undefined): number {
  return step && step < 1 ? (String(step).split('.')[1]?.length ?? 0) : 0
}

/** AI Desktop Studio's `SettingRowControl`, for the kinds the editor's settings use. */
export function SettingRowControl({
  descriptor,
  id,
  scId,
  describedBy,
  value,
  onChange,
}: Labelled & {
  descriptor: ControlDescriptor
  value: SettingValue | undefined
  onChange: (value: SettingValue | undefined) => void
}) {
  const { t, i18n } = useTranslation()
  // Called on every render, so a row's hooks stay in the same order: the descriptor never moves.
  const listed = (descriptor.useOptions ?? noOptions)()
  const decimals = decimalsOf(descriptor.step)
  // Empty means "unset": the key is dropped rather than stored blank — except where there is no
  // factory value to fall back to, and an emptied description is just empty.
  const commitOrUnset = (typed: string) =>
    onChange(typed === '' && !descriptor.source.noDefault ? undefined : typed)

  switch (descriptor.kind) {
    case 'choice': {
      const declared = descriptor.options ?? listed
      // A value the list does not hold (a start level renamed on disk) is shown as it is rather
      // than replaced by the first entry, which would read as a choice nobody made.
      const options =
        value === undefined || declared.some(option => option.value === value)
          ? declared
          : [{ value, label: String(value) }, ...declared]
      return (
        <Select
          id={id}
          data-sc={fieldHandle(scId)}
          aria-describedby={describedBy}
          className="w-full max-w-xs"
          value={String(value ?? '')}
          // Handed back as the option declared it, not as the string the DOM carries.
          onChange={event =>
            onChange(options.find(option => String(option.value) === event.target.value)?.value)
          }
        >
          {options.map(option => (
            <option key={String(option.value)} value={String(option.value)}>
              {optionLabel(option, t)}
            </option>
          ))}
        </Select>
      )
    }

    case 'slider':
      return (
        <div className="flex items-center gap-2">
          <Slider
            id={id}
            scId={scId}
            describedBy={describedBy}
            className="w-40"
            min={descriptor.min}
            max={descriptor.max}
            step={descriptor.step}
            value={typeof value === 'number' ? value : 0}
            onChange={next => {
              if (writableNumber(descriptor, next)) onChange(next)
            }}
          />
          <span className={cn(WINDOW_CAPTION, 'w-10 text-right tabular-nums')}>
            {typeof value === 'number'
              ? formatDecimal(value, i18n.language, { digits: decimals, least: decimals })
              : ''}
          </span>
        </div>
      )

    case 'boolean':
      return (
        <Toggle
          id={id}
          data-sc={fieldHandle(scId)}
          aria-describedby={describedBy}
          checked={value === true}
          onChange={event => onChange(event.target.checked)}
        />
      )

    case 'color':
      return (
        <SettingRowColorControl
          id={id}
          scId={scId}
          describedBy={describedBy}
          value={value}
          onChange={onChange}
        />
      )

    case 'text':
      return (
        <SettingRowTextControl
          descriptor={descriptor}
          id={id}
          scId={scId}
          describedBy={describedBy}
          stored={value}
          onCommit={commitOrUnset}
        />
      )
  }
}
