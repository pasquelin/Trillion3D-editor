import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { SliderField } from '@/components/SliderField'
import { act } from '@/core/actions/registry'
import type { Size } from '@/engines/core/geometry'
import { ChoiceRow, ToggleRow } from '@/features/details/fields'
import { resetTo } from '@/helpers/resetTo'
import { HINT_LEFT } from '@/helpers/tooltip'
import { filteringOf, useCanvasViews } from '@/stores/canvasViews'
import {
  FILTER_SETTINGS,
  filterSettingsOf,
  sliderBounds,
  type SettingSpec,
} from '../filterSettings'
import { FILTER_WORDS, SETTING_HINTS, SETTING_WORDS } from './filterWords'

/**
 * The filter being set on the picture (`image.showFilter`), at the top of its Details, named after
 * it: a row per setting it reads, in the order of its table, each one `image.setFilter` — the
 * canvas shows the result at the next frame — and nothing written until ✓ in the options bar.
 * Nothing while none is being set.
 */
export function FilterSection({ path, picture }: { path: string; picture: Size }) {
  const { t } = useTranslation()
  const pending = useCanvasViews(state => filteringOf(state, path))
  if (!pending) return null

  const { filter, settings } = pending
  const defaults = filterSettingsOf(filter, {}, picture)
  const set = (fields: Record<string, number | string | boolean>) =>
    act('image.setFilter', { path, ...fields }, 'ui')

  const row = (spec: SettingSpec): ReactNode => {
    const label = t(SETTING_WORDS[spec.name])
    const hint = t(SETTING_HINTS[filter][spec.name] ?? '')
    const scId = `image.filter.${spec.name}`
    if (spec.kind === 'toggle')
      return (
        <ToggleRow
          key={spec.name}
          label={label}
          hint={hint}
          value={settings[spec.name] ?? spec.default}
          scId={scId}
          onChange={value => set({ [spec.name]: value })}
        />
      )
    if (spec.kind === 'choice')
      return (
        <ChoiceRow
          key={spec.name}
          label={label}
          hint={hint}
          value={settings[spec.name] ?? spec.default}
          options={spec.options}
          prefix="imageFilter.choices."
          scId={scId}
          onChange={value => set({ [spec.name]: value })}
        />
      )
    const { name } = spec
    const value = settings[name] ?? 0
    const { min, max } = sliderBounds(spec, picture)
    const apply = (next: number) => set({ [name]: next })
    return (
      <SliderField
        key={name}
        label={label}
        hint={HINT_LEFT(hint)}
        value={value}
        min={min}
        max={max}
        step={spec.step}
        scId={scId}
        onChange={apply}
        onReset={resetTo(value, defaults[name], apply)}
      />
    )
  }

  return (
    <PropertySection
      title={t(FILTER_WORDS[filter].name)}
      description={t('imageFilter.pending')}
      scId="image.filter"
    >
      {FILTER_SETTINGS[filter].map(row)}
    </PropertySection>
  )
}
