import { useTranslation } from 'react-i18next'
import { SelectField } from '@/components/SelectField'
import { SliderField } from '@/components/SliderField'
import { ToggleField } from '@/components/ToggleField'
import { rowState } from '@/components/fieldDisabled'
import { HINT_LEFT } from '@/helpers/tooltip'
import {
  setToolSettings,
  type SculptSelectSetting,
  type SculptSlider,
  type SculptToggleSetting,
} from './sculptFields'
import { DEFAULT_SCULPT_SETTINGS, useSculptSettings, type SculptSettings } from './sculptSettings'

/**
 * The rows of the sculpt tools' settings, each one written through `terrain.setToolSettings` and
 * reset to its default in `DEFAULT_SCULPT_SETTINGS`.
 */

/** Sliders of `SCULPT_SLIDERS` and their kin. */
export function SculptSliders({ sliders }: { sliders: readonly SculptSlider[] }) {
  const { t } = useTranslation()
  const settings = useSculptSettings()
  return (
    <>
      {sliders.map(({ key, labelKey, hintKey, min, max, step }) => (
        <SliderField
          key={key}
          label={t(labelKey)}
          hint={HINT_LEFT(t(hintKey))}
          scId={labelKey}
          value={settings[key]}
          min={min}
          max={max}
          step={step}
          onChange={value => setToolSettings({ [key]: value })}
          onReset={() => setToolSettings({ [key]: DEFAULT_SCULPT_SETTINGS[key] })}
        />
      ))}
    </>
  )
}

/** A switch of `SCULPT_TOGGLES`; `waits` is what it depends on while that is not there. */
export function SculptToggle({
  setting,
  waits = null,
}: {
  setting: SculptToggleSetting
  waits?: string | null
}) {
  const { t } = useTranslation()
  const value = useSculptSettings(state => state[setting])
  return (
    <ToggleField
      label={t(`world.${setting}`)}
      {...rowState(t(`world.${setting}Hint`), waits ?? undefined)}
      value={value}
      onChange={next => setToolSettings({ [setting]: next })}
      onReset={() => setToolSettings({ [setting]: DEFAULT_SCULPT_SETTINGS[setting] })}
      scId={`world.${setting}`}
    />
  )
}

/** A choice of `SCULPT_SELECTS`, each option worded by the key `wordOf` names. */
export function SculptSelect<K extends SculptSelectSetting>({
  setting,
  options,
  wordOf,
}: {
  setting: K
  options: readonly SculptSettings[K][]
  wordOf: (value: SculptSettings[K]) => string
}) {
  const { t } = useTranslation()
  const value = useSculptSettings(state => state[setting])
  return (
    <SelectField<SculptSettings[K]>
      label={t(`world.${setting}`)}
      hint={HINT_LEFT(t(`world.${setting}Hint`))}
      value={value}
      options={options.map(option => ({ value: option, label: t(wordOf(option)) }))}
      onChange={next => setToolSettings({ [setting]: next })}
      scId={`world.${setting}`}
    />
  )
}
