import { useTranslation } from 'react-i18next'
import { NumberField } from '@/components/NumberField'
import { tipOf } from '@/components/fieldDisabled'
import type { Interval } from '@/model/foliage'
import type { FoliageRange } from './foliageFields'

/**
 * A foliage type's range (its scale, offset, altitude, cull distance) as AI Desktop Studio lays a
 * range: two rows, min then max, as its scatter's Échelle min. and max. One end never crosses the
 * other: moving it past pushes the other along. `name` finds both rows' labels and their tooltip;
 * `hint` replaces the tooltip where one label means something else elsewhere (the grass's cull).
 * `blocked` greys both rows with what to do first, `minBlocked` the first one alone.
 */
export function IntervalField({
  name,
  hint,
  value,
  min,
  max,
  step,
  defaults,
  scId,
  blocked,
  minBlocked,
  onChange,
}: {
  name: FoliageRange
  hint?: string
  value: Interval
  min: number
  max: number
  step: number
  defaults: Interval
  scId: string
  blocked?: string
  minBlocked?: string
  onChange: (next: Interval) => void
}) {
  const { t } = useTranslation()
  const said = hint ?? t(`foliage.${name}Hint`)
  const minWaits = blocked ?? minBlocked
  return (
    <>
      <NumberField
        label={t(`foliage.${name}Min`)}
        hint={tipOf(said, minWaits)}
        disabled={minWaits !== undefined}
        value={value.min}
        min={min}
        max={max}
        step={step}
        scId={`${scId}.min`}
        onChange={next => onChange({ min: next, max: Math.max(next, value.max) })}
        onReset={
          value.min !== defaults.min
            ? () => onChange({ min: defaults.min, max: Math.max(defaults.min, value.max) })
            : undefined
        }
      />
      <NumberField
        label={t(`foliage.${name}Max`)}
        hint={tipOf(said, blocked)}
        disabled={blocked !== undefined}
        value={value.max}
        min={min}
        max={max}
        step={step}
        scId={`${scId}.max`}
        onChange={next => onChange({ min: Math.min(next, value.min), max: next })}
        onReset={
          value.max !== defaults.max
            ? () => onChange({ min: Math.min(defaults.max, value.min), max: defaults.max })
            : undefined
        }
      />
    </>
  )
}
